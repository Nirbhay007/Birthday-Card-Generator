import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { deleteFilesFromR2, listR2Page, getR2KeyFromUrl } from '@/lib/r2';
import { voiceKeyFromUrl } from '@/lib/grants';
import { cronAuthResponse } from '@/lib/secretCompare';
import { sweepReactions } from '@/lib/reactionCleanup';
import { runSongRetention } from '@/lib/songs/retention';

/**
 * GET /api/cron/cleanup — daily storage purge (04:00 UTC).
 *
 * 1. Expired free cards (no reminder, created > 7 days ago, birthday > 7 days
 *    ago or unset): their Photo rows are deleted, a saved voice note is
 *    cleared, and then the R2 objects nothing references any more are
 *    deleted. The card row stays. The free-card condition is re-checked in the
 *    delete itself, so a card upgraded (or given a reminder) while this run is
 *    in flight keeps its media.
 * 2. Orphan sweep: R2 objects that no card or order references.
 *      photos/, voice/   older than 7 days. Seven days, not one: a Love Letter
 *                        studio draft made before universe/ existed keeps its
 *                        photos under photos/ with no order yet, and a giver
 *                        often comes back days later to pay.
 *      music/, universe/ older than 90 days. Love Letter Universe media (custom
 *                        songs, cover and album) lives in /premium links and
 *                        PremiumOrder.snapshotUrl, never in a Photo row, so the
 *                        window is long; it exists so /api/upload is not free
 *                        file hosting.
 *    An object is kept when its file name appears in ANY Photo.url,
 *    BirthdayPage.voiceUrl or PremiumOrder.snapshotUrl (any order status: an
 *    unpaid checkout can still be resumed from its recovery email). Objects
 *    with no upload date are never deleted.
 *
 *    Upload keys start with a millisecond timestamp, so a prefix lists oldest
 *    first and a window of upload times is a contiguous key range. Each run
 *    sweeps (a) the newest window that just crossed the age line and (b) one
 *    rotating older slice, so every orphan is caught within days and the whole
 *    backlog within ~300 days without keeping state or re-scanning the
 *    referenced majority. `?lookbackDays=N` (1-400) widens window (a) for a
 *    manual backfill; `?dryRun=1` reports what would go and changes nothing.
 *
 * 3. Birth details (night sky): an expired free card's six born* columns are
 *    cleared with its photos, under the same free-card guard. Paid cards keep
 *    them for the card's life. Photo captions go with their Photo rows.
 * 4. Reaction clips (src/lib/reactionCleanup.js): 30-day expiry, the day-23
 *    reminder, unfinished uploads, orphaned objects, old records.
 * 5. "Their song" retention (src/lib/songs/retention.js, also run every five
 *    minutes by /api/cron/songs; every step is idempotent): unpaid drafts, the
 *    brief facts, unpublished takes and everything past 730 days, with each
 *    take's frozen provider input (SongTake.spec, which embeds the lyric text)
 *    wiped with its take, and the orphan sweep of the songs/ files. A card with
 *    a published song is never an expired free card (FREE_CARD.songUrl).
 *    Skipped on ?dryRun=1, which the song sweeps have no mode for.
 *
 * Paid cards (isVip, isVipPro, isGroup, or any plan) are never touched, and an
 * object another card still references is never deleted. A photo URL can only
 * ever delete a photos/ key, a voice URL only a voice/ key.
 * Protected by CRON_SECRET; refuses to run in production without one.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

const FREE_CARD = {
    isVip: false,
    isVipPro: false,
    isGroup: false,
    plan: null,
    // A card carrying a purchased song keeps its photos and details.
    songUrl: null,
};

const SWEEPS = [
    { prefix: 'photos/', ageDays: 7 },
    { prefix: 'voice/', ageDays: 7 },
    { prefix: 'music/', ageDays: 90 },
    { prefix: 'universe/', ageDays: 90 },
];

const DEFAULT_LOOKBACK_DAYS = 3;
const SLICE_DAYS = 3;
const SLICE_COUNT = 100;
const LIST_PAGE = 1000;
const MAX_PAGES_PER_WINDOW = 15;
const EXPIRED_BATCH = 200;
const MAX_EXPIRED_ROUNDS = 30;
// Wall-clock cap: the rest waits for tomorrow rather than risking a killed run.
const TIME_BUDGET_MS = 50_000;

// Card photos are stored as free-form URLs, so a card can point at any key.
// Only keys our upload route mints under photos/ may ever be deleted from a
// photo URL (never music/, voice/, og/ or anything else).
const PHOTO_KEY = /^photos\/[A-Za-z0-9._-]+$/;

function photoKeyFromUrl(url) {
    if (typeof url !== 'string' || !url || url.includes('vercel-storage.com')) return null; // legacy, migrated
    let key = getR2KeyFromUrl(url);
    if (typeof key !== 'string') return null;
    key = key.split(/[?#]/)[0];
    try {
        key = decodeURIComponent(key);
    } catch {
        return null;
    }
    return PHOTO_KEY.test(key) ? key : null;
}

/** Upload date known and older than the cutoff. Unknown dates are never old. */
function uploadedBefore(file, cutoff) {
    if (!file.lastModified) return false;
    const uploadedAt = new Date(file.lastModified);
    return !Number.isNaN(uploadedAt.getTime()) && uploadedAt < cutoff;
}

