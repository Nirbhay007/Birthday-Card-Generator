/**
 * Razorpay Orders API helpers (server only) plus small order-shape helpers
 * shared by the order, verify, webhook and resume routes.
 *
 * The Orders API is called with native fetch instead of the axios-based Node
 * SDK, whose error normaliser throws TypeError on an undefined err.response
 * inside Cloudflare Workers.
 */
import { PLAN_RANK, TIERS, isTierId, upgradeQuote } from '@/lib/pricing';
import { getPlan } from '@/lib/entitlements';

const API = 'https://api.razorpay.com/v1/orders';

function basicAuth(keyId, secret) {
    return `Basic ${Buffer.from(`${keyId}:${secret}`).toString('base64')}`;
}

/**
 * POST /v1/orders. Retries once on transient network or 5xx errors.
 * Resolves to the Razorpay order object; throws an Error carrying
 * `statusCode` and `code` from Razorpay on failure.
 */
export async function createRazorpayOrder({ keyId, secret, payload }) {
    let lastError;

    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            const response = await fetch(API, {
                method: 'POST',
                headers: {
                    Authorization: basicAuth(keyId, secret),
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(payload),
                signal: AbortSignal.timeout(10000),
            });

            const raw = await response.text();
            let data = null;
            try {
                data = raw ? JSON.parse(raw) : null;
            } catch {
                data = null;
            }

            if (response.ok && data?.id) {
                return data;
            }

            const err = new Error(data?.error?.description || raw.slice(0, 300) || `HTTP ${response.status}`);
            err.statusCode = response.status;
            err.code = data?.error?.code || null;

            if (response.status >= 500 && attempt < 2) {
                lastError = err;
                await new Promise((resolve) => setTimeout(resolve, 200));
                continue;
            }
            throw err;
        } catch (err) {
            lastError = err;
            const status = err?.statusCode;
            const retryable = !status || status >= 500;
            if (!retryable || attempt >= 2) {
                throw err;
            }
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
    }

    throw lastError;
}

/**
 * GET /v1/orders/{id} → { amount, amount_paid, currency, notes } or null.
 * Used only to recover a paid order whose local PremiumOrder row is missing,
 * so the server never has to trust the client's tier or record amount 0.
 * Never throws.
 */
export async function fetchRazorpayOrder(orderId, { keyId, secret } = {}) {
    if (!orderId || !keyId || !secret) return null;
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(String(orderId))) return null;
    try {
        const response = await fetch(`${API}/${encodeURIComponent(orderId)}`, {
            method: 'GET',
            headers: { Authorization: basicAuth(keyId, secret) },
            signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) return null;
        const data = await response.json().catch(() => null);
        if (!data || data.id !== orderId) return null;
        const amount = Number.isFinite(Number(data.amount)) ? Math.round(Number(data.amount)) : null;
        const amountPaid = Number.isFinite(Number(data.amount_paid)) ? Math.round(Number(data.amount_paid)) : null;
        return {
            amount,
            amount_paid: amountPaid,
            currency: typeof data.currency === 'string' ? data.currency.toUpperCase() : null,
            notes: data.notes && typeof data.notes === 'object' && !Array.isArray(data.notes) ? data.notes : {},
        };
    } catch (err) {
        console.error(`Razorpay order lookup failed for ${String(orderId).slice(0, 40)}:`, err?.message || err);
        return null;
    }
}

/** A Razorpay notes.pageId (or client pageId) cleaned to a safe card id, or null. */
export function cleanPageId(value) {
    if (typeof value !== 'string') return null;
    const id = value.trim().slice(0, 60);
    return /^[A-Za-z0-9_-]+$/.test(id) ? id : null;
}

/**
 * Universe recipient binding: the normalised `to` a magic link belongs to.
 * NFKC, lowercased, letters / marks / digits kept in any script (so Hindi,
 * Tamil or Arabic names survive), punctuation and emoji dropped, whitespace
 * collapsed, max 60 characters. A name made only of emoji or symbols keeps
 * its raw (NFKC, lowercased) text instead. null for an empty name.
 */
