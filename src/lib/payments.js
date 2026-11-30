/**
 * Client checkout helpers: region, display prices and Razorpay entry points.
 *
 * Every amount and label is derived from src/lib/pricing.js (the single source
 * of truth). The server charges from pricing.js too, so the client never
 * decides an amount. Display anchors (mrp, mrpLabel, off, saveLabel) are
 * always null: no MRP, no strike-throughs, no "% OFF".
 *
 * Needs RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (server) + NEXT_PUBLIC_RAZORPAY_KEY_ID
 * (client); without them checkout degrades to clearly-labelled test mode.
 */
import { TIERS, isTierId, priceOf } from './pricing';

export const PREMIUM_PRODUCT = {
    id: TIERS.universe.notesProduct,
    name: 'Premium Birthday Universe',
};

// Persisted region choice from PriceToggle ("Paying from outside India?").
export const REGION_OVERRIDE_KEY = 'bgen-region-v1';

/**
 * Price object for a tier, in the shape every getter returns:
 * { tierId, amount (major), minor, currency, label, method, mrp, mrpLabel, off, saveLabel }
 * plus `region` and `major` (same as amount) for convenience.
 */
function priceObject(tierId, region) {
    const p = priceOf(tierId, region);
    if (!p) return null;
    return Object.freeze({
        tierId,
        region: p.region,
        amount: p.major,
        major: p.major,
        minor: p.minor,
        currency: p.currency,
        label: p.label,
        method: p.region === 'IN' ? 'upi' : 'card',
        mrp: null,
        mrpLabel: null,
        off: null,
        saveLabel: null,
    });
}

export const PREMIUM_PRICE_INR = priceObject('universe', 'IN');
export const PREMIUM_PRICE_INTL = priceObject('universe', 'INTL');

export const VIP_CARD_PRICE_INR = priceObject('card_vip', 'IN');
export const VIP_CARD_PRICE_INTL = priceObject('card_vip', 'INTL');

// Premiere: the midnight surprise (voice note, midnight reveal, film, secret gift).
export const PREMIERE_CARD_PRICE_INR = priceObject('card_premiere', 'IN');
export const PREMIERE_CARD_PRICE_INTL = priceObject('card_premiere', 'INTL');

// Group card: everyone signs one card, plus everything in Premiere.
export const GROUP_CARD_PRICE_INR = priceObject('group_card', 'IN');
export const GROUP_CARD_PRICE_INTL = priceObject('group_card', 'INTL');

const PRICE_TABLE = {
    universe: { IN: PREMIUM_PRICE_INR, INTL: PREMIUM_PRICE_INTL },
    card_vip: { IN: VIP_CARD_PRICE_INR, INTL: VIP_CARD_PRICE_INTL },
    card_premiere: { IN: PREMIERE_CARD_PRICE_INR, INTL: PREMIERE_CARD_PRICE_INTL },
    group_card: { IN: GROUP_CARD_PRICE_INR, INTL: GROUP_CARD_PRICE_INTL },
};

function readRegionOverride() {
    if (typeof window === 'undefined') return null;
    try {
        const v = window.localStorage.getItem(REGION_OVERRIDE_KEY);
        return v === 'IN' || v === 'INTL' ? v : null;
    } catch {
        return null;
    }
}

/**
 * Persist (or clear, with null) the buyer's region choice. Callers that want
 * live price updates also dispatch window 'bgen:region' { region }.
 */
export function setRegionOverride(region) {
    if (typeof window === 'undefined') return null;
    const value = region === 'IN' || region === 'INTL' ? region : null;
    try {
        if (value) window.localStorage.setItem(REGION_OVERRIDE_KEY, value);
        else window.localStorage.removeItem(REGION_OVERRIDE_KEY);
    } catch { }
    return value;
}

/**
 * Best-effort home-country detection. SSR-safe ('IN' on the server, where
 * HTML is always rendered in INR). Order: the saved PriceToggle override,
 * then the timezone (the strongest free signal; locale/language can lie when
 * the user prefers English). Anything not clearly India is international.
 */
export function detectRegion(timeZone) {
    if (!timeZone && typeof window === 'undefined') return 'IN';
    const override = readRegionOverride();
    if (override) return override;
    try {
        const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        if (/asia\/kolkata|asia\/calcutta/i.test(tz)) return 'IN';
    } catch { }
    return 'INTL';
}

