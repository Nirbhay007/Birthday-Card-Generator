/**
 * Grants: the ONE place a payment switches a card on (server only).
 *
 * /api/premium/verify, the Razorpay webhook and the status poller all call
 * applyOrderGrant(); test mode calls applyTestGrant(). Rules:
 *   - flags and plan come only from grantsFor(tier) in pricing.js;
 *   - the universe grants nothing on a card (grantsFor → null);
 *   - plans only ever go up, even when grants race: the flags are set-only
 *     and the plan is written by a CONDITIONAL update ("only if the stored
 *     plan is lower"), never read-then-write, so a late VIP webhook can never
 *     overwrite a Premiere that landed a moment earlier;
 *   - an order grants once: PremiumOrder.grantedAt is set after the grant
 *     (conditionally, so exactly one caller wins), and a set grantedAt
 *     short-circuits every later call.
 *
 * Birthday Pass (tier 'pass'): a paid pass grants nothing on a card by itself
 * (grantsFor → null, like the universe). Its key is minted here
 * (mintUnlockToken) and redeemed per card by lib/pass.js, which raises the
 * card through grantCardTier() below, the very same conditional plan write a
 * card_premiere payment uses.
 *
 * "Their song" (tier 'song'): an add-on on any plan. Paying grants nothing on
 * the card's plan; it unlocks the Song the order names and starts its first
 * take (lib/songs/grant.js grantSongOrder, reached through applyOrderGrant).
 * hasOrderGrant(tier) is what the grant sites ask, so a song order is applied
 * exactly where a card plan is.
 *
 * Also home to the validators for the Premiere card inputs (voice note,
 * midnight reveal, secret gift) shared by POST and PATCH /api/birthday.
 */
import crypto from 'crypto';
import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { afterResponse, queueAlert, sendEmailAlert } from '@/lib/alerts';
import { parseBuyerEmail } from '@/lib/email';
import { CARD_TIER_IDS, COUNTS, PLAN_RANK, PLAN_TO_TIER, TIERS, grantsFor, higherPlan, priceOf, upgradeQuote } from '@/lib/pricing';
import { getEntitlements, getPlan } from '@/lib/entitlements';
import { PASS_KEY_PREFIX } from '@/lib/passKey';
import { cleanPageId, regionForCurrency } from '@/lib/razorpayOrders';
import { sanitizeText } from '@/lib/utils';
import { grantSongOrder } from '@/lib/songs/grant';

const PAGE_SELECT = { id: true, plan: true, isVip: true, isVipPro: true, isGroup: true };
const CARD_PLANS = ['vip', 'premiere', 'group'];
const DAY_MS = 24 * 60 * 60 * 1000;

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
 * The `where` of the plan write: the card may only move UP to `newPlan`.
 * Matches a stored plan below it, a stored value that is not a card plan at
 * all, and a legacy row (plan null) whose plan derived from its flags is
 * below it. Legacy rows that already have the plan through their flags are
 * left alone, so they keep their legacy perks (scheduled delivery on old VIP
 * cards) and keep plan null.
 */
function planRaiseWhere(id, newPlan) {
    const rank = PLAN_RANK[newPlan] || 0;
    const lower = CARD_PLANS.filter((plan) => PLAN_RANK[plan] < rank);
    const legacy = { plan: null };
    if (rank <= PLAN_RANK.vip) Object.assign(legacy, { isGroup: false, isVip: false, isVipPro: false });
    else if (rank <= PLAN_RANK.premiere) legacy.isGroup = false;
    return { id, OR: [{ plan: { in: lower } }, { plan: { notIn: CARD_PLANS } }, legacy] };
}