export function normalizeBoundTo(value) {
    if (typeof value !== 'string') return null;
    // A name with no letters or digits at all (emoji only, '★★'): bind to the
    // raw text instead, so the link still opens only that recipient.
    const raw = value
        .normalize('NFKC')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60)
        .trim();
    const clean = value
        .normalize('NFKC')
        .toLowerCase()
        // Variation selectors / joiners ride along with emoji, not names.
        .replace(/[\uFE00-\uFE0F\u200B-\u200D\u2060]|[\u{E0100}-\u{E01EF}]/gu, '')
        .replace(/[^\p{L}\p{M}\p{N}\s]+/gu, ' ')
        // A combining mark left without a letter to sit on is debris.
        .replace(/(^|\s)\p{M}+/gu, '$1')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60)
        .trim();
    return clean || raw || null;
}

/**
 * The studio parameters of a /premium link (PremiumPage SNAP_PARAMS). These
 * are the only query parameters ever copied from a stored snapshot into an
 * emailed or resumed link: anything else a buyer put in the snapshot (keys,
 * tracking, free text under other names) is dropped.
 */
export const UNIVERSE_SNAPSHOT_PARAMS = [
    'occasion', 'to', 'from', 'age', 'msg', 'rs', 'vs', 'theme', 'music', 'musicUrl', 'musicName', 'for', 'mode', 'photo', 'pics',
];

function parseSnapshot(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
        return new URL(value.trim(), 'https://birthdaygen.local');
    } catch {
        return null;
    }
}

/**
 * The recipient a /premium snapshot was made for, normalised like boundTo.
 * null when the URL is not a /premium link or has no `to`.
 */
export function boundToFromSnapshot(snapshotUrl) {
    const u = parseSnapshot(snapshotUrl);
    if (!u || u.pathname.replace(/\/+$/, '') !== '/premium') return null;
    return normalizeBoundTo(u.searchParams.get('to') || '');
}

/**
 * A checkout snapshot made safe to store (→ string | null). Only a /premium
 * link survives: another path, a non-http(s) URL, or an absolute URL on a
 * host that is not ours (`allowedHosts`, lower-case `host[:port]`) is
 * dropped. The hash and credential-like parameters (key, resume, rt, fresh)
 * are removed, so a stored snapshot can never carry an unlock key.
 */
export function cleanUniverseSnapshot(value, { allowedHosts = [] } = {}) {
    const raw = typeof value === 'string' ? value.trim() : '';
    const u = parseSnapshot(raw);
    if (!u || !/^https?:$/.test(u.protocol) || u.pathname.replace(/\/+$/, '') !== '/premium') return null;
    const absolute = /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith('//');
    if (absolute && !allowedHosts.map((h) => String(h).toLowerCase()).includes(u.host.toLowerCase())) return null;
    u.hash = '';
    for (const k of ['key', 'resume', 'rt', 'fresh']) u.searchParams.delete(k);
    return absolute ? u.toString() : `${u.pathname}${u.search}`;
}

/**
 * `to=…&from=…` (whitelisted studio parameters only, no key) of a stored
 * /premium snapshot. '' when it is not a /premium link or has no recipient.
 */
export function universeSnapshotParams(snapshotUrl) {
    const u = parseSnapshot(snapshotUrl);
    if (!u || u.pathname.replace(/\/+$/, '') !== '/premium' || !u.searchParams.get('to')) return '';
    const q = new URLSearchParams();
    for (const k of UNIVERSE_SNAPSHOT_PARAMS) {
        const v = u.searchParams.get(k);
        if (v) q.set(k, v);
    }
    return q.get('to') ? q.toString() : '';
}

/**
 * The hosts a snapshot URL may name: this request's host and the configured
 * site host. (Order and verify routes pass the result to cleanUniverseSnapshot.)
 */
export function snapshotHosts(request) {
    const hosts = new Set();
    try {
        if (request?.url) hosts.add(new URL(request.url).host.toLowerCase());
    } catch { }
    const header = request?.headers?.get?.('host');
    if (header) hosts.add(String(header).toLowerCase());
    for (const site of [process.env.NEXT_PUBLIC_SITE_URL, 'https://birthday.nirbhay.online']) {
        try {
            if (site) hosts.add(new URL(String(site).trim()).host.toLowerCase());
        } catch { }
    }
    return [...hosts];
}

