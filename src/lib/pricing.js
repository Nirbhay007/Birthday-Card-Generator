/**
 * Pricing: the single source of truth for every price, plan and plan copy.
 *
 * Plain data plus pure functions. No 'use client', no React, no window: this
 * module is imported by route handlers (the order route charges from it),
 * server components and client components alike.
 *
 * Amounts are always stored in MINOR units (paise / cents). Display labels are
 * derived with formatMoney(), never typed by hand anywhere else in the app.
 *
 * Ladder (see .revamp/pricing.md):
 *   Free ₹0 · VIP ₹49/$1.99 · Premiere ₹99/$3.99 · Group ₹149/$4.99
 *   Love Letter Universe ₹99/$3.99 (its own /premium product)
 *   Birthday Pass ₹299/$9.99 (its own /pass product: Premiere on up to 5
 *   cards for a year; delivered as a magic key, no account)
 *   Their song ₹199/$5.99 per card (an add-on on any plan, not a plan: it
 *   grants no flags, it unlocks the Song its order names)
 */

import { PLAN_IDS, PLAN_RANK } from './planRank';
import { SONGS_LIVE } from './features';

// Feature flags live in features.js; the song flag is re-exported here for the
// pricing and checkout code that already imports from this module.
export { SONGS_LIVE };

// Flip to false to hide Premiere everywhere (QA guardrail: voice/midnight/film
// must work on iOS Safari and Android Chrome before Premiere is sold).
export const PREMIERE_ENABLED = true;

// Birthday Pass fair use: one pass raises up to this many cards to Premiere,
// for this many days after it was paid. Enforced server-side (lib/pass.js).
export const PASS_CARD_LIMIT = 5;
export const PASS_DAYS = 365;

export const REGIONS = ['IN', 'INTL'];
export { PLAN_IDS, PLAN_RANK };

export const TIERS = {
    card_vip: {
        id: 'card_vip', plan: 'vip', notesProduct: 'birthday-vip-card', requiresPage: false,
        prices: { IN: { minor: 4900, currency: 'INR' }, INTL: { minor: 199, currency: 'USD' } },
        grants: { isVip: true, isVipPro: true, isGroup: false, plan: 'vip' },
        razorpay: { name: 'BirthdayGen VIP', description: 'VIP upgrade for one birthday card · one-time' },
    },
    card_premiere: {
        id: 'card_premiere', plan: 'premiere', notesProduct: 'birthday-premiere-card', requiresPage: true,
        prices: { IN: { minor: 9900, currency: 'INR' }, INTL: { minor: 399, currency: 'USD' } },
        grants: { isVip: true, isVipPro: true, isGroup: false, plan: 'premiere' },
        razorpay: { name: 'BirthdayGen Premiere', description: 'Premiere upgrade for one birthday card · one-time' },
    },
    group_card: {
        id: 'group_card', plan: 'group', notesProduct: 'birthday-group-card', requiresPage: true,
        prices: { IN: { minor: 14900, currency: 'INR' }, INTL: { minor: 499, currency: 'USD' } },
        grants: { isVip: true, isVipPro: true, isGroup: true, plan: 'group' },
        razorpay: { name: 'BirthdayGen Group card', description: 'Group card upgrade · one-time' },
    },
    universe: {
        id: 'universe', plan: null, notesProduct: 'birthday-premium-universe', requiresPage: false,
        prices: { IN: { minor: 9900, currency: 'INR' }, INTL: { minor: 399, currency: 'USD' } },
        grants: null,
        razorpay: { name: 'BirthdayGen Love Letter', description: 'Love Letter Universe · one-time' },
    },
    // Not a card plan: it grants nothing by itself. The buyer gets a magic key
    // (`pass_…`) and redeems it on their own cards (POST /api/pass/redeem).
    pass: {
        id: 'pass', plan: null, notesProduct: 'birthday-pass', requiresPage: false,
        prices: { IN: { minor: 29900, currency: 'INR' }, INTL: { minor: 999, currency: 'USD' } },
        grants: null,
        razorpay: { name: 'BirthdayGen Birthday Pass', description: 'Premiere on every card for a year · one-time' },
    },
    // An add-on for one card on any plan. It grants nothing by itself: the order
    // names a Song (PremiumOrder.songId) and paying starts its first take.
    song: {
        id: 'song', plan: null, notesProduct: 'birthday-song', requiresPage: true,
        prices: { IN: { minor: 19900, currency: 'INR' }, INTL: { minor: 599, currency: 'USD' } },
        grants: null,
        razorpay: { name: 'BirthdayGen Song', description: 'A birthday song with their name · 2 takes' },
    },
};

