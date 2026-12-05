/**
 * Photo dates and captions for the memory lane.
 *
 * A card's photos arrive as entries: a bare URL string (old clients, the
 * edit-gallery PATCH) or { url, year?, month?, caption? }. This module turns
 * them into validated rows. Pure; relative imports only.
 *
 *   year     1900 to the current year (India)
 *   month    1-12, kept only when there is a year
 *   caption  plain text, at most 80 characters, never HTML or a link
 */
import { cleanPhotoUrls } from './photoUrls';
import { todayIst } from './birthData';
import { sanitizeText } from './utils';

export const PHOTO_MIN_YEAR = 1900;
export const CAPTION_MAX = 80;

function whole(value) {
    if (typeof value === 'number') return Number.isInteger(value) ? value : null;
    if (typeof value === 'string' && /^\d{1,4}$/.test(value.trim())) return Number(value.trim());
    return null;
}

/** → an integer year from 1900 to this year, else null. */
export function cleanPhotoYear(value, now = Date.now()) {
    const year = whole(value);
    return year !== null && year >= PHOTO_MIN_YEAR && year <= Number(todayIst(now).slice(0, 4)) ? year : null;
}

/** → 1-12 when there is a valid year, else null. */
export function cleanPhotoMonth(value, year) {
    if (year === null || year === undefined) return null;
    const month = whole(value);
    return month !== null && month >= 1 && month <= 12 ? month : null;
}

/** → the caption trimmed, newlines folded to spaces, at most 80 characters, or null when empty. */
export function cleanCaption(value) {
    if (typeof value !== 'string') return null;
    const folded = value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ');
    return sanitizeText(folded, CAPTION_MAX, { trim: true }) || null;
}

/** DB photo rows → Map(url → { year, month, caption }): the metadata a bare URL keeps. */
export function photoMetaMap(rows) {
    const map = new Map();
    for (const row of Array.isArray(rows) ? rows : []) {
        if (row?.url) map.set(row.url, { year: row.takenYear ?? null, month: row.takenMonth ?? null, caption: row.caption ?? null });
    }
    return map;
}

const META_KEYS = ['year', 'month', 'caption'];

/**
 * Validate a list of photo entries.
 *
 *   cleanPhotoEntries(input, { max, allow, carry, now })
 *     input  string | { url, year?, month?, caption? } per item
 *     max    most entries kept (default 24)
 *     allow  Set of URLs already on the card (kept even if the host rules changed)
 *     carry  Map(url → { year, month, caption }) from photoMetaMap(): a bare URL,
 *            or an object with none of the three keys, keeps what the card has,
 *            so a client that predates the lane can never wipe years or captions.
 *            An object with any key is complete: absent keys mean none.
 *   → [{ url, year, month, caption }] in order; invalid URLs are dropped.
 */
export function cleanPhotoEntries(input, { max = 24, allow, carry, now = Date.now() } = {}) {
    if (!Array.isArray(input)) return [];
    const out = [];
    for (const item of input) {
        if (out.length >= max) break;
        const raw = typeof item === 'string' ? item : item && typeof item === 'object' ? item.url : null;
        const url = cleanPhotoUrls([raw], { max: 1, allow })[0];
        if (!url) continue;
        const explicit = item && typeof item === 'object' && META_KEYS.some((key) => key in item);
        if (!explicit) {
            const saved = carry?.get(url);
            out.push({ url, year: saved?.year ?? null, month: saved?.month ?? null, caption: saved?.caption ?? null });
            continue;
        }
        const year = cleanPhotoYear(item.year, now);
        out.push({ url, year, month: cleanPhotoMonth(item.month, year), caption: cleanCaption(item.caption) });
    }
    return out;
}

/** Entries from cleanPhotoEntries → Prisma Photo rows (order = position). */
export function toPhotoRows(entries) {
    return entries.map((entry, index) => ({
        url: entry.url,
        order: index,
        takenYear: entry.year,
        takenMonth: entry.month,
        caption: entry.caption,
    }));
}