/**
 * Apply a tier's grants to one card. → { granted, changed, plan, paid, pageId, fromPlan, reason? }
 *   granted: the tier's grants are now in effect on the card
 *   changed: this call actually wrote to the card
 *   fromPlan: the card's plan before this call (what the order was priced from)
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
    const flags = {};
    if (grants.isVip && !page.isVip) flags.isVip = true;
    if (grants.isVipPro && !page.isVipPro) flags.isVipPro = true;
    if (grants.isGroup && !page.isGroup) flags.isGroup = true;
    // A plan value that is not a card plan ('free', junk) is replaced too.
    const planWrite = newPlan !== current || (!!page.plan && !CARD_PLANS.includes(page.plan));

    if (!planWrite && Object.keys(flags).length === 0) {
        return { granted: true, changed: false, plan: current, paid: true, pageId: id, fromPlan: current };
    }

    // Plan first: the legacy-row condition looks at the flags, which the next
    // write sets. Both writes only ever move a card up, so racing grants of
    // different tiers converge on the highest one whatever their order.
    let changed = false;
    if (planWrite) {
        const raised = await prisma.birthdayPage.updateMany({ where: planRaiseWhere(id, newPlan), data: { plan: newPlan } });
        changed = raised.count > 0;
    }
    if (Object.keys(flags).length) {
        const set = await prisma.birthdayPage.updateMany({ where: { id }, data: flags });
        changed = changed || set.count > 0;
    }

    const after = await prisma.birthdayPage.findUnique({ where: { id }, select: PAGE_SELECT });
    if (changed) revalidateCard(id, { group: !!grants.isGroup });
    return { granted: true, changed, ...snapshot(after || page), pageId: id, fromPlan: current };
}

function alertGrantFailure({ orderId, tier, pageId, error }) {
    queueAlert({
        title: 'Paid upgrade could not be applied',
        message: `Order ${String(orderId || 'test').slice(0, 40)} (${tier || 'unknown tier'}) for card ${pageId || 'none'} was paid, but the grant failed: ${String(error).slice(0, 300)}. The status poller retries automatically; check the card if it stays free.`,
        level: 'critical',
        key: `grant-failed:${orderId || pageId || 'test'}`,
    });
}

/**
 * The magic-link key an order is paid with: `pass_<48 hex>` for the Birthday
 * Pass, `unlock_<48 hex>` for everything else (the universe's key; card
 * orders keep one too). 192 bits of crypto.randomBytes either way. The ONE
 * minting function: /verify and the webhook both call it, so the two paths
 * can never disagree about a tier's key format.
 */
export function mintUnlockToken(tier) {
    const prefix = tier === 'pass' ? PASS_KEY_PREFIX : 'unlock_';
    return `${prefix}${crypto.randomBytes(24).toString('hex')}`;
}

/**
 * Raise ONE card to a card tier's plan with the conditional writes above
 * (never a downgrade, set-only flags). Used by the Birthday Pass redemption.
 * → { granted, changed, plan, paid, pageId, fromPlan, reason? }; `fromPlan` is
 * the plan the card had before this call. Throws on a database error (the
 * caller rolls its own bookkeeping back).
 */
export async function grantCardTier({ pageId, tier }) {
    return grantPage({ pageId, tier });
}

/**
 * Money checks for ONE card order, run once, right after its grant landed
 * (the grantedAt claim): whatever the card now is, did the buyer pay for it
 * more than once? (Runs inside afterResponse(): it awaits its alert.)
 *
 * Every paid card order counts as the fraction of the CURRENT plan's full
 * price it covers (pay-the-difference orders are fractions that add up to
 * exactly 1: ₹49 of ₹99 + ₹50 of ₹99). More than 1 means an overpayment, in
 * any mix of currencies, whether or not this grant changed anything: a free
 * card that paid VIP ₹49 in one tab and Premiere ₹99 in another is raised to
 * Premiere AND overpaid by ₹49.
 */
async function checkCardOverpayment({ orderId, pageId, plan }) {
    try {
        const tierId = PLAN_TO_TIER[plan];
        if (!pageId || !orderId || !tierId) return;
        const orders = await prisma.premiumOrder.findMany({
            where: { pageId, status: 'paid', tier: { in: CARD_TIER_IDS } },
            select: { orderId: true, tier: true, amount: true, currency: true },
        });
        if (orders.length < 2) return;
        let covered = 0;
        for (const o of orders) {
            const full = priceOf(tierId, regionForCurrency(o.currency))?.minor || 0;
            if (full > 0) covered += o.amount / full;
        }
        if (covered <= 1.0001) return;
        const list = orders.map((o) => `${String(o.orderId).slice(0, 40)} (${o.tier}, ${o.amount} ${o.currency})`).join('; ');
        await sendEmailAlert({
            title: 'Possible double payment (card)',
            message: `Card ${pageId} is on the ${plan} plan, but its paid orders add up to ${(covered * 100).toFixed(0)}% of that plan's price: ${list}. Order ${String(orderId).slice(0, 40)} was the latest grant. Consider refunding the surplus.`,
            level: 'warning',
            key: `double-card:${orderId}`,
        });
    } catch (err) {
        console.error('[Grants] overpayment check failed:', err?.message || err);
    }
}