/** Price object for any tier id; unknown ids fall back to the universe. */
export function getTierPrice(tierId, region) {
    const row = PRICE_TABLE[isTierId(tierId) ? tierId : 'universe'];
    return region === 'INTL' ? row.INTL : row.IN;
}

export function getPremiumPrice(region) {
    return getTierPrice('universe', region);
}

export function getVipCardPrice(region) {
    return getTierPrice('card_vip', region);
}

export function getPremierePrice(region) {
    return getTierPrice('card_premiere', region);
}

export function getGroupCardPrice(region) {
    return getTierPrice('group_card', region);
}

/**
 * Buyer receipt details (email / phone) kept only in this browser.
 *
 * Why: Razorpay forces a mandatory contact step before payment methods. If we
 * already have the buyer's details, we can prefill it and skip a screen. The
 * same value is stored on the PremiumOrder row at creation, so support can
 * reach a buyer even when the modal never completes.
 */
const BUYER_CONTACT_KEY = 'bgen-buyer-contact-v1';

function cleanContactPart(value, max) {
    if (typeof value !== 'string') return '';
    return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);
}

export function loadBuyerContact() {
    if (typeof window === 'undefined') return { name: '', email: '', phone: '' };
    try {
        const parsed = JSON.parse(localStorage.getItem(BUYER_CONTACT_KEY) || '{}');
        return {
            name: cleanContactPart(parsed?.name, 80),
            email: cleanContactPart(parsed?.email, 120),
            phone: cleanContactPart(parsed?.phone, 40),
        };
    } catch {
        return { name: '', email: '', phone: '' };
    }
}

export function saveBuyerContact(contact = {}) {
    const clean = {
        name: cleanContactPart(contact.name, 80),
        email: cleanContactPart(contact.email, 120),
        phone: cleanContactPart(contact.phone, 40),
    };
    if (typeof window === 'undefined') return clean;
    try {
        if (!clean.name && !clean.email && !clean.phone) localStorage.removeItem(BUYER_CONTACT_KEY);
        else localStorage.setItem(BUYER_CONTACT_KEY, JSON.stringify(clean));
    } catch { }
    return clean;
}

/** "email · phone" summary for the order row and support views. */
export function formatBuyerContact(contact = {}) {
    return [cleanContactPart(contact.email, 120), cleanContactPart(contact.phone, 40)]
        .filter(Boolean)
        .join(' / ') || null;
}

/**
 * International card checkout via Razorpay (supports 100+ currencies with
 * auto FX settlement to your Indian bank account).
 *
 * Setup: set NEXT_PUBLIC_RAZORPAY_KEY_ID (+ server-side RAZORPAY_KEY_ID /
 * RAZORPAY_KEY_SECRET for /api/premium/verify). Until then this rejects with
 * a human-readable message and the UI falls back to test-mode unlock.
 */
let razorpayLoading = null;

function loadRazorpay() {
    if (typeof window === 'undefined') return Promise.reject(new Error('Checkout needs a browser.'));
    if (window.Razorpay) return Promise.resolve(window.Razorpay);
    if (!razorpayLoading) {
        razorpayLoading = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://checkout.razorpay.com/v1/checkout.js';
            s.async = true;
            s.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay failed to load.')));
            s.onerror = () => reject(new Error('Could not reach Razorpay. Check your connection.'));
            document.body.appendChild(s);
        });
    }
    return razorpayLoading;
}

/**
 * Best-way checkout (2026): server creates the ORDER (price fixed server-side,
 * from pricing.js and the card's current plan: you pay only the difference),
 * Razorpay Checkout collects UPI / cards / netbanking, server verifies the
 * signature. Client never decides the amount.
 *
 * @param {'IN'|'INTL'} region
 * @param {{ tier?: 'card_vip'|'card_premiere'|'group_card'|'universe', pageId?: string|null,
 *           snapshotUrl?: string|null, buyerContact?: string|null, boundTo?: string|null }} opts
 * @returns {Promise<{success, orderId, amount, currency, keyId, pollToken, tier, fromPlan}>}
 * @throws {Error} with `code === 'TEST_MODE'` when server keys are missing,
 *                 or `code === 'ALREADY_INCLUDED'` when the card already has this plan or higher.
 */
