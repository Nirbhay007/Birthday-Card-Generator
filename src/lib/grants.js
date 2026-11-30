/**
 * Grants: the ONE place a payment switches a card on (server only).
 *
 * /api/premium/verify, the Razorpay webhook and the status poller all call
 * applyOrderGrant(); test mode calls applyTestGrant(). Rules:
 *   - flags and plan come only from grantsFor(tier) in pricing.js;
 *   - the universe grants nothing on a card (grantsFor → null);
 *   - plans only ever go up (higherPlan), so replays and late webhooks can
 *     never downgrade a card;
 *   - an order grants once: PremiumOrder.grantedAt is set after the grant,
 *     and a set grantedAt short-circuits every later call. The grant itself is
 *     monotonic, so two racing callers applying it twice is harmless.
 *
 * Also home to the validators for the Premiere card inputs (voice note,
 * midnight reveal, secret gift) shared by POST and PATCH /api/birthday.
 */
import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { sendEmailAlert } from '@/lib/alerts';
import { CARD_TIER_IDS, COUNTS, PLAN_RANK, TIERS, grantsFor, higherPlan } from '@/lib/pricing';
import { getEntitlements, getPlan } from '@/lib/entitlements';
import { cleanPageId } from '@/lib/razorpayOrders';
import { sanitizeText } from '@/lib/utils';

const PAGE_SELECT = { id: true, plan: true, isVip: true, isVipPro: true, isGroup: true };

/**
 * Literal paths only (Next: "if path is a literal path, omit type"). The
 * route pattern '/b/[id]' would mark EVERY card stale on every payment once
 * OpenNext has a real tag cache. On Workers this relies on the DO tag cache
 * in open-next.config.ts (without one it is a no-op and the 1h ISR copy
 * survives a grant); worker.js separately purges the 60s edge copy.
 */
function revalidateCard(pageId, { group = false } = {}) {
    try {
        revalidatePath(`/b/${pageId}`);
        if (group) revalidatePath(`/b/${pageId}/add`);
    } catch {
        // Outside a request scope (or on OpenNext, where worker.js purges the
        // edge cache from the verify response instead). Never fatal.
    }
}

function snapshot(page) {
    if (!page) return { plan: null, paid: false };
    const ent = getEntitlements(page);
    return { plan: ent.plan, paid: ent.paid };
}

/**
 * Apply a tier's grants to one card. → { granted, changed, plan, paid, pageId, reason? }
 *   granted: the tier's grants are now in effect on the card
 *   changed: this call actually wrote to the card
 * Throws on DB errors (callers decide how loud to be).
 */
async function grantPage({ pageId, tier }) {
    const id = cleanPageId(pageId);
    if (!id) return { granted: false, changed: false, plan: null, paid: false, pageId: null, reason: 'no_page' };

    const page = await prisma.birthdayPage.findUnique({ where: { id }, select: PAGE_SELECT });
    if (!page) return { granted: false, changed: false, plan: null, paid: false, pageId: id, reason: 'page_not_found' };

    const grants = grantsFor(tier);
    if (!grants) return { granted: false, changed: false, ...snapshot(page), pageId: id, reason: 'no_grants' };

    const current = getPlan(page);
    const newPlan = higherPlan(current, grants.plan);
    const data = {};
    if (grants.isVip && !page.isVip) data.isVip = true;
    if (grants.isVipPro && !page.isVipPro) data.isVipPro = true;
    if (grants.isGroup && !page.isGroup) data.isGroup = true;
    // Write the plan only when it rises (or an explicit plan disagrees).
    // A legacy row (plan null) that already has this plan keeps plan null, so
    // it keeps its legacy perks such as scheduled delivery on old VIP cards.
    if (newPlan !== current || (page.plan && page.plan !== newPlan)) data.plan = newPlan;

    if (Object.keys(data).length === 0) {
        return { granted: true, changed: false, plan: current, paid: true, pageId: id };
    }

    const updated = await prisma.birthdayPage.update({ where: { id }, data, select: PAGE_SELECT });
    revalidateCard(id, { group: !!grants.isGroup });
    return { granted: true, changed: true, ...snapshot(updated), pageId: id };
}