/**
 * The order was paid for less than a fresh order would cost now (for example
 * a ₹50 VIP→Premiere upgrade order whose card was lowered back to free by a
 * refund before the late payment landed). The buyer paid what we asked, so
 * the grant stands; the owner is told about the gap.
 */
async function checkUnderpayment({ orderId, tier, amount, currency, fromPlan }) {
    try {
        if (!orderId || !amount || !fromPlan) return;
        const quote = upgradeQuote(tier, fromPlan, regionForCurrency(currency));
        if (!quote || quote.included || amount >= quote.minor) return;
        await sendEmailAlert({
            title: 'Card granted for less than its current price',
            message: `Order ${String(orderId).slice(0, 40)} (${tier}) paid ${amount} ${currency}, but a ${fromPlan} card would pay ${quote.minor} ${quote.currency} for it now. The grant was applied anyway; check whether the card's plan was lowered while this checkout was open.`,
            level: 'warning',
            key: `underpaid:${orderId}`,
        });
    } catch (err) {
        console.error('[Grants] underpayment check failed:', err?.message || err);
    }
}

/**
 * A second paid Love Letter order for the same buyer email and recipient
 * within 24 hours is almost always the same gift paid twice (a late UPI
 * approval plus a retry): tell the owner so one can be refunded. Call once,
 * when an order transitions to paid, inside afterResponse() (it awaits its
 * alert; it never throws).
 */
export async function checkDuplicateUniversePayment(orderId) {
    try {
        if (!orderId) return;
        const row = await prisma.premiumOrder.findUnique({
            where: { orderId: String(orderId) },
            select: { orderId: true, tier: true, boundTo: true, buyerContact: true, paidAt: true, createdAt: true },
        });
        if (!row || (row.tier && row.tier !== 'universe') || !row.boundTo) return;
        const email = parseBuyerEmail(row.buyerContact);
        if (!email) return;
        const at = (row.paidAt || row.createdAt || new Date()).getTime();
        const others = await prisma.premiumOrder.findMany({
            where: {
                status: 'paid',
                orderId: { not: row.orderId },
                boundTo: row.boundTo,
                OR: [{ tier: 'universe' }, { tier: null }],
                buyerContact: { contains: email, mode: 'insensitive' },
                paidAt: { gte: new Date(at - DAY_MS), lte: new Date(at + DAY_MS) },
            },
            select: { orderId: true, amount: true, currency: true },
        });
        if (!others.length) return;
        await sendEmailAlert({
            title: 'Possible double payment (Love Letter)',
            message: `Order ${String(row.orderId).slice(0, 40)} and ${others.map((o) => `${String(o.orderId).slice(0, 40)} (${o.amount} ${o.currency})`).join(', ')} are both paid for the same buyer email and the same recipient within 24 hours. Likely the same gift paid twice: consider refunding one.`,
            level: 'warning',
            key: `double-universe:${row.orderId}`,
        });
    } catch (err) {
        console.error('[Grants] universe duplicate check failed:', err?.message || err);
    }
}

/**
 * A second paid Birthday Pass for the same buyer email within 24 hours is
 * almost always one pass paid twice (a late UPI approval plus a retry): tell
 * the owner so one can be refunded. Call once, when a pass order transitions
 * to paid, inside afterResponse() (it awaits its alert; it never throws).
 */
export async function checkDuplicatePassPayment(orderId) {
    try {
        if (!orderId) return;
        const row = await prisma.premiumOrder.findUnique({
            where: { orderId: String(orderId) },
            select: { orderId: true, tier: true, buyerContact: true, paidAt: true, createdAt: true },
        });
        if (!row || row.tier !== 'pass') return;
        const email = parseBuyerEmail(row.buyerContact);
        if (!email) return;
        const at = (row.paidAt || row.createdAt || new Date()).getTime();
        const others = await prisma.premiumOrder.findMany({
            where: {
                status: 'paid',
                tier: 'pass',
                orderId: { not: row.orderId },
                buyerContact: { contains: email, mode: 'insensitive' },
                paidAt: { gte: new Date(at - DAY_MS), lte: new Date(at + DAY_MS) },
            },
            select: { orderId: true, amount: true, currency: true },
        });
        if (!others.length) return;
        await sendEmailAlert({
            title: 'Possible double payment (Birthday Pass)',
            message: `Order ${String(row.orderId).slice(0, 40)} and ${others.map((o) => `${String(o.orderId).slice(0, 40)} (${o.amount} ${o.currency})`).join(', ')} are both paid Birthday Passes for the same buyer email within 24 hours. Likely one pass paid twice: consider refunding one (refund the one with no redemptions).`,
            level: 'warning',
            key: `double-pass:${row.orderId}`,
        });
    } catch (err) {
        console.error('[Grants] pass duplicate check failed:', err?.message || err);
    }
}