export async function createPremiumOrder(region, { tier = 'universe', pageId = null, snapshotUrl = null, buyerContact = null, boundTo = null } = {}) {
    const r = await fetch('/api/premium/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            region: region === 'INTL' ? 'INTL' : 'IN',
            tier,
            pageId,
            snapshotUrl,
            ...(buyerContact ? { buyerContact } : {}),
            ...(boundTo ? { boundTo } : {}),
        }),
    });
    const d = await r.json().catch(() => ({}));
    if (r.status === 503 || d.testMode) {
        const err = new Error(d.error || 'Live payments are not connected yet.');
        err.code = 'TEST_MODE';
        throw err;
    }
    if (r.status === 400 && d.code === 'already_included') {
        const err = new Error(d.error || 'This card already includes that plan.');
        err.code = 'ALREADY_INCLUDED';
        throw err;
    }
    if (!d.success || !d.orderId) throw new Error(d.error || 'Could not start checkout.');
    return d;
}

/**
 * Best-effort failure report. Uses sendBeacon so a failure that happens as the
 * tab is closing (common on mobile) still reaches the server. Never throws and
 * never blocks the checkout UI.
 */
function reportCheckoutFailure(order, { code, reason, method } = {}) {
    try {
        const orderId = order?.orderId;
        const token = order?.pollToken;
        if (!orderId || !token) return;

        const body = JSON.stringify({
            orderId,
            token,
            code: code || 'PAYMENT_FAILED',
            reason: reason || null,
            method: method || null,
        });

        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
            try {
                const blob = new Blob([body], { type: 'application/json' });
                if (navigator.sendBeacon('/api/premium/failure', blob)) return;
            } catch { }
        }
        fetch('/api/premium/failure', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: true,
        }).catch(() => { });
    } catch { }
}

/**
 * How often to re-check whether Razorpay's checkout iframe is still mounted
 * after a decline. `payment.failed` deliberately does not reject the promise
 * (the buyer gets one retry), but if the SDK closes the modal without firing
 * `ondismiss`, nothing else would ever settle it. Watching the iframe lets us
 * settle on close without cutting a live retry short.
 */
const FAILURE_RECHECK_MS = 15_000;

function checkoutFrameMounted() {
    if (typeof document === 'undefined') return false;
    try {
        return !!document.querySelector('iframe[src*="api.razorpay.com/v1/checkout/public"]');
    } catch {
        return false;
    }
}

/**
 * Opens Razorpay Checkout for an order from createPremiumOrder().
 * The modal's name/description come from TIERS[tier].razorpay. `tier` defaults
 * to the order's own tier, then 'universe'. Recipient names are never sent to
 * Razorpay: only the buyer's own contact prefill.
 */
