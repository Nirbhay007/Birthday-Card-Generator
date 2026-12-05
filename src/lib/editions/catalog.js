/**
 * Openings (how a card opens): the one catalogue of names and copy, plus the
 * server-side cleaners for the opening and its two cities. Users see
 * "opening"; the code and the database say `edition`.
 *
 * Plain data and pure functions (no React, no window): safe in route handlers,
 * server components and client components alike. Gating lives in
 * src/lib/entitlements.js (EDITION_PLAN); this file only reads it for the tag.
 * The city list is injected (`findPlace` from src/lib/places.js, which needs
 * `await loadPlaces()` first), so importing this file never pulls the city
 * catalogue into a bundle.
 */
import { EDITION_IDS, EDITION_PLAN } from '../entitlements';
import { PLACE_ID_RE, parsePlace, placeSnapshot } from '../places';

const TAGS = { free: 'Free', vip: 'VIP', premiere: 'Premiere' };

function edition(id, name, line, { note = null, needs = null } = {}) {
    return { id, name, plan: EDITION_PLAN[id], tag: TAGS[EDITION_PLAN[id]], line, note, needs };
}

/**
 * Every opening in picker order: { id, name, plan, tag, line, note, needs }.
 *   line   the one-liner shown on the tile (exact copy)
 *   note   an optional second line under the picker once the opening is picked
 *   needs  what the opening reads: 'photo' | 'places' | 'sensors' | null
 */
export const EDITIONS = [
    edition('classic', 'Gift box', 'Tap the gift: the lid flies off in a burst of confetti.'),
    edition('popup', 'Pop-up card', 'Opens like a real pop-up card, paper layers rising with soft shadows.'),
    edition('foil', 'Holo foil', 'A foil card that catches the light as they tilt their phone.', {
        note: 'Tilt the phone to move the light. On a computer, move the mouse.',
        needs: 'sensors',
    }),
    edition('plane', 'Paper plane', 'Flies from your city to theirs, then unfolds into your letter.', {
        note: 'Add both cities to draw the route. Without them it flies over paper clouds.',
        needs: 'places',
    }),
    edition('stardust', 'Stardust', 'Their photo bursts into stardust and comes back as your message begins.', {
        note: 'Uses your first photo. No photo? Their name turns to stardust instead.',
        needs: 'photo',
    }),
];

const BY_ID = new Map(EDITIONS.map((e) => [e.id, e]));

/** The catalogue entry for an id, or null. */
export function getEdition(id) {
    return BY_ID.get(id) || null;
}

/** 'Free' | 'VIP' | 'Premiere' for an opening id (unknown ids read as Free). */
export function editionTag(id) {
    return BY_ID.get(id)?.tag || TAGS.free;
}

/** 'g1275339' → the JSON text stored on the card ({"id","n","cc","lat","lng"}), or null. Never from free text. */
function placeJson(id, findPlace) {
    if (typeof id !== 'string' || !PLACE_ID_RE.test(id) || typeof findPlace !== 'function') return null;
    const row = findPlace(id);
    const place = row ? parsePlace(placeSnapshot(row)) : null;
    return place ? JSON.stringify(place) : null;
}

const isOpeningId = (value) => typeof value === 'string' && EDITION_IDS.includes(value);

/**
 * POST /api/birthday: { edition?, fromPlaceId?, toPlaceId? } → the three
 * columns. Anything invalid is dropped, so creating a card never fails on an
 * extra. Cities are kept only for a Paper plane.
 *   → { edition: 'popup'|'foil'|'plane'|'stardust'|null, fromPlace, toPlace } (JSON text or null)
 */
export function cleanNewEdition(body, { findPlace } = {}) {
    const picked = isOpeningId(body?.edition) && body.edition !== 'classic' ? body.edition : null;
    const plane = picked === 'plane';
    return {
        edition: picked,
        fromPlace: plane ? placeJson(body?.fromPlaceId, findPlace) : null,
        toPlace: plane ? placeJson(body?.toPlaceId, findPlace) : null,
    };
}

/**
 * PATCH /api/birthday/[id]: { edition?, fromPlaceId?, toPlaceId? } → the
 * columns to write (only keys that change), or an error for a 400.
 *   edition      an opening id; 'classic', null or '' store null
 *   place ids    'g<digits>' found in the catalogue → snapshot; null or '' clears
 *   If the stored opening ends up not being 'plane', both cities become null.
 *   `current` is the card's saved { edition } (a null means the Gift box).
 *   → { data: { edition?, fromPlace?, toPlace? } } | { error }
 * An empty `data` means the body had none of the three fields.
 */
export function cleanEditionPatch(body, { findPlace, current } = {}) {
    const data = {};
    const touched = [body?.edition, body?.fromPlaceId, body?.toPlaceId].some((v) => v !== undefined);
    if (!touched) return { data };

    if (body.edition !== undefined) {
        if (body.edition === null || body.edition === '' || body.edition === 'classic') data.edition = null;
        else if (isOpeningId(body.edition)) data.edition = body.edition;
        else return { error: 'Unknown opening' };
    }
    for (const [field, column] of [['fromPlaceId', 'fromPlace'], ['toPlaceId', 'toPlace']]) {
        const id = body[field];
        if (id === undefined) continue;
        if (id === null || id === '') {
            data[column] = null;
            continue;
        }
        const json = placeJson(id, findPlace);
        if (!json) return { error: 'Pick a city from the list' };
        data[column] = json;
    }

    const stored = data.edition !== undefined ? data.edition : current?.edition || null;
    if (stored !== 'plane') {
        data.fromPlace = null;
        data.toPlace = null;
    }
    return { data };
}