const CARD_ID_RE = /^[a-z0-9]{20,40}$/i;

/**
 * The revenue event, written once per order on its transition to paid (by
 * /verify or the webhook, whichever wins). `amount` is MINOR units with its
 * `currency`, `label` is the tier, `cardId` the card for card orders. Never
 * throws: analytics must not break a payment.
 */
export async function recordPaidEvent({ orderId, tier, amount, currency, pageId }) {
    try {
        const minor = Number.isFinite(Number(amount)) ? Math.round(Number(amount)) : 0;
        const code = String(currency || '').toUpperCase();
        await prisma.supportEvent.create({
            data: {
                event: 'premium_paid',
                amount: minor > 0 ? minor : null,
                currency: minor > 0 && (code === 'INR' || code === 'USD') ? code : null,
                label: typeof tier === 'string' && /^[a-z0-9_:-]{1,40}$/.test(tier) ? tier : null,
                cardId: typeof pageId === 'string' && CARD_ID_RE.test(pageId) ? pageId : null,
                path: pageId ? `/b/${pageId}` : `${tier === 'pass' ? '/pass' : '/premium'} (order ${String(orderId).slice(0, 24)})`,
            },
        });
    } catch { }
}

/**
 * Does paying for this tier switch anything on? A card plan raises the card; a
 * song order unlocks its song. The universe and the pass grant nothing here
 * (the pass is redeemed per card by lib/pass.js).
 */
export function hasOrderGrant(tier) {
    return !!grantsFor(tier) || tier === 'song';
}

/**
 * applyOrderGrant({ orderId, tier, pageId, songId? })
 *   → { granted, changed, alreadyGranted?, plan, paid, pageId, reason?, error? }
 *
 * A song order (tier 'song') is handed to grantSongOrder; `songId` is read from
 * the order row, and only needed here when a caller has no row.
 *
 * 1. If the order's grantedAt is already set, nothing is granted again; the
 *    card's current plan is returned.
 * 2. grantsFor(tier): the universe returns null and never touches a card.
 * 3–5. Load the card, raise it to higherPlan(current, grants.plan) with
 *    conditional writes, set the flags (isGroup is never cleared).
 * 6. PremiumOrder.grantedAt = now (conditional: one caller wins). The winner
 *    then runs the money checks after the response.
 * On a DB error: { granted:false, error } and the owner is alerted.
 */
export async function applyOrderGrant({ orderId, tier, pageId, songId }) {
    if (tier === 'song') return grantSongOrder({ orderId, songId, pageId });
    const id = cleanPageId(pageId);
    try {
        let order = null;
        if (orderId) {
            order = await prisma.premiumOrder.findUnique({
                where: { orderId: String(orderId) },
                select: { grantedAt: true, amount: true, currency: true },
            });
        }

        if (order?.grantedAt) {
            const page = id ? await prisma.birthdayPage.findUnique({ where: { id }, select: PAGE_SELECT }) : null;
            return { granted: false, changed: false, alreadyGranted: true, ...snapshot(page), pageId: id };
        }

        const result = await grantPage({ pageId: id, tier });

        if (result.granted && orderId) {
            const claim = await prisma.premiumOrder.updateMany({
                where: { orderId: String(orderId), grantedAt: null },
                data: { grantedAt: new Date() },
            });
            if (claim.count === 1) {
                afterResponse(async () => {
                    await checkCardOverpayment({ orderId, pageId: id, plan: result.plan });
                    if (order) {
                        await checkUnderpayment({ orderId, tier, amount: order.amount, currency: order.currency, fromPlan: result.fromPlan });
                    }
                });
            }
        }

        if (result.reason === 'page_not_found' && grantsFor(tier)) {
            console.error(`Grant target card missing: order ${orderId}, card ${id}`);
            alertGrantFailure({ orderId, tier, pageId: id, error: 'card not found' });
            return { ...result, error: 'page_not_found' };
        }

        return result;
    } catch (error) {
        const message = error?.message || String(error);
        console.error(`Grant failed for order ${orderId} (${tier}) on card ${id}:`, message);
        alertGrantFailure({ orderId, tier, pageId: id, error: message });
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