/** `photos/1700000000000-123456789-cake.jpg` → the file name, unique per upload. */
function nameOfKey(key) {
    return key.slice(key.lastIndexOf('/') + 1);
}

/**
 * Which of these R2 keys is still referenced anywhere. Matches on the unique
 * file name, so it is indifferent to the host, URL-encoding or query string a
 * reference was stored with; the only way it can be wrong is to keep too much.
 */
async function usedKeys(keys) {
    const used = new Set();
    for (let i = 0; i < keys.length; i += 100) {
        const chunk = keys.slice(i, i + 100);
        const names = chunk.map(nameOfKey);
        const [photoRows, voiceRows, orderRows] = await Promise.all([
            prisma.photo.findMany({
                where: { OR: names.map((name) => ({ url: { contains: name } })) },
                select: { url: true },
            }),
            prisma.birthdayPage.findMany({
                where: { OR: names.map((name) => ({ voiceUrl: { contains: name } })) },
                select: { voiceUrl: true },
            }),
            prisma.premiumOrder.findMany({
                where: { OR: names.map((name) => ({ snapshotUrl: { contains: name } })) },
                select: { snapshotUrl: true },
            }),
        ]);
        const texts = [
            ...photoRows.map((row) => row.url),
            ...voiceRows.map((row) => row.voiceUrl),
            ...orderRows.map((row) => row.snapshotUrl),
        ].filter(Boolean);
        names.forEach((name, index) => {
            if (texts.some((text) => text.includes(name))) used.add(chunk[index]);
        });
    }
    return used;
}