/**
 * Buyer-supplied receipt contact (email and/or phone). Optional, never shown
 * on the card, and only used for support recovery. Control characters are
 * stripped so the value can never forge a second line in an admin view.
 */
export function cleanBuyerContact(value) {
    if (typeof value !== 'string') return null;
    const clean = value
        .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200);
    return clean || null;
}

// PremiumOrder.snapshotUrl is TEXT. A full universe (letter, reasons, vows,
// 12 photos) is a few thousand characters; this cap only stops abuse.
export const SNAPSHOT_MAX = 32000;

/**
 * A checkout snapshot URL kept whole (→ string | null). Over the cap, whole
 * trailing query parameters are dropped: a value is never cut mid-way (a
 * cut inside `vs` used to lose pics, photo and mode from the paid link).
 */
export function fitSnapshotUrl(value, max = SNAPSHOT_MAX) {
    if (typeof value !== 'string') return null;
    const raw = value.trim();
    if (!raw) return null;
    if (raw.length <= max) return raw;
    try {
        const url = new URL(raw);
        const entries = [...url.searchParams.entries()];
        while (entries.length) {
            entries.pop();
            url.search = new URLSearchParams(entries).toString();
            const out = url.toString();
            if (out.length <= max) {
                console.warn(`Snapshot URL over ${max} chars: kept ${entries.length} parameters.`);
                return out;
            }
        }
    } catch { }
    return null;
}

/** 'INR' → 'IN', anything else → 'INTL' (the order route only mints INR/USD). */
export function regionForCurrency(currency) {
    return String(currency || '').toUpperCase() === 'INR' ? 'IN' : 'INTL';
}

/**
 * The plan an order upgraded FROM, inferred from what was charged: an order
 * for a card tier that cost exactly price(tier) − price(plan) was a
 * pay-the-difference upgrade from that plan. null for full-price orders,
 * the universe, or amounts that match no step of the ladder.
 * (PremiumOrder has no fromPlan column; the ladder steps are unique.)
 */
export function inferFromPlan(tier, amount, currency) {
    if (!isTierId(tier)) return null;
    const target = TIERS[tier].plan;
    const minor = Math.round(Number(amount));
    if (!target || !Number.isFinite(minor) || minor <= 0) return null;
    const region = regionForCurrency(currency);
    for (const plan of ['vip', 'premiere']) {
        if (PLAN_RANK[plan] >= PLAN_RANK[target]) continue;
        const quote = upgradeQuote(tier, plan, region);
        if (quote && !quote.included && quote.minor === minor && quote.currency === String(currency || '').toUpperCase()) {
            return plan;
        }
    }
    return null;
}

/**
 * Is an unpaid card order still the right thing to charge for this card?
 * Orders keep the amount they were created with, so a card that moved up a
 * plan after the order was made would be overcharged by reopening it (a ₹99
 * Premiere order made on a free card, after the card became VIP, should now
 * cost ₹50). `page` is the card row (plan/isVip/isVipPro/isGroup).
 *
 * → { plan, included, repriced, quote }
 *   plan      the card's current plan (null when unknown or not a card tier)
 *   included  the card already has this tier's plan: never charge again
 *   repriced  the card's plan CHANGED since the order was made (up: it would
 *             overcharge; down, e.g. after a refund: it would grant the plan
 *             for less than it now costs): start a fresh order instead
 *   quote     what a fresh order would charge now ({ minor, label, currency })
 */
export function orderFreshness(tier, amount, currency, page) {
    const none = { plan: null, included: false, repriced: false, quote: null };
    if (!isTierId(tier) || !TIERS[tier].plan || !page) return none;
    const plan = getPlan(page);
    const target = TIERS[tier].plan;
    if (PLAN_RANK[plan] >= PLAN_RANK[target]) return { ...none, plan, included: true };
    const orderedFrom = inferFromPlan(tier, amount, currency) || 'free';
    const q = upgradeQuote(tier, plan, regionForCurrency(currency));
    return {
        plan,
        included: false,
        repriced: PLAN_RANK[plan] !== PLAN_RANK[orderedFrom],
        quote: q ? { minor: q.minor, label: q.label, currency: q.currency } : null,
    };
}
