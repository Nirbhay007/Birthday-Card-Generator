/**
 * Birth details for the night-sky scene ("The sky the night {name} was born").
 *
 * Pure functions, relative imports only (e2e specs and scripts import this
 * file directly). Birth details are identity-adjacent: they are optional, the
 * owner can remove them at any time, and they are only ever shown on Premiere
 * cards after unsealing (buildClientPage withholds them everywhere else).
 *
 * Three shapes:
 *   wire    what POST / PATCH /api/birthday accept (an unknown key is ignored):
 *             { on:'YYYY-MM-DD', time?:'HH:MM'|null, placeId?:'g<id>'|null, tz?:string }
 *             placeId undefined = keep the saved place (PATCH only), null = no place.
 *   columns the six BirthdayPage columns cleanBorn() returns for Prisma:
 *             bornOn (Date, UTC midnight), bornTime, bornPlace (the city name),
 *             bornLat, bornLon (0.1 degree), bornTz (IANA zone)
 *   client  what browsers and the scene get (toClientBorn):
 *             { on, time, tz, place: { name, lat, lon, id? } | null }
 *             `id` exists only while the owner has just picked the city (the
 *             server stores the snapshot, not the catalogue id).
 */
import { PLACE_ID_RE } from './places';

export const BORN_MIN_DATE = '1900-01-01';
export const DEFAULT_BIRTH_TIME = '22:00'; // used when the time of birth is unknown
export const DEFAULT_TZ = 'Asia/Kolkata';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const TZ_RE = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;

/** The six BirthdayPage columns with no birth details (clearing, free-card cleanup). */
export const CLEARED_BORN = Object.freeze({
    bornOn: null, bornTime: null, bornPlace: null, bornLat: null, bornLon: null, bornTz: null,
});

/** Today's date in India ('YYYY-MM-DD'): the latest birth date a card accepts. */
export function todayIst(now = Date.now()) {
    return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 'YYYY-MM-DD' naming a real calendar day (no 2021-02-30). */
export function isRealDate(value) {
    const m = DATE_RE.exec(typeof value === 'string' ? value : '');
    if (!m) return false;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

const formatters = new Map();

function formatter(tz) {
    let f = formatters.get(tz);
    if (!f) {
        f = new Intl.DateTimeFormat('en-US', {
            timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
            hour: 'numeric', minute: 'numeric', second: 'numeric',
        });
        formatters.set(tz, f);
    }
    return f;
}

/** An IANA time zone this runtime knows ('Asia/Kolkata', 'UTC'). */
export function isValidTimeZone(tz) {
    if (typeof tz !== 'string' || tz.length > 64 || !TZ_RE.test(tz)) return false;
    try {
        formatter(tz);
        return true;
    } catch {
        return false;
    }
}

/** Milliseconds `tz` is ahead of UTC at the instant `utcMs` (uses the runtime's historical tzdata). */
export function tzOffsetMs(utcMs, tz) {
    const parts = formatter(tz).formatToParts(new Date(utcMs));
    const get = (type) => Number(parts.find((p) => p.type === type).value);
    const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
    return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/**
 * The UTC instant of a wall-clock time in a zone.
 * A repeated hour (clocks go back) resolves to the first one; a skipped hour
 * (clocks go forward) is read with the offset in force before the change.
 * → Date, or null for a malformed date or time. An unknown zone reads as UTC.
 */
export function zonedToUtc(date, time, tz) {
    const dm = DATE_RE.exec(typeof date === 'string' ? date : '');
    const tm = TIME_RE.exec(typeof time === 'string' && time ? time : DEFAULT_BIRTH_TIME);
    if (!dm || !tm || !isRealDate(date)) return null;
    const wall = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]));
    const zone = isValidTimeZone(tz) ? tz : 'UTC';
    const before = tzOffsetMs(wall - DAY_MS, zone);
    const after = tzOffsetMs(wall + DAY_MS, zone);
    if (before === after) return new Date(wall - before);
    const early = wall - before;
    const late = wall - after;
    const earlyOk = tzOffsetMs(early, zone) === before;
    const lateOk = tzOffsetMs(late, zone) === after;
    if (earlyOk && lateOk) return new Date(Math.min(early, late));
    return new Date(lateOk && !earlyOk ? late : early);
}

/**
 * The instant the sky is drawn for: { on, time, tz } (the client shape, or a
 * BirthdayPage with bornOn / bornTime / bornTz). No time of birth → 22:00 local,
 * which the scene says out loud. → Date | null.
 */
export function birthInstant(born) {
    if (!born) return null;
    const on = typeof born.on === 'string' ? born.on : born.bornOn ? new Date(born.bornOn).toISOString().slice(0, 10) : '';
    const time = born.time !== undefined ? born.time : born.bornTime;
    const tz = born.tz !== undefined ? born.tz : born.bornTz;
    return zonedToUtc(on, time || DEFAULT_BIRTH_TIME, tz || DEFAULT_TZ);
}

const round1 = (n) => Math.round(n * 10) / 10;