/** One batch of expired free cards. */
async function purgeExpiredBatch(pages, { dryRun }) {
    const photoPages = pages.filter((p) => p.photos.length > 0);
    const voicePages = pages.filter((p) => p.voiceUrl);
    const bornPages = pages.filter((p) => p.bornOn);
    const photoKeys = [...new Set(photoPages.flatMap((p) => p.photos.map((ph) => photoKeyFromUrl(ph.url))).filter(Boolean))];
    const voiceKeys = [...new Set(voicePages.map((p) => voiceKeyFromUrl(p.voiceUrl)).filter(Boolean))];
    const result = { photoPages: photoPages.length, voiceNotes: 0, birthDetails: 0, blobs: 0 };

    if (dryRun) {
        result.voiceNotes = voicePages.length;
        result.birthDetails = bornPages.length;
        result.blobs = photoKeys.length + voiceKeys.length;
        return result;
    }

    // Database first, with the free-card condition re-checked inside the
    // delete: a card that was upgraded after the read keeps its rows.
    if (photoPages.length > 0) {
        await prisma.photo.deleteMany({
            where: {
                pageId: { in: photoPages.map((p) => p.id) },
                page: { reminderEmail: null, ...FREE_CARD },
            },
        });
    }
    if (voicePages.length > 0) {
        const cleared = await prisma.birthdayPage.updateMany({
            where: { id: { in: voicePages.map((p) => p.id) }, reminderEmail: null, ...FREE_CARD },
            data: { voiceUrl: null },
        });
        result.voiceNotes = cleared.count;
    }
    if (bornPages.length > 0) {
        const cleared = await prisma.birthdayPage.updateMany({
            where: { id: { in: bornPages.map((p) => p.id) }, reminderEmail: null, ...FREE_CARD },
            data: { bornOn: null, bornTime: null, bornPlace: null, bornLat: null, bornLon: null, bornTz: null },
        });
        result.birthDetails = cleared.count;
    }

    // Then storage, only for keys nothing references any more (another card
    // that copied the URL, an upgraded card whose rows survived, a universe
    // order). A voice URL can only delete voice/, a photo URL only photos/.
    const candidates = [...photoKeys, ...voiceKeys];
    if (candidates.length > 0) {
        const used = await usedKeys(candidates);
        const toDelete = candidates.filter((key) => !used.has(key));
        if (toDelete.length > 0) {
            try {
                result.blobs = await deleteFilesFromR2(toDelete);
            } catch (r2Err) {
                console.error('R2 expired media cleanup error:', r2Err?.message || r2Err);
            }
        }
    }
    return result;
}

/**
 * Sweep unreferenced objects uploaded between fromMs and toMs (key order =
 * upload order). → { scanned, deleted, pages }. Never throws on a missing
 * list permission: the caller decides how loud to be.
 */
async function sweepWindow({ prefix, fromMs, toMs, cutoff, deadline, dryRun }) {
    const endKey = `${prefix}${toMs}`;
    const stats = { scanned: 0, deleted: 0, pages: 0 };
    let cursor = null;
    let first = true;

    while (stats.pages < MAX_PAGES_PER_WINDOW && Date.now() < deadline) {
        const page = await listR2Page({
            prefix,
            limit: LIST_PAGE,
            ...(cursor ? { cursor } : first ? { startAfter: `${prefix}${Math.max(0, fromMs)}` } : {}),
        });
        first = false;
        stats.pages += 1;

        const inWindow = page.files.filter((f) => f.key?.startsWith(prefix) && f.key < endKey);
        stats.scanned += inWindow.length;
        const candidates = inWindow.filter((f) => uploadedBefore(f, cutoff)).map((f) => f.key);
        if (candidates.length > 0) {
            const used = await usedKeys(candidates);
            const orphans = candidates.filter((key) => !used.has(key));
            if (orphans.length > 0) {
                stats.deleted += dryRun ? orphans.length : await deleteFilesFromR2(orphans);
            }
        }

        const reachedEnd = page.files.some((f) => f.key >= endKey);
        if (!page.truncated || !page.cursor || reachedEnd) break;
        cursor = page.cursor;
    }
    return stats;
}

