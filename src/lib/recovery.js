/**
 * Abandoned-checkout recovery sweep.
 *
 * The leak this closes: 81 orders/month are created, 29 paid, 43 left created,
 * 9 failed. A buyer who got interrupted by a UPI app switch or a closed tab
 * usually never comes back on their own. One email, two hours later, with a
 * signed link back to the exact checkout, is the cheapest second chance.
 *
 * Rules:
 *   - only orders with a buyer email (phone-only orders cannot be emailed);
 *   - at least 2 hours old, at most 7 days old;
 *   - never paid, never already nudged (`recoverySentAt`);
 *   - never after the card's birthday has passed — a "your VIP card is still
 *     waiting" email the day after the party is worse than silence;
 *   - at most one nudge per buyer email per 7 days, even if they opened
 *     checkout more than once and left several unpaid orders behind;
 *   - never for a purchase the buyer already completed on another attempt,
 *     before OR after this one (each checkout attempt is a new order: a failed
 *     UPI try followed by a paid retry must not get "finish your love letter",
 *     whose resume link would charge them a second time): any paid universe
 *     order from the same buyer email for a compatible recipient within 24
 *     hours either way supersedes it;
 *   - orders the sweep rules out for good are marked (`recoverySkippedAt`) and
 *     never looked at again, and the sweep pages past them, so a pile of dead
 *     orders can never crowd real nudges out of the queue;
 *   - never for Premiere while PREMIERE_ENABLED is off;
 *   - never for the Birthday Pass (no card, no resume link, no copy for it
 *     yet): its unpaid orders are marked skipped and leave the queue;
 *   - the claim is atomic, so overlapping cron runs cannot double-send;
 *   - a failed send releases the claim and is retried by the next run.
 *
 * Copy is tier-aware (renderRecoveryEmail via sendRecoveryForOrder): VIP,
 * Premiere ("midnight surprise"), Group and the Love Letter Universe each get
 * their own subject and one honest line about what the upgrade adds; a
 * pay-the-difference order says "upgrade from VIP". Resume links and the
 * amount are unchanged: a resumed order charges exactly what the buyer saw.
 */

import prisma from '@/lib/prisma';
import { isBirthdayRelevant } from '@/lib/cardDates';
import { isEmailConfigured, markRecoverySkipped, parseBuyerEmail, sendRecoveryForOrder } from '@/lib/email';
import { PREMIERE_ENABLED } from '@/lib/pricing';
import { orderFreshness } from '@/lib/razorpayOrders';

/** Short label for dry-run output and logs. */
const TIER_LABELS = {
    card_vip: 'VIP',
    card_premiere: 'Premiere',
    group_card: 'Group card',
    universe: 'Love Letter Universe',
    pass: 'Birthday Pass',
    song: 'Their song',
};

export const MAX_RECOVERY_PER_RUN = 30;
const SEND_GAP_MS = 550;

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Paid universe orders this close in time to an unpaid one count as the same gift. */
const SUPERSEDE_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Unpaid universe orders the same buyer already paid for: same buyer email, a
 * paid universe order created within 24 hours BEFORE OR AFTER this one, for a
 * compatible recipient (boundTo equal; an unbound side matches any). A late
 * UPI approval plus a retry, a second device, a paid order made first and an
 * unpaid one opened afterwards: none of them may be nudged or resumed into a
 * second payment. Card orders need no check here: orderFreshness() already
 * drops them once the card has the plan.
 * → Set of orderIds. Never throws (a failed lookup supersedes nothing).
 */
export async function findSupersededOrderIds(rows) {
    const superseded = new Set();
    const universe = (rows || []).filter((row) => (row.tier || 'universe') === 'universe' && parseBuyerEmail(row.buyerContact));
    if (!universe.length) return superseded;
    const times = universe.map((row) => new Date(row.createdAt).getTime());
    const from = new Date(Math.min(...times) - SUPERSEDE_WINDOW_MS);
    const to = new Date(Math.max(...times) + SUPERSEDE_WINDOW_MS);
    let paid = [];
    try {
        paid = await prisma.premiumOrder.findMany({
            where: {
                status: 'paid',
                OR: [{ tier: 'universe' }, { tier: null }],
                createdAt: { gte: from, lte: to },
                buyerContact: { contains: '@' },
            },
            select: { buyerContact: true, boundTo: true, createdAt: true },
        });
    } catch (err) {
        console.error('[Recovery] paid-order lookup failed:', err?.message || err);
        return superseded;
    }
    const byEmail = new Map();
    for (const p of paid) {
        const email = parseBuyerEmail(p.buyerContact);
        if (!email) continue;
        if (!byEmail.has(email)) byEmail.set(email, []);
        byEmail.get(email).push(p);
    }
    for (const row of universe) {
        const matches = byEmail.get(parseBuyerEmail(row.buyerContact)) || [];
        const created = new Date(row.createdAt).getTime();
        const hit = matches.some((p) => Math.abs(new Date(p.createdAt).getTime() - created) <= SUPERSEDE_WINDOW_MS
            && (!row.boundTo || !p.boundTo || p.boundTo === row.boundTo));
        if (hit) superseded.add(row.orderId);
    }
    return superseded;
}