function placeFromRow(row) {
    const lat = Number(row?.lat);
    const lon = Number(row?.lng);
    const name = String(row?.n ?? '').slice(0, 80);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    return { name, lat: round1(lat), lon: round1(lon), tz: isValidTimeZone(row.tz) ? row.tz : null };
}

/**
 * Validate a wire Born and turn it into the six columns.
 *
 *   cleanBorn(null)                       → { data: CLEARED_BORN }
 *   cleanBorn({ on, time, placeId, tz }, { findPlace, current, now })
 *     → { data: { bornOn, bornTime, bornPlace, bornLat, bornLon, bornTz } }
 *     | { error }   (an English sentence for a 400)
 *
 * findPlace(id) is the city catalogue lookup (src/lib/places.js; the caller
 * awaits loadPlaces() first): { n, lat, lng, tz } or null. Coordinates are
 * rounded to 0.1 degree. `current` is the card's saved born columns: an omitted
 * placeId keeps its place. Without a place, tz is the creator's browser zone
 * (checked against the runtime's tzdata) or India's.
 */
export function cleanBorn(input, { findPlace, current = null, now = Date.now() } = {}) {
    if (input === null) return { data: { ...CLEARED_BORN } };
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'Add the birth date.' };

    const on = typeof input.on === 'string' ? input.on.trim() : '';
    if (!isRealDate(on)) return { error: 'Enter a real birth date.' };
    if (on < BORN_MIN_DATE || on > todayIst(now)) return { error: 'The birth date must be between 1900 and today.' };

    let time = null;
    if (input.time !== undefined && input.time !== null && input.time !== '') {
        const raw = typeof input.time === 'string' ? input.time.trim() : '';
        if (!TIME_RE.test(raw)) return { error: 'Enter the time as hours and minutes, like 21:40.' };
        time = raw;
    }

    let place = null;
    if (input.placeId === undefined) {
        if (current?.bornPlace && Number.isFinite(current.bornLat) && Number.isFinite(current.bornLon)) {
            place = { name: current.bornPlace, lat: current.bornLat, lon: current.bornLon, tz: current.bornTz || null };
        }
    } else if (input.placeId !== null && input.placeId !== '') {
        const row = typeof input.placeId === 'string' && PLACE_ID_RE.test(input.placeId) && typeof findPlace === 'function'
            ? findPlace(input.placeId)
            : null;
        place = row ? placeFromRow(row) : null;
        if (!place) return { error: 'Pick a city from the list.' };
    }

    const tz = place?.tz || (isValidTimeZone(input.tz) ? input.tz : null) || DEFAULT_TZ;
    return {
        data: {
            bornOn: new Date(`${on}T00:00:00.000Z`),
            bornTime: time,
            bornPlace: place ? place.name : null,
            bornLat: place ? place.lat : null,
            bornLon: place ? place.lon : null,
            bornTz: tz,
        },
    };
}

/** BirthdayPage columns → the client shape, or null when the card has no birth date. */
export function toClientBorn(page) {
    if (!page?.bornOn) return null;
    const d = new Date(page.bornOn);
    if (Number.isNaN(d.getTime())) return null;
    const hasPlace = !!page.bornPlace && Number.isFinite(page.bornLat) && Number.isFinite(page.bornLon);
    return {
        on: d.toISOString().slice(0, 10),
        time: TIME_RE.test(page.bornTime || '') ? page.bornTime : null,
        tz: isValidTimeZone(page.bornTz) ? page.bornTz : DEFAULT_TZ,
        place: hasPlace ? { name: page.bornPlace, lat: page.bornLat, lon: page.bornLon } : null,
    };
}

/**
 * A client form restored from a draft (localStorage is not trusted): the same
 * shape back with every field checked, or null when there is no usable date.
 */
export function cleanBornDraft(draft, { now = Date.now() } = {}) {
    if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return null;
    const on = typeof draft.on === 'string' ? draft.on.trim() : '';
    if (!isRealDate(on) || on < BORN_MIN_DATE || on > todayIst(now)) return null;
    const place = draft.place;
    const lat = Number(place?.lat);
    const lon = Number(place?.lon);
    const name = typeof place?.name === 'string' ? place.name.trim().slice(0, 80) : '';
    const hasPlace = !!name && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    return {
        on,
        time: TIME_RE.test(draft.time || '') ? draft.time : null,
        tz: isValidTimeZone(draft.tz) ? draft.tz : null,
        place: hasPlace
            ? { name, lat, lon, ...(PLACE_ID_RE.test(place.id || '') ? { id: place.id } : {}) }
            : null,
    };
}

/**
 * A client form → the wire Born for POST / PATCH. A place without an `id` was
 * loaded from the saved card and is unchanged, so placeId is left out (the
 * server keeps it); a removed place sends placeId null. → null without a date.
 */
export function toBornPayload(form) {
    if (!form || typeof form.on !== 'string' || !form.on) return null;
    const payload = { on: form.on, time: form.time || null };
    if (form.tz) payload.tz = form.tz;
    if (!form.place) payload.placeId = null;
    else if (form.place.id) payload.placeId = form.place.id;
    return payload;
}