export async function openRazorpayCheckout({ order, keyId, tier, buyerName = '', buyerEmail = '', buyerPhone = '', region = 'IN' }) {
    const tierId = isTierId(tier) ? tier : isTierId(order?.tier) ? order.tier : 'universe';
    const brand = TIERS[tierId].razorpay;
    const Razorpay = await loadRazorpay();
    return new Promise((resolve, reject) => {
        let settled = false;
        let lastFailure = null;
        let failureTimer = null;

        const finish = (fn, value) => {
            if (settled) return;
            settled = true;
            if (failureTimer) {
                clearTimeout(failureTimer);
                failureTimer = null;
            }
            fn(value);
        };

        const settleFailure = () => {
            failureTimer = null;
            if (settled || !lastFailure) return;

            // Still on screen: the buyer may be correcting their card details
            // or retrying, so wait. Only settle once the modal has gone away.
            if (checkoutFrameMounted()) {
                failureTimer = setTimeout(settleFailure, FAILURE_RECHECK_MS);
                return;
            }

            const err = new Error(lastFailure.message);
            err.code = lastFailure.code;
            err.razorpay = lastFailure.raw;
            finish(reject, err);
        };

        const rzp = new Razorpay({
            key: keyId,
            order_id: order.orderId,
            amount: order.amount,
            currency: order.currency,
            name: brand.name,
            description: brand.description,
            prefill: {
                name: buyerName,
                ...(buyerEmail ? { email: buyerEmail } : {}),
                ...(buyerPhone ? { contact: buyerPhone } : {}),
            },
            theme: { color: '#7c3aed', backdrop_color: 'rgba(7,4,18,0.8)' },
            retry: { enabled: true, max_count: 1 },
            timeout: 600,
            // UPI first at home (verifiable via Razorpay, unlike raw intents),
            // cards everywhere; wallets/netbanking as backup in India.
            config: region === 'IN'
                ? { display: { blocks: { upi: { name: 'UPI', instruments: [{ method: 'upi' }] }, card: { name: 'Card', instruments: [{ method: 'card' }] }, other: { name: 'More', instruments: [{ method: 'netbanking' }, { method: 'wallet' }] } }, sequence: ['block.upi', 'block.card', 'block.other'], preferences: { show_default_blocks: false } } }
                : undefined,
            handler: (resp) => finish(resolve, resp), // verify server-side via /api/premium/verify
            modal: {
                ondismiss: () => {
                    // A concrete failure was already recorded for this attempt;
                    // don't let the close event overwrite it with DISMISSED.
                    if (lastFailure) {
                        const err = new Error(lastFailure.message);
                        err.code = lastFailure.code;
                        err.razorpay = lastFailure.raw;
                        finish(reject, err);
                        return;
                    }
                    reportCheckoutFailure(order, {
                        code: 'DISMISSED',
                        reason: 'Checkout window closed before payment completed',
                    });
                    const err = new Error('Payment window closed. No money moved.');
                    err.code = 'DISMISSED';
                    finish(reject, err);
                },
            },
        });

        rzp.on('payment.failed', (e) => {
            const raw = e?.error || {};
            const code = String(raw.code || raw.reason || 'PAYMENT_FAILED').slice(0, 60);
            const reason = String(raw.description || raw.reason || 'Payment failed').replace(/\s+/g, ' ').trim().slice(0, 300);
            const method = typeof raw.method === 'string' ? raw.method : null;

            lastFailure = {
                code,
                reason,
                method,
                raw,
                message: `${reason}${/[.!?]$/.test(reason) ? '' : '.'} No money moved — you can try another card.`,
            };

            reportCheckoutFailure(order, { code, reason, method });

            // Do NOT reject here: Razorpay keeps its modal open and offers one
            // retry. The promise settles on success (handler), on close
            // (ondismiss), or — if the SDK closes without firing ondismiss —
            // when settleFailure sees the iframe disappear.
            if (failureTimer) clearTimeout(failureTimer);
            failureTimer = setTimeout(settleFailure, FAILURE_RECHECK_MS);
        });

        rzp.open();
    });
}

export async function verifyPremiumPayment(payload) {
    let r;
    try {
        r = await fetch('/api/premium/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
    } catch {
        // Network died AFTER a possible Razorpay success: the money may have
        // moved. Never invite a retry here — point at support instead.
        const err = new Error(
            'We lost connection while confirming. If money left your account, do NOT pay again. WhatsApp us your payment ID below and we will unlock you.'
        );
        err.code = 'VERIFY_UNKNOWN';
        throw err;
    }
    const d = await r.json().catch(() => ({}));
    if (!d.success) throw new Error(d.error || 'Verification failed.');
    return d;
}

/**
 * Poll /api/premium/order/status until the order is paid or we give up.
 *
 * Used for UPI recovery — mobile browsers frequently kill background tabs
 * when the user switches to their UPI app to authorise payment. The Razorpay
 * JS callback never fires, but the server-side webhook confirms capture.
 * This poller bridges the gap.
 *
 * @param {string}         orderId     Razorpay order ID (e.g. order_Tj3R9Sb6D4kUHz)
 * @param {Object}         opts
 * @param {string}         opts.token        Per-order pollToken issued by /api/premium/order
 * @param {number}         opts.maxAttempts  Max number of polls (default 20 → ~60 s)
 * @param {number}         opts.intervalMs   Delay between polls in ms (default 3000)
 * @param {AbortSignal}    opts.signal       Optional AbortSignal to cancel early
 * @returns {Promise<{paid: true, unlockKey: string, pageId?: string} | null>}
 */
export async function pollOrderStatus(orderId, { token = '', maxAttempts = 20, intervalMs = 3000, signal } = {}) {
    for (let i = 0; i < maxAttempts; i++) {
        if (signal?.aborted) return null;
        try {
            const qs = `orderId=${encodeURIComponent(orderId)}${token ? `&token=${encodeURIComponent(token)}` : ''}`;
            const r = await fetch(`/api/premium/order/status?${qs}`);
            const d = await r.json();
            if (d.paid && d.unlockKey) return d;
        } catch {}
        if (i < maxAttempts - 1) {
            await new Promise((resolve) => {
                const t = setTimeout(resolve, intervalMs);
                if (signal) {
                    const onAbort = () => { clearTimeout(t); resolve(); };
                    signal.addEventListener('abort', onAbort, { once: true });
                }
            });
        }
    }
    return null;
}
