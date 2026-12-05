/**
 * Partners: cake and flower affiliate links, behind a flag.
 *
 * Nothing here is live until the owner signs up with an affiliate network
 * (EarnKaro, Cuelinks, INRDeals, vCommission) and sets, in the build env:
 *
 *   NEXT_PUBLIC_PARTNERS_ENABLED=1
 *   NEXT_PUBLIC_PARTNER_CAKE_URL      the network's deep link for a cake brand
 *   NEXT_PUBLIC_PARTNER_FLOWERS_URL   the network's deep link for a flowers brand
 *   NEXT_PUBLIC_PARTNER_CAKE_BRAND    optional: fnp | igp | winni (names the brand on the button)
 *   NEXT_PUBLIC_PARTNER_FLOWERS_BRAND optional: fnp | igp | winni
 *   NEXT_PUBLIC_PARTNER_SUBID_PARAM   optional: the network's sub-id query key (default "subid")
 *
 * No affiliate id is hard-coded anywhere. A kind with no URL is simply not
 * offered; with no URL at all the card never shows. NEXT_PUBLIC_* values are
 * inlined at build time, so they must be present when the app is built.
 *
 * Pure: no React, no window. The sub-id is a short hash of the card id, not
 * the card id itself: the id is the card's link, and a third party that
 * could rebuild /b/<id> from a click would see a surprise it was never meant
 * to. To reconcile a commission with a card, run subIdFor(id) over your cards.
 */

export const PARTNERS_ENABLED = process.env.NEXT_PUBLIC_PARTNERS_ENABLED === '1';

/** The partner settings. Literal reads: Next inlines these into client bundles. */
export function partnerEnv() {
    return {
        NEXT_PUBLIC_PARTNERS_ENABLED: process.env.NEXT_PUBLIC_PARTNERS_ENABLED,
        NEXT_PUBLIC_PARTNER_CAKE_URL: process.env.NEXT_PUBLIC_PARTNER_CAKE_URL,
        NEXT_PUBLIC_PARTNER_FLOWERS_URL: process.env.NEXT_PUBLIC_PARTNER_FLOWERS_URL,
        NEXT_PUBLIC_PARTNER_CAKE_BRAND: process.env.NEXT_PUBLIC_PARTNER_CAKE_BRAND,
        NEXT_PUBLIC_PARTNER_FLOWERS_BRAND: process.env.NEXT_PUBLIC_PARTNER_FLOWERS_BRAND,
        NEXT_PUBLIC_PARTNER_SUBID_PARAM: process.env.NEXT_PUBLIC_PARTNER_SUBID_PARAM,
    };
}

/** Days before (and on) the birthday during which the offer shows. */
export const PARTNER_WINDOW_DAYS = 3;

export const PARTNER_BRANDS = {
    fnp: { id: 'fnp', name: 'FNP', kinds: ['cake', 'flowers'] },
    igp: { id: 'igp', name: 'IGP', kinds: ['cake', 'flowers'] },
    winni: { id: 'winni', name: 'Winni', kinds: ['cake', 'flowers'] },
};

const KIND_COPY = {
    cake: { label: 'Send a cake', blurb: 'cake' },
    flowers: { label: 'Send flowers', blurb: 'flowers' },
};

function cleanBrand(value, kind) {
    const id = String(value || '').trim().toLowerCase();
    const brand = PARTNER_BRANDS[id];
    return brand && brand.kinds.includes(kind) ? brand : null;
}

function cleanUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    try {
        const url = new URL(raw);
        return url.protocol === 'https:' ? url.toString() : '';
    } catch {
        return '';
    }
}

/**
 * The offers that are configured: [{ kind, label, brand, baseUrl }]. Empty
 * unless the flag is on and at least one URL is a valid https link.
 * (`env` is injectable for tests; the default reads the build-time values.)
 */
export function configuredPartners(env = partnerEnv()) {
    if (env.NEXT_PUBLIC_PARTNERS_ENABLED !== '1') return [];
    const out = [];
    const cake = cleanUrl(env.NEXT_PUBLIC_PARTNER_CAKE_URL);
    if (cake) out.push({ kind: 'cake', label: KIND_COPY.cake.label, brand: cleanBrand(env.NEXT_PUBLIC_PARTNER_CAKE_BRAND, 'cake'), baseUrl: cake });
    const flowers = cleanUrl(env.NEXT_PUBLIC_PARTNER_FLOWERS_URL);
    if (flowers) out.push({ kind: 'flowers', label: KIND_COPY.flowers.label, brand: cleanBrand(env.NEXT_PUBLIC_PARTNER_FLOWERS_BRAND, 'flowers'), baseUrl: flowers });
    return out;
}

/** 8 hex chars from a 32-bit FNV-1a of the card id (stable, not reversible to the link). */
export function subIdFor(cardId) {
    let h = 0x811c9dc5;
    const text = String(cardId || '');
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193) >>> 0;
    }
    return `bg${h.toString(16).padStart(8, '0')}`;
}

/**
 * The partner link for one card: the configured deep link plus utm tags and
 * a sub-id so a commission can be matched back. Existing query keys on the
 * affiliate link (the network's own id) are never overwritten.
 */
export function partnerUrl(baseUrl, { cardId = '', kind = '', placement = 'owner_dock', env = partnerEnv() } = {}) {
    const clean = cleanUrl(baseUrl);
    if (!clean) return '';
    const url = new URL(clean);
    const set = (key, value) => {
        if (value && !url.searchParams.has(key)) url.searchParams.set(key, value);
    };
    set('utm_source', 'birthdaygen');
    set('utm_medium', 'partner');
    set('utm_campaign', `card_${kind || 'gift'}`);
    set('utm_content', placement);
    const param = /^[a-z][a-z0-9_]{0,23}$/i.test(String(env.NEXT_PUBLIC_PARTNER_SUBID_PARAM || '').trim())
        ? String(env.NEXT_PUBLIC_PARTNER_SUBID_PARAM).trim()
        : 'subid';
    if (cardId) set(param, subIdFor(cardId));
    return url.toString();
}

/**
 * Whole days from `today` to a birthday ('YYYY-MM-DD'), both calendar days:
 * 0 is today, 1 tomorrow, negative is past. null for an invalid date.
 */
export function daysUntilBirthday(birthday, today) {
    const parse = (value) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
        return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
    };
    const b = parse(birthday);
    const t = parse(today);
    if (b === null || t === null) return null;
    return Math.round((b - t) / 86400000);
}

/** Is the birthday today, or at most PARTNER_WINDOW_DAYS ahead? */
export function inPartnerWindow(birthday, today) {
    const days = daysUntilBirthday(birthday, today);
    return days !== null && days >= 0 && days <= PARTNER_WINDOW_DAYS;
}
