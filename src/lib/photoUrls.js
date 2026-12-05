/**
 * Card photo URLs: only what POST /api/upload mints may be stored on a card.
 *
 * A card's photos are rendered in recipients' browsers and kept alive (or
 * deleted) by the cleanup cron, so an arbitrary https URL is both a tracking
 * pixel / hotlink vector and, via the cron, a pointer at objects we do not own.
 * Same idea as cleanVoiceUrl in grants.js.
 *
 *   production / any env with R2_PUBLIC_DOMAIN   `${R2_PUBLIC_DOMAIN}/photos/<name>`
 *   local dev/QA without R2_PUBLIC_DOMAIN        any http(s) URL (the dev store
 *                                                and the QA fixtures serve
 *                                                photos from localhost)
 * Production never reaches the permissive branch: with no public domain set
 * it stores nothing rather than trusting every host.
 *
 * universe/ keys are deliberately not accepted: those objects live only in
 * /premium links and PremiumOrder.snapshotUrl, never on a card.
 */

export const PHOTO_URL_MAX = 2000;
const PHOTO_PATH = /^\/photos\/[A-Za-z0-9._-]+$/;

function r2PublicOrigin() {
    const base = (process.env.R2_PUBLIC_DOMAIN || '').trim().replace(/\/+$/, '');
    if (!/^https:\/\//i.test(base)) return '';
    try {
        return new URL(base).origin;
    } catch {
        return '';
    }
}

/** → the trimmed URL when it may be stored as a card photo, else null. */
export function cleanPhotoUrl(value) {
    if (typeof value !== 'string') return null;
    const url = value.trim();
    if (!url || url.length > PHOTO_URL_MAX) return null;
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return null;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (parsed.username || parsed.password) return null;

    const origin = r2PublicOrigin();
    if (origin) {
        return parsed.origin === origin && PHOTO_PATH.test(parsed.pathname) && !parsed.search && !parsed.hash ? url : null;
    }
    // Dev/QA only.
    return process.env.NODE_ENV === 'production' ? null : url;
}

/** Clean a list of candidate URLs, dropping invalid ones. `allow` = URLs already stored on the card. */
export function cleanPhotoUrls(list, { max = 24, allow } = {}) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const item of list) {
        const raw = typeof item === 'string' ? item.trim() : '';
        const url = (allow && allow.has(raw) ? raw : null) || cleanPhotoUrl(raw);
        if (url) out.push(url);
        if (out.length >= max) break;
    }
    return out;
}
