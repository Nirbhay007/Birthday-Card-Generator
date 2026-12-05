/**
 * Region and display prices, without the checkout code.
 *
 * usePrice() (on every marketing page) only needs these, so they live apart
 * from payments.js (Razorpay loading, order and verify calls), which
 * re-exports everything here for existing callers.
 */
import { isTierId, priceOf } from './pricing';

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
    // Birthday Pass: <Price tier="pass" /> and usePrice().price('pass') read this row.
    pass: { IN: priceObject('pass', 'IN'), INTL: priceObject('pass', 'INTL') },
    // Their song (per card, any plan): <Price tier="song" /> reads this row.
    song: { IN: priceObject('song', 'IN'), INTL: priceObject('song', 'INTL') },
};

export function readRegionOverride() {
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