// "Their song": about 90 seconds, sung with their name, two takes. Limits are
// enforced server-side (src/lib/songs). Retention is in days.
export const SONG = {
    lengthSec: 90,
    takes: 2,
    freeDrafts: 3,
    paidDrafts: 3,
    maxSlots: 5,
    retentionDays: 730,
    draftDays: 30,
    refundLine: 'If it does not record, or neither take works for you, message us within 7 days for a full refund. A refunded song comes off the card.',
};

export const CARD_TIER_IDS = ['card_vip', 'card_premiere', 'group_card'];
// Every tier the order route sells. CARD_TIER_IDS stays the three card plans
// (the ones with a plan and grants); 'universe', 'pass' and 'song' are standalone.
export const TIER_IDS = [...CARD_TIER_IDS, 'universe', 'pass', 'song'];
export const PLAN_TO_TIER = { vip: 'card_vip', premiere: 'card_premiere', group: 'group_card' };
export const TIER_TO_PLAN = { card_vip: 'vip', card_premiere: 'premiere', group_card: 'group', universe: null, pass: null, song: null };

const hasOwn = (obj, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
const normRegion = (region) => (region === 'INTL' ? 'INTL' : 'IN');
const normPlan = (plan) => (hasOwn(PLAN_RANK, plan) ? plan : 'free');

/** 'YYYY-MM-DD' (or an ISO string) → local-midnight Date, or null. */
export function parseBirthdayDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
}

/** The birthday's 12:00 AM is still ahead of `now` (false for today and the past). */
export function isFutureBirthday(value, now = new Date()) {
    const d = parseBirthdayDate(value);
    return !!d && d.getTime() > now.getTime();
}

/**
 * May a midnight opening be promised for this card? Yes when the date is not
 * known yet (Premiere setup asks for it) or the birthday midnight is still
 * ahead. No for a birthday that is today or already past: that midnight is
 * gone, so every surface swaps its 12:00 AM promise for non-midnight copy.
 */
export function midnightAvailable(birthdayDate, now = new Date()) {
    if (!parseBirthdayDate(birthdayDate)) return true;
    return isFutureBirthday(birthdayDate, now);
}

/** True for 'card_vip' | 'card_premiere' | 'group_card' | 'universe' | 'pass' | 'song'. */
export function isTierId(id) {
    return hasOwn(TIERS, id);
}

/** Razorpay notes.product → tier id, or null when unknown. */
export function tierFromNotesProduct(product) {
    if (typeof product !== 'string' || !product) return null;
    for (const id of TIER_IDS) {
        if (TIERS[id].notesProduct === product) return id;
    }
    return null;
}

/**
 * Minor units → display label.
 * INR: '₹49', '₹50' (decimals only when there is a fractional part: '₹49.50').
 * USD: '$1.99', '$2', '$3.99' (trailing .00 dropped).
 */