async function alertGrantFailure({ orderId, tier, pageId, error }) {
    try {
        await sendEmailAlert({
            title: 'Paid upgrade could not be applied',
            message: `Order ${String(orderId || 'test').slice(0, 40)} (${tier || 'unknown tier'}) for card ${pageId || 'none'} was paid, but the grant failed: ${String(error).slice(0, 300)}. The status poller retries automatically; check the card if it stays free.`,
            level: 'critical',
        });
    } catch {
        // Alerts are best-effort.
    }
}

/**
 * A paid order that switched nothing on: the card already had this plan.
 * When another paid order already covers it, the buyer most likely paid
 * twice (two tabs, a second device, a retry after a slow UPI app). The owner
 * is told so they can refund. A race between /verify and the webhook for the
 * SAME order never alerts (the other order must have a different id).
 */
async function alertIfDuplicatePayment({ orderId, tier, pageId }) {
    try {
        const rank = PLAN_RANK[TIERS[tier]?.plan] || 0;
        if (!pageId || !orderId || !rank) return;
        const covering = CARD_TIER_IDS.filter((t) => (PLAN_RANK[TIERS[t].plan] || 0) >= rank);
        const other = await prisma.premiumOrder.findFirst({
            where: { pageId, status: 'paid', tier: { in: covering }, orderId: { not: String(orderId) } },
            select: { orderId: true, tier: true },
        });
        if (!other) return;
        await sendEmailAlert({
            title: 'Possible double payment',
            message: `Order ${String(orderId).slice(0, 40)} (${tier}) was paid for card ${pageId}, which already had that plan from order ${String(other.orderId).slice(0, 40)} (${other.tier}). Nothing new was switched on: consider refunding ${String(orderId).slice(0, 40)}.`,
            level: 'warning',
        });
    } catch {
        // Best-effort.
    }
}

/**
 * applyOrderGrant({ orderId, tier, pageId })
 *   → { granted, changed, alreadyGranted?, plan, paid, pageId, reason?, error? }
 *
 * 1. If the order's grantedAt is already set, nothing is granted again; the
 *    card's current plan is returned.
 * 2. grantsFor(tier): the universe returns null and never touches a card.
 * 3–5. Load the card, raise it to higherPlan(current, grants.plan), set the
 *    flags (isGroup is never cleared).
 * 6. PremiumOrder.grantedAt = now.
 * On a DB error: { granted:false, error } and the owner is alerted.
 */
export async function applyOrderGrant({ orderId, tier, pageId }) {
    const id = cleanPageId(pageId);
    try {
        let order = null;
        if (orderId) {
            order = await prisma.premiumOrder.findUnique({
                where: { orderId: String(orderId) },
                select: { grantedAt: true },
            });
        }

        if (order?.grantedAt) {
            const page = id ? await prisma.birthdayPage.findUnique({ where: { id }, select: PAGE_SELECT }) : null;
            return { granted: false, changed: false, alreadyGranted: true, ...snapshot(page), pageId: id };
        }

        const result = await grantPage({ pageId: id, tier });

        if (result.granted && orderId) {
            await prisma.premiumOrder.updateMany({
                where: { orderId: String(orderId), grantedAt: null },
                data: { grantedAt: new Date() },
            });
            if (!result.changed) alertIfDuplicatePayment({ orderId, tier, pageId: id }).catch(() => { });
        }

        if (result.reason === 'page_not_found' && grantsFor(tier)) {
            console.error(`Grant target card missing: order ${orderId}, card ${id}`);
            await alertGrantFailure({ orderId, tier, pageId: id, error: 'card not found' });
            return { ...result, error: 'page_not_found' };
        }

        return result;
    } catch (error) {
        const message = error?.message || String(error);
        console.error(`Grant failed for order ${orderId} (${tier}) on card ${id}:`, message);
        await alertGrantFailure({ orderId, tier, pageId: id, error: message });
        return { granted: false, changed: false, plan: null, paid: false, pageId: id, error: message };
    }
}

