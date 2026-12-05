/**
 * Birthday Pass (server only): find a pass by its key, redeem it on a card.
 *
 * A pass is a paid PremiumOrder with tier 'pass'. Its `unlockToken`
 * (`pass_<48 hex>`, 192 bits) is the whole credential: tokens are looked up by
 * the DB's unique index, never compared in application code, and a lookup
 * only matches a PAID, not refunded, order.
 *
 *   valid for PASS_DAYS (365) days from paidAt, up to PASS_CARD_LIMIT (25)
 *   cards. One PassRedemption row per card; the unique (orderId, pageId) pair
 *   makes a retry or a double tap redeem a card exactly once.
 *
 * Redeeming raises the card to Premiere with grantCardTier(): the same
 * conditional plan write a paid card_premiere order uses ("only if the stored
 * plan is lower"), so a pass can never lower a card (Group stays Group) and
 * never overwrites a plan that landed a moment earlier.
 *
 * What the pass does NOT do: it does not refund or revoke anything. A card
 * raised by a pass keeps Premiere after the pass ends or is refunded (no code
 * path lowers a plan), exactly like a card whose payment was refunded.
 */
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { PASS_CARD_LIMIT, PASS_DAYS, PLAN_RANK, priceOf } from '@/lib/pricing';
import { PASS_KEY_RE } from '@/lib/passKey';
import { getPlan } from '@/lib/entitlements';
import { grantCardTier, mintUnlockToken } from '@/lib/grants';
import { cleanPageId } from '@/lib/razorpayOrders';
import { secretsMatch } from '@/lib/secretCompare';

const DAY_MS = 24 * 60 * 60 * 1000;
const PAGE_SELECT = { id: true, editToken: true, plan: true, isVip: true, isVipPro: true, isGroup: true };

/**
 * findPass(key) → null | { orderId, paidAt, expiresAt, expired, used, limit, remaining }
 *   null when the key is malformed, unknown, not a pass, unpaid or refunded.
 *   An EXPIRED pass is returned (expired: true) so callers can say so.
 * Throws on a database error: the caller answers "try again", never "invalid".
 */
export async function findPass(key, { now = new Date() } = {}) {
    if (typeof key !== 'string' || !PASS_KEY_RE.test(key)) return null;
    const row = await prisma.premiumOrder.findUnique({
        where: { unlockToken: key },
        select: { orderId: true, tier: true, status: true, paidAt: true, createdAt: true },
    });
    // 'refunded' (and 'created' / 'failed') never reach here: only 'paid'.
    if (!row || row.tier !== 'pass' || row.status !== 'paid') return null;
    const paidAt = row.paidAt || row.createdAt;
    const expiresAt = new Date(paidAt.getTime() + PASS_DAYS * DAY_MS);
    const used = await prisma.passRedemption.count({ where: { orderId: row.orderId } });
    return {
        orderId: row.orderId,
        paidAt,
        expiresAt,
        expired: now.getTime() >= expiresAt.getTime(),
        used,
        limit: PASS_CARD_LIMIT,
        remaining: Math.max(0, PASS_CARD_LIMIT - used),
    };
}