function maskEmail(value) {
    const email = String(value || '');
    const at = email.indexOf('@');
    if (at < 1) return '***';
    return `${email.slice(0, 1)}***@${email.slice(at + 1)}`;
}

const PAGE_SIZE = MAX_RECOVERY_PER_RUN * 2;
const MAX_PAGES = 6;

/**
 * The orders worth nudging, oldest first, paging past orders that are ruled
 * out. → { rows, skipped }
 *   rows     eligible candidates (at most `limit`)
 *   skipped  orderIds ruled out for good: the caller marks them
 *            (`recoverySkippedAt`) unless it is a dry run.
 * A Premiere order while PREMIERE_ENABLED is off is skipped for now but not
 * marked (the flag can come back).
 */
export async function collectRecoverableOrders(now = new Date(), { limit = PAGE_SIZE } = {}) {
    const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const rows = [];
    const skipped = [];
    let cursor = null;

    for (let page = 0; page < MAX_PAGES && rows.length < limit; page++) {
        const batch = await prisma.premiumOrder.findMany({
            where: {
                status: { in: ['created', 'failed'] },
                tier: { not: 'song' },
                recoverySentAt: null,
                recoverySkippedAt: null,
                createdAt: { gte: sevenDaysAgo, lte: twoHoursAgo },
                buyerContact: { contains: '@' },
            },
            select: {
                id: true,
                orderId: true,
                tier: true,
                status: true,
                buyerContact: true,
                createdAt: true,
                pageId: true,
                amount: true,
                currency: true,
                boundTo: true,
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: PAGE_SIZE,
            ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        if (!batch.length) break;
        cursor = batch[batch.length - 1].id;

        // PremiumOrder has no Prisma relation to BirthdayPage, so resolve the
        // dates in one extra query and drop orders whose occasion is over.
        const pageIds = [...new Set(batch.map((row) => row.pageId).filter(Boolean))];
        const pages = pageIds.length
            ? await prisma.birthdayPage.findMany({
                where: { id: { in: pageIds } },
                select: { id: true, birthdayDate: true, plan: true, isVip: true, isVipPro: true, isGroup: true },
            })
            : [];
        const pageById = new Map(pages.map((p) => [p.id, p]));
        const superseded = await findSupersededOrderIds(batch);

        for (const row of batch) {
            if (superseded.has(row.orderId)) { skipped.push(row.orderId); continue; }
            // Passes are not nudged (see header): out of the queue for good.
            if (row.tier === 'pass') { skipped.push(row.orderId); continue; }
            if (row.tier === 'card_premiere' && !PREMIERE_ENABLED) continue;
            const card = row.pageId ? pageById.get(row.pageId) : null;
            if (row.pageId && !card) { skipped.push(row.orderId); continue; }
            if (!isBirthdayRelevant(card?.birthdayDate || null, now)) { skipped.push(row.orderId); continue; }
            // Never nudge an order the card no longer needs (it already has the
            // plan) or that would now overcharge (the card moved up a plan).
            const fresh = orderFreshness(row.tier, row.amount, row.currency, card);
            if (fresh.included || fresh.repriced) { skipped.push(row.orderId); continue; }
            rows.push(row);
        }
        if (batch.length < PAGE_SIZE) break;
    }
    return { rows: rows.slice(0, limit), skipped };
}

/** The recoverable orders (see collectRecoverableOrders). Does not mark anything. */
export async function findRecoverableOrders(now = new Date()) {
    return (await collectRecoverableOrders(now)).rows;
}

/** Buyer emails that already received a nudge inside the trailing 7 days. */
async function findRecentlyNudgedEmails(now = new Date()) {
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    let rows = [];
    try {
        rows = await prisma.premiumOrder.findMany({
            where: { recoverySentAt: { gte: sevenDaysAgo } },
            select: { buyerContact: true },
        });
    } catch {
        return new Set();
    }
    return new Set(rows.map((row) => parseBuyerEmail(row.buyerContact)).filter(Boolean));
}

/**
 * Split the candidates into "send now" and "same buyer already nudged".
 * Dedupes inside the batch too, so two unpaid orders from one buyer in the
 * same hour cannot produce two emails.
 */
function splitByBuyer(rows, nudgedEmails) {
    const eligible = [];
    const duplicates = [];
    for (const row of rows) {
        const email = parseBuyerEmail(row.buyerContact);
        if (!email) continue;
        if (nudgedEmails.has(email)) {
            duplicates.push(row);
            continue;
        }
        nudgedEmails.add(email);
        eligible.push(row);
    }
    return { eligible, duplicates };
}

export async function runRecovery({ now = new Date(), dryRun = false, max = MAX_RECOVERY_PER_RUN } = {}) {
    const startedAt = Date.now();
    const { rows, skipped: ruledOut } = await collectRecoverableOrders(now);
    const nudgedEmails = await findRecentlyNudgedEmails(now);
    const { eligible, duplicates } = splitByBuyer(rows, nudgedEmails);
    const batch = eligible.slice(0, Math.max(1, max));
    const configured = isEmailConfigured();

    if (dryRun) {
        return {
            dryRun: true,
            configured,
            due: eligible.length,
            ruledOut: ruledOut.length,
            duplicateSuppressed: duplicates.length,
            planned: batch.map((row) => ({
                orderId: row.orderId,
                tier: row.tier,
                copy: TIER_LABELS[row.tier] || TIER_LABELS.universe,
                to: maskEmail(parseBuyerEmail(row.buyerContact)),
                createdAt: row.createdAt,
            })),
            durationMs: Date.now() - startedAt,
        };
    }

    if (!configured) {
        return {
            dryRun: false,
            configured: false,
            due: eligible.length,
            duplicateSuppressed: duplicates.length,
            processed: 0,
            sent: 0,
            failed: 0,
            error: 'email_not_configured',
            durationMs: Date.now() - startedAt,
        };
    }

    // Orders ruled out for good leave the queue (never reconsidered).
    if (ruledOut.length) {
        try {
            await prisma.premiumOrder.updateMany({
                where: { orderId: { in: ruledOut }, recoverySentAt: null, recoverySkippedAt: null },
                data: { recoverySkippedAt: new Date() },
            });
        } catch (err) {
            console.error('[Recovery] skip marking failed:', err?.message || err);
        }
    }

    // Mark same-buyer duplicates as handled without emailing them. The column
    // means "claimed by recovery", so they are never reconsidered later.
    if (duplicates.length) {
        try {
            await prisma.premiumOrder.updateMany({
                where: { orderId: { in: duplicates.map((row) => row.orderId) }, recoverySentAt: null },
                data: { recoverySentAt: new Date() },
            });
        } catch (err) {
            console.error('[Recovery] duplicate suppression failed:', err?.message || err);
        }
    }

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    const failures = [];

    for (let i = 0; i < batch.length; i++) {
        if (i > 0) await sleep(SEND_GAP_MS);
        try {
            const result = await sendRecoveryForOrder(batch[i].orderId);
            if (result.sent) {
                sent += 1;
            } else if (['birthday_passed', 'no_secret', 'already_included', 'repriced', 'not_open', 'unavailable', 'already_paid', 'card_missing', 'unsupported_tier'].includes(result.reason)) {
                skipped += 1;
            } else {
                failed += 1;
                failures.push({ orderId: batch[i].orderId, reason: result.reason });
            }
        } catch (err) {
            failed += 1;
            failures.push({ orderId: batch[i].orderId, reason: 'unexpected_error' });
            console.error(`[Recovery] unexpected failure for ${batch[i].orderId}:`, err?.message || err);
        }
    }

    // Server-side funnel event; isolated so analytics can never break recovery.
    if (sent > 0) {
        try {
            await prisma.supportEvent.create({
                data: { event: 'recovery_email_sent', amount: sent, path: '/api/cron/recovery' },
            });
        } catch { }
    }

    return {
        dryRun: false,
        configured: true,
        due: eligible.length,
        duplicateSuppressed: duplicates.length,
        processed: batch.length,
        sent,
        skipped,
        ruledOut: ruledOut.length,
        failed,
        truncated: eligible.length > batch.length,
        failures: failures.slice(0, 10),
        durationMs: Date.now() - startedAt,
    };
}
