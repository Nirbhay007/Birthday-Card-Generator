/**
 * Shared helpers for social preview (Open Graph) images.
 *
 * Why this module exists
 * ----------------------
 * /api/og used to rasterise a brand new PNG on every cold isolate. Measured
 * against production, a cold render costs ~1.23s of CPU (booting the resvg
 * WASM module and font data dominates; the layout itself is trivial), which
 * made the route ~77% of the project's Fluid Active CPU usage. The same card
 * gets unfurled from several regions, and the CDN caches per-POP, so each
 * region paid that boot cost again for an identical image.
 *
 * The fix is to render each image once, store it in R2, and have /api/og
 * redirect to the stored object. Cloudflare then serves one globally cached
 * file instead of booting an image renderer per region.
 *
 * The storage key is derived purely from the render inputs, so the public
 * /api/og URL contract is unchanged — previously cached images stay valid and
 * no database column is needed to remember whether an image exists.
 */

export const THEME_BG = {
    // [background, background-2, text, accent]. Index 0-2 mirror
    // --bg-primary / --bg-secondary / --text-primary in src/app/themes.css;
    // the accent mirrors --accent-ink (contrast-safe on the background).
    // Every theme id in src/lib/entitlements.js VALID_THEMES needs an entry.
    elegant: ['#fdfbf7', '#f3efe6', '#2c2c2c', '#8a6a12'],
    fun: ['#fff0f5', '#ffd6e8', '#831843', '#c2185b'],
    retro: ['#2b2b2b', '#0f0f0f', '#f0f0f0', '#39ff14'],
    minimal: ['#ffffff', '#f3f4f6', '#111827', '#111827'],
    royal: ['#1a0f2e', '#4c1d95', '#fdf6e3', '#f5c518'],
    midnight: ['#0b1026', '#312e81', '#eef2ff', '#a5b4fc'],
    princess: ['#fff5f7', '#fecdd3', '#831843', '#be185d'],
    unicorn: ['#f5f3ff', '#ddd6fe', '#4c1d95', '#be185d'],
    // VIP-only themes. These were missing, so a card using one silently fell
    // back to the `fun` palette and rendered a pink preview for a dark theme.
    neon: ['#070814', '#0e1126', '#ffffff', '#00f2fe'],
    sunset: ['#1f0b24', '#32113a', '#fff5eb', '#ff9052'],
    holo: ['#0b1026', '#131a3d', '#e0f2fe', '#7dd3fc'],
    aurora: ['#f2f8ff', '#dbeafe', '#0c4a3e', '#047857'],
    // Growth looks (festival + kids), same mirroring rule as above.
    newyear: ['#0a0a14', '#1c1a2e', '#fff8e7', '#f0d68c'],
    christmas: ['#0f2a1d', '#1b4a32', '#fff7ec', '#ffd98e'],
    diwali: ['#2a0a12', '#5b1020', '#fff4de', '#ffcb5c'],
    dino: ['#ecfccb', '#d9f99d', '#1a2e05', '#b8380b'],
    space: ['#050a1f', '#1e1b4b', '#f4f6ff', '#ffae6b'],
    superhero: ['#1e3a8a', '#2f55c8', '#ffffff', '#fde047'],
};

// Paid plans that may ask for the gold-framed preview (optional `plan` param).
export const OG_PAID_PLANS = ['vip', 'premiere', 'group'];
export const OG_PLAN_LABEL = { vip: 'VIP', premiere: 'Premiere', group: 'Group' };

// Occasion cards (Christmas, Diwali, ...) put the occasion's own line where a
// birthday card says "Happy Birthday". Latin text only: Satori cannot shape
// Devanagari, so a Hindi card's preview uses this English line too. Keyed by
// the ids in src/lib/occasions.js (not imported: this file ships in the OG
// route); birthday is never in the map, so its URLs and keys stay as they were.
export const OG_OCCASION_HEADING = {
    anniversary: 'Happy Anniversary',
    christmas: 'Merry Christmas',
    'new-year': 'Happy New Year',
    'valentines-day': "Happy Valentine's Day",
    eid: 'Eid Mubarak',
    holi: 'Happy Holi',
    'mothers-day': "Happy Mother's Day",
    'fathers-day': "Happy Father's Day",
    'friendship-day': 'Happy Friendship Day',
    'raksha-bandhan': 'Happy Raksha Bandhan',
    'teachers-day': "Happy Teachers' Day",
    diwali: 'Happy Diwali',
    wedding: 'Happy Wedding Day',
    graduation: 'Congratulations, Graduate',
    farewell: 'Farewell and Best Wishes',
    'get-well': 'Get Well Soon',
    'thank-you': 'Thank You',
    congratulations: 'Congratulations',
    retirement: 'Happy Retirement',
};

/** → the occasion id when it has its own preview line, else '' (birthday, null, unknown). */
export function ogOccasion(value) {
    return typeof value === 'string' && Object.prototype.hasOwnProperty.call(OG_OCCASION_HEADING, value) ? value : '';
}

// Matches the truncation the route has always applied, so keys and rendered
// text agree for absurdly long names.
const MAX_FIELD_LENGTH = 24;