/** 'YYYY-MM-DD' of a stored birthday (UTC midnight of the chosen day), or null. */
function dayOf(date) {
    if (!date) return null;
    const d = date instanceof Date ? date : new Date(date);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/**
 * The cards a pass was used on: [{ id, recipientName, birthdayDate }], oldest
 * redemption first. This is the buyer's own data behind a 192-bit key. Cards
 * the cleanup cron already deleted are left out (they still count as used).
 */
export async function passCards(orderId) {
    const redemptions = await prisma.passRedemption.findMany({
        where: { orderId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { pageId: true },
        take: PASS_CARD_LIMIT + 5,
    });
    const ids = redemptions.map((r) => r.pageId);
    if (!ids.length) return [];
    const pages = await prisma.birthdayPage.findMany({
        where: { id: { in: ids } },
        select: { id: true, recipientName: true, birthdayDate: true },
    });
    const byId = new Map(pages.map((p) => [p.id, p]));
    return ids
        .map((id) => byId.get(id))
        .filter(Boolean)
        .map((p) => ({ id: p.id, recipientName: p.recipientName, birthdayDate: dayOf(p.birthdayDate) }));
}

/**
 * passSummary(key) → null | { valid, expired, expiresAt (ISO), used, limit, remaining, cards }
 *   valid = paid, not refunded and not expired. Backs GET /api/pass/status.
 */
export async function passSummary(key, { now = new Date() } = {}) {
    const pass = await findPass(key, { now });
    if (!pass) return null;
    const cards = await passCards(pass.orderId);
    return {
        valid: !pass.expired,
        expired: pass.expired,
        expiresAt: pass.expiresAt.toISOString(),
        used: pass.used,
        limit: pass.limit,
        remaining: pass.expired ? 0 : pass.remaining,
        cards,
    };
}

const fail = (code) => ({ ok: false, code });
const MAX_SLOT_TRIES = 3;

/** Undo a redemption row we just wrote. Never throws (a leftover row heals on retry). */
async function dropRedemption(id) {
    try {
        await prisma.passRedemption.delete({ where: { id } });
    } catch (err) {
        console.error('[Pass] redemption rollback failed:', err?.message || err);
    }
}

/** Analytics: one 'pass_redeem' row per redeemed card. Never throws. */
async function recordRedeemEvent(pageId) {
    try {
        await prisma.supportEvent.create({
            data: { event: 'pass_redeem', label: 'card_premiere', cardId: /^[a-z0-9]{20,40}$/i.test(pageId) ? pageId : null, path: `/b/${pageId}` },
        });
    } catch { }
}

/**
 * redeemPass({ key, pageId, editToken })
 *   → { ok: true, plan, remaining, already, repeat, changed, pageId }
 *   | { ok: false, code: 'pass_invalid' | 'pass_expired' | 'pass_limit' | 'not_owner' | 'not_found' }
 * Throws on a database error (the route answers 503 retry: nothing is left half-done).
 *
 *   already  the card already had Premiere or Group before this call: nothing
 *            is consumed and nothing changes.
 *   repeat   this card was already redeemed with this pass (a retry or a
 *            double tap): success, counted once. The card is re-checked and
 *            raised if an earlier attempt died between the two writes.
 *
 * Order of checks: key shape and pass → card exists → edit token (constant
 * time) → idempotent repeat → expiry → already Premiere+ → limit. Then the
 * write sequence (no interactive transaction, so it runs on Workers):
 *   1. insert PassRedemption (unique (orderId, pageId): a concurrent retry
 *      for the same card hits P2002 and counts as a repeat);
 *   2. re-count; over the limit → delete our row. Every surviving row saw a
 *      count ≤ limit after its own insert, so the final count can never
 *      exceed it. Racing redeems on the last slots may all back off at once,
 *      so a back-off retries (up to 3 tries, small jitter) while a slot is
 *      still free; with none free it is 'pass_limit';
 *   3. raise the card to Premiere; a failure deletes our row and rethrows;
 *      a card that turned Premiere+ meanwhile deletes it too (not consumed).
 */
export async function redeemPass({ key, pageId, editToken, now = new Date() }) {
    const id = cleanPageId(pageId);
    const pass = await findPass(key, { now });
    if (!pass) return fail('pass_invalid');
    if (!id) return fail('not_found');

    const page = await prisma.birthdayPage.findUnique({ where: { id }, select: PAGE_SELECT });
    if (!page) return fail('not_found');
    // Legacy cards (no edit token) have no owner secret: nobody can prove it.
    if (!page.editToken || !secretsMatch(page.editToken, typeof editToken === 'string' ? editToken : '')) {
        return fail('not_owner');
    }

    const current = getPlan(page);
    const premiere = PLAN_RANK.premiere;

    // A retry for a card this pass already covers: success, never counted twice.
    const prior = await prisma.passRedemption.findUnique({
        where: { orderId_pageId: { orderId: pass.orderId, pageId: id } },
        select: { id: true },
    });
    if (prior) return repeatResult({ pass, id, current });

    if (pass.expired) return fail('pass_expired');

    if (PLAN_RANK[current] >= premiere) {
        return { ok: true, plan: current, remaining: pass.remaining, already: true, repeat: false, changed: false, pageId: id };
    }

    let row = null;
    let total = 0;
    for (let attempt = 0; attempt < MAX_SLOT_TRIES && !row; attempt++) {
        if (attempt > 0) {
            // Everyone who raced for the last slots backed off together: wait a
            // moment (jittered) and look again before giving up.
            await new Promise((resolve) => setTimeout(resolve, 25 + Math.floor(Math.random() * 75)));
            const used = await prisma.passRedemption.count({ where: { orderId: pass.orderId } });
            if (used >= PASS_CARD_LIMIT) return fail('pass_limit');
        } else if (pass.used >= PASS_CARD_LIMIT) {
            return fail('pass_limit');
        }

        let created;
        try {
            created = await prisma.passRedemption.create({ data: { orderId: pass.orderId, pageId: id }, select: { id: true } });
        } catch (err) {
            // A parallel request for this very card won the insert: it is a repeat.
            if (err?.code === 'P2002') return repeatResult({ pass, id, current });
            throw err;
        }

        total = await prisma.passRedemption.count({ where: { orderId: pass.orderId } });
        if (total <= PASS_CARD_LIMIT) {
            row = created;
        } else {
            await dropRedemption(created.id);
        }
    }
    if (!row) return fail('pass_limit');

    let result;
    try {
        result = await grantCardTier({ pageId: id, tier: 'card_premiere' });
    } catch (err) {
        await dropRedemption(row.id);
        throw err;
    }
    if (!result.granted) {
        await dropRedemption(row.id);
        return fail('not_found');
    }
    if (PLAN_RANK[result.fromPlan] >= premiere) {
        // The card became Premiere+ between the check and the write (a paid
        // upgrade landed): the pass was not needed, so it is not used.
        await dropRedemption(row.id);
        return { ok: true, plan: result.plan, remaining: Math.max(0, PASS_CARD_LIMIT - (total - 1)), already: true, repeat: false, changed: false, pageId: id };
    }

    await recordRedeemEvent(id);
    return {
        ok: true,
        plan: result.plan,
        remaining: Math.max(0, PASS_CARD_LIMIT - total),
        already: false,
        repeat: false,
        changed: !!result.changed,
        pageId: id,
    };
}

/** Success for a card this pass already covers; re-raises it if an earlier try died half-way. */
async function repeatResult({ pass, id, current }) {
    let plan = current;
    let changed = false;
    if (PLAN_RANK[current] < PLAN_RANK.premiere) {
        const result = await grantCardTier({ pageId: id, tier: 'card_premiere' });
        plan = result.plan || current;
        changed = !!result.changed;
    }
    return { ok: true, plan, remaining: pass.remaining, already: false, repeat: true, changed, pageId: id };
}

/**
 * Local dev / keyless QA only (the caller checks testPaymentsAllowed()): a
 * PAID test pass and its key, so the /pass flow runs without Razorpay keys.
 * provider 'test' marks the row; no revenue event, no receipt email.
 * → { orderId, unlockKey } | null.
 */
export async function mintTestPass({ region = 'IN', buyerContact = null } = {}) {
    const price = priceOf('pass', region);
    const orderId = `test_pass_${crypto.randomBytes(8).toString('hex')}`;
    const unlockKey = mintUnlockToken('pass');
    try {
        await prisma.premiumOrder.create({
            data: {
                provider: 'test',
                orderId,
                amount: price.minor,
                currency: price.currency,
                status: 'paid',
                paidAt: new Date(),
                tier: 'pass',
                unlockToken: unlockKey,
                buyerContact,
                // Nothing to send: marks the (non-existent) receipt as handled.
                receiptSentAt: new Date(),
            },
        });
        return { orderId, unlockKey };
    } catch (err) {
        console.error('[Pass] test pass could not be saved:', err?.message || err);
        return null;
    }
}