export function formatMoney(minor, currency) {
    const n = Math.round(Number(minor) || 0);
    const sign = n < 0 ? '-' : '';
    const abs = Math.abs(n);
    const whole = Math.floor(abs / 100);
    const frac = abs % 100;
    const body = frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, '0')}`;
    const symbol = currency === 'USD' ? '$' : '₹';
    return `${sign}${symbol}${body}`;
}

/** { tierId, region, minor, major, currency, label } or null for an unknown tier. */
export function priceOf(tierId, region = 'IN') {
    if (!isTierId(tierId)) return null;
    const r = normRegion(region);
    const { minor, currency } = TIERS[tierId].prices[r];
    return { tierId, region: r, minor, major: minor / 100, currency, label: formatMoney(minor, currency) };
}

/**
 * What a card on `currentPlan` pays to move to `tierId` ("you only pay the
 * difference"). Same region on both sides.
 *
 * → { tierId, region, currency, minor, label, fullMinor, fullLabel, isUpgrade, included }
 *   minor     = price(tier) − price(PLAN_TO_TIER[currentPlan]) when currentPlan rank > 0
 *   included  = the card already has this plan or higher (minor is then 0)
 *   isUpgrade = a paid card paying only the difference
 * The universe is a separate product: its quote is always the full price.
 */
export function upgradeQuote(tierId, currentPlan = 'free', region = 'IN') {
    const full = priceOf(tierId, region);
    if (!full) return null;
    const plan = normPlan(currentPlan);
    const targetPlan = TIERS[tierId].plan;

    let minor = full.minor;
    let included = false;
    if (targetPlan) {
        const fromTier = PLAN_RANK[plan] > 0 ? PLAN_TO_TIER[plan] : null;
        if (fromTier) minor = full.minor - priceOf(fromTier, full.region).minor;
        included = PLAN_RANK[plan] >= PLAN_RANK[targetPlan] || minor <= 0;
    }
    if (included) minor = 0;

    return {
        tierId,
        region: full.region,
        currency: full.currency,
        minor,
        label: formatMoney(minor, full.currency),
        fullMinor: full.minor,
        fullLabel: full.label,
        isUpgrade: !!targetPlan && !included && PLAN_RANK[plan] > 0,
        included,
    };
}

/** Order-route helper: the exact amount to charge. → { amount: minor, currency, included } */
export function serverAmount(tierId, region, currentPlan = 'free') {
    const q = upgradeQuote(tierId, currentPlan, region);
    if (!q) return null;
    return { amount: q.minor, currency: q.currency, included: q.included };
}

/** Card flags a paid tier grants, or null (universe / pass / song / unknown). */
export function grantsFor(tierId) {
    return isTierId(tierId) ? TIERS[tierId].grants : null;
}

/** The plan id with the larger PLAN_RANK (unknown plans count as 'free'). */
export function higherPlan(a, b) {
    const pa = normPlan(a);
    const pb = normPlan(b);
    return PLAN_RANK[pb] > PLAN_RANK[pa] ? pb : pa;
}

export const COUNTS = {
    looks: 16, vipLooks: 14, freeLooks: 2,
    songs: 12, extraSongs: 11,
    freePhotos: 3, maxPhotos: 12,
    voiceSeconds: 60, secretGiftChars: 140,
};

/**
 * "≈ ₹25 each for 6 friends": honest split maths for the group card.
 * Friends settle up among themselves; we never collect from contributors.
 */
export function groupSplit(friends = 6, region = 'IN') {
    const n = Math.max(2, Math.min(50, Math.round(Number(friends) || 6)));
    const p = priceOf('group_card', region);
    const eachMinor = p.currency === 'INR'
        ? Math.round(p.minor / n / 100) * 100 // whole rupees
        : Math.round(p.minor / n); // cents
    const each = formatMoney(eachMinor, p.currency);
    return { friends: n, eachMinor, each, label: `≈ ${each} each for ${n} friends` };
}

// Premiere's midnight promise. The opening time is the creator's local
// midnight, so the copy says "your time" (never implies the recipient's zone).
export const PREMIERE_MIDNIGHT_LINE = 'Opens at exactly 12:00 AM, your time, on their birthday';
const PREMIERE_OTHER_LINES = [
    'Flies in as a paper plane from your city, or their photo turns to stardust',
    'Your voice when they open it, and a film from your photos',
    'A secret gift they scratch to reveal, and the sky the night they were born',
    'See when they open it, and their reaction if they record one',
];
// What "Everything in …" refers to: Group sits on Premiere unless it is off.
const GROUP_BASE = PREMIERE_ENABLED ? 'Premiere' : 'VIP';

/**
 * Plan copy used everywhere (PlanCard, sheets, hubs, emails).
 * { id, name, tagline, flames, includesPrevious, outcomes: [5], ctaLabel, icon }
 * `icon` (additive): 'flame' plans draw `flames` CSS flames; group draws the
 * lucide Users icon; the universe draws a heart.
 */
export const PLANS = {
    free: {
        id: 'free',
        name: 'Free',
        tagline: 'A lovely card, free forever',
        flames: 1,
        includesPrevious: null,
        icon: 'flame',
        outcomes: [
            'Gift reveal and real candles',
            '2 looks and the classic song',
            '3 photos',
            'WhatsApp-ready link',
            'No signup',
        ],
        ctaLabel: 'Create a free card',
    },
    vip: {
        id: 'vip',
        name: 'VIP',
        tagline: 'Make this card gorgeous',
        flames: 3,
        includesPrevious: null,
        icon: 'flame',
        // Five lines (PlanCard shows five). "Background songs" are the card's
        // music tracks; "song" on its own always means the Their song add-on.
        // The sounds and the handwritten letter are VIP perks (entitlements
        // soundscape / handwriting).
        outcomes: [
            'Opens as a pop-up card or a holo foil they tilt',
            `All ${COUNTS.looks} looks and ${COUNTS.songs} background songs, with party sounds`,
            `${COUNTS.maxPhotos} photos as a dated memory lane, kept forever`,
            'Your message handwritten in ink on parchment',
            'A keepsake image they can save, with no BirthdayGen promos',
        ],
        ctaLabel: 'Upgrade to VIP',
    },
    premiere: {
        id: 'premiere',
        name: 'Premiere',
        tagline: 'The midnight surprise',
        flames: 5,
        includesPrevious: 'VIP',
        icon: 'flame',
        outcomes: [PREMIERE_MIDNIGHT_LINE, ...PREMIERE_OTHER_LINES],
        ctaLabel: 'Upgrade to Premiere',
    },
    group: {
        id: 'group',
        name: 'Group card',
        tagline: 'Everyone signs one card',
        flames: 0,
        includesPrevious: GROUP_BASE,
        icon: 'users',
        outcomes: [
            'One link the whole gang can sign',
            'Their wishes on a wall inside the card',
            `Everything in ${GROUP_BASE}`,
            'A live party room: friends open it together',
            groupSplit(6, 'IN').label,
        ],
        ctaLabel: 'Make it a group card',
    },
    universe: {
        id: 'universe',
        name: 'Love Letter Universe',
        tagline: 'A private love letter at its own link',
        flames: 0,
        includesPrevious: null,
        icon: 'heart',
        outcomes: [
            'A cinematic page with a long letter',
            'Up to 6 reasons and 3 promises',
            'A photo album, a film and a keepsake',
            'For birthdays, anniversaries, valentines and friendship',
            'One-time, and the magic link is theirs to keep',
        ],
        ctaLabel: 'Write a love letter',
    },
    // The Birthday Pass is not a card plan (no PLAN_RANK entry, never a card's
    // `plan`); it lives here so PlanCard and the pricing ladder can draw it.
    pass: {
        id: 'pass',
        name: 'Birthday Pass',
        tagline: 'Premiere on every card, for a year',
        flames: 0,
        includesPrevious: null,
        icon: 'ticket',
        outcomes: [
            `Premiere on every card you make for a year, up to ${PASS_CARD_LIMIT} cards`,
            'Your voice, a film, a secret gift and a midnight opening on each one',
            'Upgrade any of them to Group by paying just the difference',
            'A calendar file of their birthdays for your phone, with a reminder 3 days before',
            'One payment, one private link. No account, no subscription',
        ],
        ctaLabel: 'Get the Birthday Pass',
    },
};

// One-line "what you get" for compact rows and the post-create teaser.
const PLAN_HIGHLIGHTS = {
    vip: `All ${COUNTS.looks} looks, ${COUNTS.songs} background songs and every photo, kept forever.`,
    premiere: 'Opens at 12:00 AM, plays your voice, and comes with a birthday film.',
    // Not a repeat of the tagline ('Everyone signs one card').
    group: `A contributor link and a wishes wall, plus everything in ${GROUP_BASE}.`,
};
const PLAN_TEASERS = {
    vip: `All ${COUNTS.looks} looks and every photo`,
    premiere: 'Opens at 12:00 AM with your voice and a film',
    group: 'One link the whole gang signs',
};
const PREMIERE_NO_MIDNIGHT = {
    tagline: 'Your voice, a film and a secret gift',
    outcomes: PREMIERE_OTHER_LINES,
    highlight: 'Plays your voice when they open it, with a birthday film and a secret gift.',
    teaser: 'Your voice, a film and a secret gift',
};

/**
 * Plan copy for ONE card. `midnight` (from midnightAvailable(card.birthdayDate))
 * is false when the birthday is today or past: Premiere then drops its
 * 12:00 AM promise everywhere and sells only what is still true.
 * → { tagline, outcomes, highlight, teaser }
 */
export function planCopy(plan, { midnight = true } = {}) {
    const p = PLANS[plan] || PLANS.free;
    if (plan === 'premiere' && !midnight) return { ...PREMIERE_NO_MIDNIGHT };
    return {
        tagline: p.tagline,
        outcomes: p.outcomes,
        highlight: PLAN_HIGHLIGHTS[plan] || '',
        teaser: PLAN_TEASERS[plan] || '',
    };
}

/**
 * Feature matrix rows (pricing.md §3). Cell values: true (included),
 * false (not included) or a short string.
 */
export const FEATURE_MATRIX = [
    { id: 'reveal', label: 'Gift reveal, candles, confetti, hearts', free: true, vip: true, premiere: true, group: true, isNew: false },
    { id: 'openings', label: 'How it opens', free: 'Gift box', vip: '+ Pop-up card, Holo foil', premiere: 'All 5', group: 'All 5', isNew: true },
    { id: 'looks', label: 'Looks', free: String(COUNTS.freeLooks), vip: String(COUNTS.looks), premiere: String(COUNTS.looks), group: String(COUNTS.looks), isNew: false },
    { id: 'songs', label: 'Background songs', free: 'Classic', vip: String(COUNTS.songs), premiere: String(COUNTS.songs), group: String(COUNTS.songs), isNew: false },
    { id: 'photos', label: 'Photos shown', free: String(COUNTS.freePhotos), vip: String(COUNTS.maxPhotos), premiere: String(COUNTS.maxPhotos), group: String(COUNTS.maxPhotos), isNew: false },
    { id: 'photosKept', label: 'Photos kept', free: '7 days after birthday', vip: 'Forever', premiere: 'Forever', group: 'Forever', isNew: false },
    { id: 'memoryLane', label: 'Photos as a dated memory lane', free: false, vip: true, premiere: true, group: true, isNew: true },
    { id: 'keepsake', label: 'Keepsake image', free: false, vip: true, premiere: true, group: true, isNew: false },
    { id: 'customize', label: 'Change look and background song anytime', free: false, vip: true, premiere: true, group: true, isNew: false },
    { id: 'soundscape', label: 'Party sounds when the candles go out', free: false, vip: true, premiere: true, group: true, isNew: true },
    { id: 'handwriting', label: 'Message handwritten in ink', free: false, vip: true, premiere: true, group: true, isNew: true },
    { id: 'noPromo', label: 'No BirthdayGen promos on their card', free: false, vip: true, premiere: true, group: true, isNew: true },
    { id: 'midnight', label: 'Opens at 12:00 AM with countdown', free: false, vip: false, premiere: true, group: true, isNew: true },
    { id: 'voice', label: 'Your voice note', free: false, vip: false, premiere: true, group: true, isNew: true },
    { id: 'film', label: 'Birthday film', free: false, vip: false, premiere: true, group: true, isNew: true },
    { id: 'secretGift', label: 'Secret gift scratch card', free: false, vip: false, premiere: true, group: true, isNew: true },
    { id: 'nightSky', label: 'The sky the night they were born', free: false, vip: false, premiere: true, group: true, isNew: true },
    { id: 'reaction', label: 'Their reaction video, if they record one', free: false, vip: false, premiere: true, group: true, isNew: true },
    { id: 'receipt', label: 'Open receipt', free: false, vip: false, premiere: true, group: true, isNew: true },
    { id: 'delivery', label: 'Scheduled delivery', free: false, vip: false, premiere: true, group: true, isNew: false },
    { id: 'groupWall', label: 'Contributor link and wishes wall', free: false, vip: false, premiere: false, group: true, isNew: false },
    { id: 'party', label: 'Live party room', free: false, vip: false, premiere: false, group: true, isNew: true },
    { id: 'hideWishes', label: 'Hide wishes', free: false, vip: false, premiere: false, group: true, isNew: true },
];

/**
 * The "Their song" note shown beside the plan matrix (never a row in it: it is
 * not part of any plan). The AI is named, as it is everywhere the song is sold.
 * → { title: 'Add-on: Their song', line }
 */
export function songAddonNote(region = 'IN') {
    const price = priceOf('song', region).label;
    return {
        title: 'Add-on: Their song',
        line: `An AI-written, AI-sung birthday song with their name, ${price} per card on any plan.`,
    };
}

// The 7-day refund ships behind this flag. The owner must confirm it before
// deploy (ownerConfirmed), or set enabled:false to hide every refund line.
export const REFUND_POLICY = {
    enabled: true,
    ownerConfirmed: false,
    days: 7,
    line: 'Not right? Full refund within 7 days. Just message us.',
};

/**
 * The 7-day refund promise is live only once the owner has confirmed it
 * (pricing.md: "The owner must confirm it before deploy"). Every surface that
 * promises it (home FAQ + JSON-LD, /terms, /refund-policy, /anniversary FAQ,
 * TrustRow) reads this flag, never REFUND_POLICY.enabled alone.
 */
export const REFUND_LIVE = REFUND_POLICY.enabled === true && REFUND_POLICY.ownerConfirmed === true;

export const TRUST = {
    methods: 'UPI · GPay · PhonePe · Paytm',
    more: 'Cards · Netbanking',
    secured: 'Secured by Razorpay',
    oneTime: 'One-time · No subscription · No account',
    previewFree: 'Preview everything free. Pay only to unlock.',
    sameLink: 'Upgrades apply to this same link, even after you send it.',
};

/** "Preview free. Unlock for ₹99 ($3.99 outside India), one-time." (server HTML is INR-first). */
export function universePriceLine() {
    const inr = priceOf('universe', 'IN').label;
    const usd = priceOf('universe', 'INTL').label;
    return `Preview free. Unlock for ${inr} (${usd} outside India), one-time.`;
}

export const PREMIERE_RELATIONSHIPS = ['Mom', 'Dad', 'Partner', 'Husband', 'Wife', 'Boyfriend', 'Girlfriend', 'Best Friend', 'Grandma', 'Grandpa'];
export const GROUP_RELATIONSHIPS = ['Colleague', 'Boss', 'Teacher'];

const lc = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const inList = (list, value) => {
    const v = lc(value);
    return !!v && list.some((item) => item.toLowerCase() === v);
};

/** Next plan strictly above `plan`, skipping Premiere when it is disabled. */
function nextPlanAbove(plan) {
    const rank = PLAN_RANK[normPlan(plan)];
    for (const id of PLAN_IDS) {
        if (PLAN_RANK[id] <= rank) continue;
        if (id === 'premiere' && !PREMIERE_ENABLED) continue;
        return id;
    }
    return null;
}

/**
 * recommendPlan() plus why it was picked, for the badge copy.
 * `birthdayDate` ('YYYY-MM-DD'): when that midnight is today or past, Premiere
 * is no longer recommended on relationship or reveal alone (VIP is).
 * → { plan: 'vip'|'premiere'|'group'|null,
 *     reason: 'top'|'intent'|'saved'|'relationship'|'locked'|'default',
 *     badge: 'Recommended for Mom' | 'Recommended' | null,
 *     midnight: boolean }  // may a 12:00 AM opening be promised for this card?
 */
export function explainRecommendation({
    relationship, intent, saved, lockedPhotosCount, pickedVipTheme, pickedVipTrack, currentPlan = 'free',
    birthdayDate = null, now = new Date(),
} = {}) {
    const current = normPlan(currentPlan);
    // A birthday that is today or past has no midnight left to open at: the
    // relationship and reveal signals then stop pointing at Premiere (its
    // voice, film and gift still can, when the creator asked for them).
    const midnight = midnightAvailable(birthdayDate, now);
    // 1. Group is the top of the ladder: nothing left to recommend.
    if (current === 'group') return { plan: null, reason: 'top', badge: null, midnight };

    let plan;
    let reason;
    const s = saved || {};
    if (hasOwn(PLAN_TO_TIER, intent) && PLAN_RANK[intent] > PLAN_RANK[current]) {
        // 2. A plan intent from this session (bgen-intent-plan) above the current plan.
        plan = intent; reason = 'intent';
    } else if (s.voice || s.secretGift || (s.reveal && midnight) || s.editionPlan === 'premiere') {
        // 3. Premiere inputs (or a Premiere opening) already saved on the card.
        plan = 'premiere'; reason = 'saved';
    } else if (inList(GROUP_RELATIONSHIPS, relationship)) {
        // 4. Colleague / Boss / Teacher.
        plan = 'group'; reason = 'relationship';
    } else if (midnight && inList(PREMIERE_RELATIONSHIPS, relationship)) {
        // 5. Close family, partners and best friends (their midnight is ahead).
        plan = 'premiere'; reason = 'relationship';
    } else if ((Number(lockedPhotosCount) || 0) > 0 || pickedVipTheme || pickedVipTrack || s.editionPlan === 'vip') {
        // 6. Locked photos, or a VIP look/track/opening picked.
        plan = 'vip'; reason = 'locked';
    } else {
        // 7. Default.
        plan = 'vip'; reason = 'default';
    }

    if (plan === 'premiere' && !PREMIERE_ENABLED) plan = 'vip';
    // Never recommend a plan at or below the current one: bump to the next.
    if (PLAN_RANK[plan] <= PLAN_RANK[current]) plan = nextPlanAbove(current);
    if (!plan) return { plan: null, reason: 'top', badge: null, midnight };

    const rel = typeof relationship === 'string' ? relationship.trim() : '';
    const badge = reason === 'relationship' && rel ? `Recommended for ${rel}` : 'Recommended';
    return { plan, reason, badge, midnight };
}

/** → 'vip' | 'premiere' | 'group' | null. Rules: pricing.md §4. */
export function recommendPlan(input = {}) {
    return explainRecommendation(input).plan;
}