// Satori's font shaper throws on Arabic GSUB ligatures ("lookupType: 5 -
// substFormat: 3 is not yet supported") and next/og's loadGoogleFont throws on
// glyphs with no Google Fonts coverage (such as Braille patterns or Hebrew
// diacritics), which surfaced as 500s on /api/og. Strip unsupported scripts,
// Braille symbols, control characters, and lone surrogates before rendering;
// if nothing readable remains, fall back to a Latin label.
// The page itself still shows the real name — only the PNG is affected.
const UNSUPPORTED_OG_CHARS = /[\u0000-\u001F\u007F-\u009F\u0590-\u05FF\u0600-\u06FF\u0700-\u07BF\u07C0-\u07FF\u08A0-\u08FF\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800-\u28FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;

function stripUnsupportedScript(value, fallback = '') {
    let raw = String(value || '');
    if (typeof raw.toWellFormed === 'function') {
        raw = raw.toWellFormed().replace(/\uFFFD/g, '');
    } else {
        raw = raw.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
    }
    const cleaned = raw
        .replace(UNSUPPORTED_OG_CHARS, '')
        .replace(/\s+/g, ' ')
        .trim();
    return cleaned || fallback;
}

/**
 * Build the /api/og path for a card.
 *
 * IMPORTANT: this must stay byte-identical to the URLs previously emitted by
 * generateMetadata. encodeURIComponent (not URLSearchParams) is used on
 * purpose — URLSearchParams encodes spaces as "+", which would produce a new
 * cache key and force every existing card to re-render.
 */
export function buildOgPath({ recipientName, age, theme, senderName, plan, occasion }) {
    const senderParam = senderName ? `&sender=${encodeURIComponent(senderName)}` : '';
    // Optional and appended last, so every free-card URL (and its storage key)
    // stays byte-identical to the ones emitted before `plan` existed.
    const planParam = OG_PAID_PLANS.includes(plan) ? `&plan=${plan}` : '';
    // Same rule for `occasion`: only non-birthday cards carry it, and their age
    // is not shown ("Turning 5" would be wrong on an anniversary card).
    const occasionId = ogOccasion(occasion);
    const occasionParam = occasionId ? `&occasion=${occasionId}` : '';
    const ageParam = age && !occasionId ? `&age=${age}` : '';
    return `/api/og?name=${encodeURIComponent(recipientName)}${ageParam}&theme=${encodeURIComponent(theme || 'elegant')}${senderParam}${planParam}${occasionParam}`;
}

/**
 * Collapse any /api/og query into the canonical render inputs.
 * Defaults mirror the route's historical behaviour.
 */
export function normalizeOgInput(searchParams) {
    const plan = searchParams.get('plan');
    const occasion = ogOccasion(searchParams.get('occasion'));
    return {
        name: stripUnsupportedScript(searchParams.get('name'), 'Friend').slice(0, MAX_FIELD_LENGTH),
        age: occasion ? '' : searchParams.get('age') || '',
        theme: searchParams.get('theme') || 'fun',
        sender: stripUnsupportedScript(searchParams.get('sender'), '').slice(0, MAX_FIELD_LENGTH),
        plan: OG_PAID_PLANS.includes(plan) ? plan : '',
        occasion,
    };
}

// 64-bit FNV-1a. Synchronous (unlike crypto.subtle) so the edge route can
// derive a key without an await, and identical in edge and Node runtimes.
function fnv1a64(str) {
    let hash = 0xcbf29ce484222325n;
    const prime = 0x100000001b3n;
    const mask = 0xffffffffffffffffn;
    for (let i = 0; i < str.length; i++) {
        hash ^= BigInt(str.charCodeAt(i));
        hash = (hash * prime) & mask;
    }
    return hash.toString(16).padStart(16, '0');
}

function slug(value) {
    return String(value)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 20) || 'x';
}

/**
 * Deterministic R2 object key for a set of render inputs.
 *
 * A short readable prefix keeps the bucket browsable; the hash suffix makes
 * collisions impossible in practice (two different names can slugify the
 * same way).
 */
export function ogStorageKey(input) {
    // The plan and occasion suffixes are only added when present, so keys for
    // every existing (plan-less, birthday) image are unchanged.
    const planPart = input.plan ? `|${input.plan}` : '';
    const occasionPart = input.occasion ? `|${input.occasion}` : '';
    const canonical = `${input.name}|${input.age}|${input.theme}|${input.sender}${planPart}${occasionPart}`;
    const planSlug = input.plan ? `-${slug(input.plan)}` : '';
    const occasionSlug = input.occasion ? `-${slug(input.occasion)}` : '';
    return `og/v1/${slug(input.name)}-${slug(input.theme)}-${slug(input.age || 'na')}${planSlug}${occasionSlug}-${fnv1a64(canonical)}.png`;
}

/**
 * Absolute public URL for a stored OG image, or null when R2 public delivery
 * is not configured (local dev, previews without the env var).
 */
export function ogPublicUrl(key) {
    const domain = (process.env.R2_PUBLIC_DOMAIN || '').replace(/\/+$/, '');
    if (!domain || !key) return null;
    return `${domain}/${key}`;
}