/**
 * Test-mode purchase (provider:'test'): the same plan-rank logic with no
 * order row. Always sets isVip and isVipPro for a card tier.
 * → { granted, changed, plan, paid, pageId, reason?, error? }
 */
export async function applyTestGrant({ pageId, tier }) {
    const id = cleanPageId(pageId);
    try {
        return await grantPage({ pageId: id, tier });
    } catch (error) {
        const message = error?.message || String(error);
        console.error(`Test grant failed (${tier}) on card ${id}:`, message);
        return { granted: false, changed: false, plan: null, paid: false, pageId: id, error: message };
    }
}

/* ------------------------------------------------------------------------ */
/* Premiere card inputs (POST /api/birthday and PATCH /api/birthday/[id])   */
/* ------------------------------------------------------------------------ */

export const VOICE_URL_MAX = 500;
export const SECRET_GIFT_MAX = COUNTS.secretGiftChars; // 140
const REVEAL_MIN_LEAD_MS = 5 * 60 * 1000; // now + 5 minutes
const REVEAL_MAX_LEAD_MS = 400 * 24 * 60 * 60 * 1000; // now + 400 days

function r2PublicBase() {
    const base = (process.env.R2_PUBLIC_DOMAIN || '').trim().replace(/\/+$/, '');
    return /^https:\/\//i.test(base) ? base : '';
}

/**
 * Local dev/QA uploads (no R2 configured) are served by
 * GET /api/upload?key=voice/… on the dev host (localhost, or the LAN address
 * a phone used to reach the dev server). Never accepted in production.
 */
function devUploadKey(parsed) {
    if (process.env.NODE_ENV === 'production') return null;
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.pathname !== '/api/upload') return null;
    return parsed.searchParams.get('key');
}

/**
 * The R2 object key a stored voice URL points at, only when it is under
 * voice/ (so a crafted URL can never make the cleanup cron delete a photo).
 */
export function voiceKeyFromUrl(url) {
    if (typeof url !== 'string' || !url) return null;
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return null;
    }
    const devKey = devUploadKey(parsed);
    const base = r2PublicBase();
    let key;
    if (devKey) key = devKey;
    else if (base && url.startsWith(`${base}/`)) key = url.slice(base.length + 1).split(/[?#]/)[0];
    else key = parsed.pathname.replace(/^\/+/, '');
    try {
        key = decodeURIComponent(key);
    } catch {
        return null;
    }
    return /^voice\/[A-Za-z0-9._-]+$/.test(key) ? key : null;
}

/**
 * voiceUrl → the cleaned URL, or null when empty or not acceptable.
 * Accepted: an https URL (≤ 500 chars) for an object under voice/ — on the
 * configured R2 public base when one is set. Dev/QA also accepts the local
 * upload fallback URL.
 */
export function cleanVoiceUrl(value) {
    if (typeof value !== 'string') return null;
    const url = value.trim();
    if (!url || url.length > VOICE_URL_MAX) return null;
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return null;
    }
    if (devUploadKey(parsed)) return voiceKeyFromUrl(url) ? url : null;
    if (parsed.protocol !== 'https:') return null;
    const base = r2PublicBase();
    if (base && !url.startsWith(`${base}/voice/`)) return null;
    return voiceKeyFromUrl(url) ? url : null;
}

/**
 * revealAt → a Date between now + 5 minutes and now + 400 days, else null.
 * Accepts an ISO string, epoch milliseconds or a Date.
 */
export function cleanRevealAt(value, now = Date.now()) {
    if (value === null || value === undefined || value === '') return null;
    const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
    const time = date.getTime();
    if (!Number.isFinite(time)) return null;
    if (time < now + REVEAL_MIN_LEAD_MS || time > now + REVEAL_MAX_LEAD_MS) return null;
    return date;
}

/** secretGift → one printable line, control characters stripped, ≤ 140 chars, or null. */
export function cleanSecretGift(value) {
    if (typeof value !== 'string') return null;
    const line = value
        .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const clean = sanitizeText(line, SECRET_GIFT_MAX, { trim: true });
    return clean || null;
}