export async function GET(request) {
    const denied = cronAuthResponse(request, 'Cleanup');
    if (denied) return denied;

    const { searchParams } = new URL(request.url);
    const dryRun = ['1', 'true'].includes(searchParams.get('dryRun'));
    const lookback = Math.min(400, Math.max(1, parseInt(searchParams.get('lookbackDays') || '', 10) || DEFAULT_LOOKBACK_DAYS));

    try {
        const now = Date.now();
        const deadline = now + TIME_BUDGET_MS;
        const sevenDaysAgo = new Date(now - 7 * DAY_MS);

        // 0. Retention of personal media comes first and has its own time
        // slice, so a long storage sweep below can never starve it. Neither
        // can fail the rest of the run.
        const reactions = await sweepReactions({ deadline: Math.min(deadline, now + 15_000), dryRun, now });
        let songs = { skipped: 'dryRun' };
        if (!dryRun) {
            try {
                songs = await runSongRetention({ now: new Date(now), budgetMs: 10_000 });
            } catch (songErr) {
                console.error('[SongCleanup] failed:', songErr?.message || songErr);
                songs = { errors: ['retention'] };
            }
        }

        // 1. Expired free cards that still hold media. Belated cards created
        // recently are protected for at least 7 days from creation. The
        // BirthdayPage rows stay for marketing/retargeting data. Worked in
        // batches so a backlog never loads thousands of cards at once.
        const totals = { photoPages: 0, voiceNotes: 0, birthDetails: 0, blobs: 0 };
        const seen = [];
        for (let round = 0; round < MAX_EXPIRED_ROUNDS && Date.now() < deadline; round++) {
            const expiredPages = await prisma.birthdayPage.findMany({
                where: {
                    reminderEmail: null,
                    ...FREE_CARD,
                    createdAt: { lt: sevenDaysAgo },
                    ...(seen.length ? { id: { notIn: seen } } : {}),
                    AND: [
                        { OR: [{ birthdayDate: { lt: sevenDaysAgo } }, { birthdayDate: null }] },
                        { OR: [{ photos: { some: {} } }, { voiceUrl: { not: null } }, { bornOn: { not: null } }] },
                    ],
                },
                orderBy: { createdAt: 'asc' },
                take: EXPIRED_BATCH,
                select: {
                    id: true,
                    voiceUrl: true,
                    bornOn: true,
                    photos: { select: { url: true } },
                },
            });
            if (expiredPages.length === 0) break;
            seen.push(...expiredPages.map((p) => p.id));

            const batch = await purgeExpiredBatch(expiredPages, { dryRun });
            totals.photoPages += batch.photoPages;
            totals.voiceNotes += batch.voiceNotes;
            totals.birthDetails += batch.birthDetails;
            totals.blobs += batch.blobs;
            if (expiredPages.length < EXPIRED_BATCH) break;
        }

        // 2. Orphaned/unlinked uploads, swept per prefix so a large photos/
        // folder can never hide voice/ from the sweep.
        const orphans = {};
        let deletedOrphanedBlobs = 0;
        const slice = Math.floor(now / DAY_MS) % SLICE_COUNT;
        for (const { prefix, ageDays } of SWEEPS) {
            const cutoffMs = now - ageDays * DAY_MS;
            const cutoff = new Date(cutoffMs);
            const recentFrom = cutoffMs - lookback * DAY_MS;
            const sliceTo = recentFrom - slice * SLICE_DAYS * DAY_MS;
            const windows = [
                { fromMs: recentFrom, toMs: cutoffMs },
                { fromMs: sliceTo - SLICE_DAYS * DAY_MS, toMs: sliceTo },
            ];
            const stats = { scanned: 0, deleted: 0, pages: 0 };
            try {
                for (const window of windows) {
                    if (Date.now() >= deadline) break;
                    const done = await sweepWindow({ prefix, ...window, cutoff, deadline, dryRun });
                    stats.scanned += done.scanned;
                    stats.deleted += done.deleted;
                    stats.pages += done.pages;
                }
            } catch (listErr) {
                console.warn(`Orphaned R2 sweep skipped for ${prefix}:`, listErr?.message || listErr);
                stats.skipped = true;
            }
            orphans[prefix] = stats;
            deletedOrphanedBlobs += stats.deleted;
        }

        // Count pages with reminder email whose photos were preserved
        const keptReminderPages = await prisma.birthdayPage.count({
            where: {
                reminderEmail: { not: null },
                photos: { some: {} },
            },
        });

        return NextResponse.json({
            success: true,
            dryRun,
            deletedExpiredPhotoPages: totals.photoPages,
            deletedExpiredBlobs: totals.blobs,
            deletedExpiredVoiceNotes: totals.voiceNotes,
            clearedExpiredBirthDetails: totals.birthDetails,
            deletedOrphanedBlobs,
            orphans,
            keptReminderPagesWithPhotos: keptReminderPages,
            reactions,
            songs,
            durationMs: Date.now() - now,
        });
    } catch (error) {
        console.error('Cleanup error:', error);
        return NextResponse.json({ success: false, error: 'Cleanup failed' }, { status: 500 });
    }
}
