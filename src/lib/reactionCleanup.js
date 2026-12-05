/**
 * Daily retention for reaction clips, run by /api/cron/cleanup (04:00 UTC).
 * An R2 lifecycle rule (delete after 31 days) is the backstop if this ever
 * stops running.
 *
 *   1. Expiry     clips past `expiresAt` (30 days after sending): the object is
 *                 deleted, then the row becomes `deleted` (reason `expired`).
 *                 The row, with no video and no content, is kept 400 days as
 *                 the record of what was agreed to (step 6).
 *   2. Reminder   day 23, once, to a creator who has not watched it.
 *   3. Missed     a "ready" email that was never sent (the response ended
 *                 first, the mail provider was down) is retried for 2 days.
 *   4. Unfinished `uploading` rows older than a day: object (if any) and row.
 *   5. Orphans    objects older than a day that no live row points at (a card
 *                 deleted by support cascades its rows away, a row delete that
 *                 half-failed): deleted.
 *   6. Records    rows deleted more than 400 days ago are removed.
 *
 * Expiry runs whether or not the feature flag is on: retention is a promise.
 * Storage is only touched when there is something to remove, and the orphan
 * listing only when the feature is on or clips exist, so a deployment that
 * never enabled reactions never touches the bucket.
 */
import prisma from '@/lib/prisma';
import { REACTIONS_LIVE } from '@/lib/features';
import { sendReactionExpiringAlert, sendReactionReadyAlert } from '@/lib/reactionAlert';
import { deleteReactionObjects, listReactionObjects, reactionStoreAvailable } from '@/lib/reactionStore';
import {
    REACTION_ORPHAN_MS,
    REACTION_REMINDER_DAYS_BEFORE,
    REACTION_ROW_KEEP_DAYS,
} from '@/lib/reactions';

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 100;
// Resend allows 2 requests a second; stay under it and inside the cron budget.
const EMAIL_GAP_MS = 550;
const MAX_EMAILS_PER_RUN = 25;
const MAX_LIST_PAGES = 20;
const LIST_PAGE = 1000;
const MISSED_EMAIL_WINDOW_MS = 2 * DAY_MS;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * → counts of what was (or, with dryRun, would be) done. Never throws: a
 * failing step is reported in `errors` and the others still run.
 */
export async function sweepReactions({ deadline = Date.now() + 45_000, dryRun = false, now = Date.now() } = {}) {
    const out = { expired: 0, reminded: 0, notified: 0, unfinished: 0, orphanObjects: 0, purgedRecords: 0, errors: [] };
    const timeLeft = () => Date.now() < deadline;
    const guard = async (step, fn) => {
        try {
            await fn();
        } catch (err) {
            out.errors.push(step);
            console.error(`[ReactionCleanup] ${step} failed:`, err?.message || err);
        }
    };

    // Removes the objects, then marks the rows. Storage first: a row only
    // becomes `deleted` once its bytes are really gone, so a failure retries tomorrow.
    const retire = async (rows, reason) => {
        if (rows.length === 0) return 0;
        if (dryRun) return rows.length;
        await deleteReactionObjects(rows.map((row) => row.storageKey));
        const done = await prisma.reaction.updateMany({
            where: { id: { in: rows.map((row) => row.id) }, status: { not: 'deleted' } },
            data: { status: 'deleted', deletedAt: new Date(), deleteReason: reason },
        });
        return done.count;
    };

    await guard('expiry', async () => {
        const seen = [];
        while (timeLeft()) {
            const rows = await prisma.reaction.findMany({
                where: { status: 'ready', expiresAt: { lte: new Date(now) }, ...(seen.length ? { id: { notIn: seen } } : {}) },
                orderBy: { expiresAt: 'asc' },
                take: BATCH,
                select: { id: true, storageKey: true },
            });
            if (rows.length === 0) break;
            seen.push(...rows.map((row) => row.id));
            out.expired += await retire(rows, 'expired');
            if (rows.length < BATCH) break;
        }
    });

    let emails = 0;
    const sendEmails = async (rows, send, counter) => {
        for (const row of rows) {
            if (!timeLeft() || emails >= MAX_EMAILS_PER_RUN) return;
            if (dryRun) {
                out[counter] += 1;
                continue;
            }
            // Attempts that send nothing (no email on file, opted out) cost no time and no quota.
            if (!(await send(row.id)).sent) continue;
            out[counter] += 1;
            emails += 1;
            await sleep(EMAIL_GAP_MS);
        }
    };

    await guard('reminder', async () => {
        const rows = await prisma.reaction.findMany({
            where: {
                status: 'ready',
                watchedAt: null,
                reminderSentAt: null,
                notifiedAt: { not: null },
                expiresAt: { gt: new Date(now), lte: new Date(now + REACTION_REMINDER_DAYS_BEFORE * DAY_MS) },
            },
            orderBy: { expiresAt: 'asc' },
            take: MAX_EMAILS_PER_RUN,
            select: { id: true },
        });
        await sendEmails(rows, sendReactionExpiringAlert, 'reminded');
    });

    await guard('missed email', async () => {
        const rows = await prisma.reaction.findMany({
            where: { status: 'ready', notifiedAt: null, createdAt: { gt: new Date(now - MISSED_EMAIL_WINDOW_MS) } },
            orderBy: { createdAt: 'asc' },
            take: MAX_EMAILS_PER_RUN,
            select: { id: true },
        });
        await sendEmails(rows, sendReactionReadyAlert, 'notified');
    });

    await guard('unfinished uploads', async () => {
        const cutoff = new Date(now - REACTION_ORPHAN_MS);
        while (timeLeft()) {
            const rows = await prisma.reaction.findMany({
                where: { status: 'uploading', createdAt: { lt: cutoff } },
                take: BATCH,
                select: { id: true, storageKey: true },
            });
            if (rows.length === 0) break;
            const done = await retire(rows, 'orphan');
            out.unfinished += done;
            // In a dry run nothing changes, so a second pass would see the same rows.
            if (dryRun || done === 0 || rows.length < BATCH) break;
        }
    });

    await guard('orphan objects', async () => {
        if (!REACTIONS_LIVE && (await prisma.reaction.count()) === 0) return;
        if (!(await reactionStoreAvailable())) return;
        const cutoff = now - REACTION_ORPHAN_MS;
        let cursor;
        for (let pages = 0; pages < MAX_LIST_PAGES && timeLeft(); pages += 1) {
            const page = await listReactionObjects({ limit: LIST_PAGE, ...(cursor ? { cursor } : {}) });
            const old = page.objects.filter((object) => object.uploaded && new Date(object.uploaded).getTime() < cutoff);
            if (old.length > 0) {
                const live = await prisma.reaction.findMany({
                    where: { storageKey: { in: old.map((object) => object.key) }, status: { in: ['uploading', 'ready'] } },
                    select: { storageKey: true },
                });
                const keep = new Set(live.map((row) => row.storageKey));
                const orphans = old.map((object) => object.key).filter((key) => !keep.has(key));
                if (orphans.length > 0) {
                    if (!dryRun) await deleteReactionObjects(orphans);
                    out.orphanObjects += orphans.length;
                }
            }
            if (!page.truncated || !page.cursor) break;
            cursor = page.cursor;
        }
    });

    await guard('old records', async () => {
        const cutoff = new Date(now - REACTION_ROW_KEEP_DAYS * DAY_MS);
        const where = { status: 'deleted', deletedAt: { lt: cutoff } };
        if (dryRun) out.purgedRecords = await prisma.reaction.count({ where });
        else out.purgedRecords = (await prisma.reaction.deleteMany({ where })).count;
    });

    return out;
}
