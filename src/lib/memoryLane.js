/**
 * The memory lane ("Through the years"): dated photos as a story.
 *
 * Pure; no imports. A client photo is { id, url } plus year, month and
 * caption where the viewer is allowed to see them.
 */

const hasText = (value) => typeof value === 'string' && value.trim() !== '';

/**
 * DB photo rows → client photos. Years, months and captions travel only with
 * `ent.memoryLane` (VIP and up) or for the card's owner, so a free card's
 * public page carries none of them. Rows may carry takenYear / takenMonth /
 * caption (Prisma) or year / month / caption (already client-shaped).
 */
export function toClientPhotos(photos, ent, { owner = false } = {}) {
    const withMeta = !!(owner || ent?.memoryLane);
    return (Array.isArray(photos) ? photos : []).map((photo) => {
        const out = { id: photo.id, url: photo.url };
        if (!withMeta) return out;
        const year = photo.takenYear ?? photo.year;
        const month = photo.takenMonth ?? photo.month;
        if (Number.isInteger(year)) {
            out.year = year;
            if (Number.isInteger(month)) out.month = month;
        }
        if (hasText(photo.caption)) out.caption = photo.caption;
        return out;
    });
}

/**
 * Split a card's client photos into the lane and the gallery.
 *   splitLanePhotos(photos, on) → { on, dated, rest }
 *   `on` is the entitlement (ent.memoryLane). The lane plays only with two or
 *   more dated photos; otherwise on is false, dated is empty and `rest` is
 *   every photo, in order. When it plays, `dated` is sorted by year then month
 *   (the owner's drag order breaks ties) and `rest` is the undated photos.
 */
export function splitLanePhotos(photos, on) {
    const list = Array.isArray(photos) ? photos : [];
    if (!on) return { on: false, dated: [], rest: list };
    const dated = [];
    const rest = [];
    for (const photo of list) (Number.isInteger(photo?.year) ? dated : rest).push(photo);
    if (dated.length < 2) return { on: false, dated: [], rest: list };
    dated.sort((a, b) => a.year - b.year || (a.month || 0) - (b.month || 0));
    return { on: true, dated, rest };
}

/**
 * Apply saved edits to client photos (after PUT /api/birthday/[id]/photos).
 *   items  [{ id, year, month, caption }]: null or missing removes a field
 *   order  optional array of ids: the new order (unknown ids are ignored,
 *          photos not listed keep their relative order at the end)
 */
export function mergePhotoMeta(photos, items, order) {
    const byId = new Map((Array.isArray(items) ? items : []).map((item) => [item.id, item]));
    const merged = (Array.isArray(photos) ? photos : []).map((photo) => {
        const item = byId.get(photo.id);
        if (!item) return photo;
        const next = { id: photo.id, url: photo.url };
        if (Number.isInteger(item.year)) {
            next.year = item.year;
            if (Number.isInteger(item.month)) next.month = item.month;
        }
        if (hasText(item.caption)) next.caption = item.caption;
        return next;
    });
    if (!Array.isArray(order) || order.length === 0) return merged;
    const rank = new Map(order.map((id, index) => [id, index]));
    return merged
        .map((photo, index) => ({ photo, key: rank.has(photo.id) ? rank.get(photo.id) : order.length + index }))
        .sort((a, b) => a.key - b.key)
        .map(({ photo }) => photo);
}

/**
 * Create-form photos → the POST / PATCH `photos` array: a bare URL string, or
 * { url, year?, month?, caption? } when there is metadata. Items are URL
 * strings, { url }, or { url, year, month, caption } (directly or under `meta`).
 */
export function toPhotoEntries(photos) {
    const out = [];
    for (const item of Array.isArray(photos) ? photos : []) {
        const url = typeof item === 'string' ? item : item?.url;
        if (typeof url !== 'string' || !url) continue;
        const meta = (item && typeof item === 'object' && (item.meta || item)) || {};
        const entry = { url };
        if (Number.isInteger(meta.year)) {
            entry.year = meta.year;
            if (Number.isInteger(meta.month)) entry.month = meta.month;
        }
        if (hasText(meta.caption)) entry.caption = meta.caption.trim();
        out.push(Object.keys(entry).length === 1 ? url : entry);
    }
    return out;
}
