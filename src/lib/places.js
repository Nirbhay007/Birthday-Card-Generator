/**
 * One city list for the whole site: the Paper plane's two cities and the
 * night sky's birthplace. GeoNames cities15000 (CC BY 4.0), built into
 * src/data/places.v1.json by scripts/build-places.mjs.
 *
 * Two halves, so cheap code never drags the list in:
 *   - Pure helpers with no data: parsePlace, placeSnapshot, placeLabel,
 *     distanceKm, roundKm. Safe to import anywhere (card route, entitlements).
 *   - The catalogue (about 47 KB gzip): loadPlaces() imports it on demand and
 *     findPlace / searchPlaces read it synchronously afterwards. A server
 *     route does `await loadPlaces()` once, then calls findPlace.
 *
 * A "place" is { id: 'g1275339', n: 'Mumbai', cc: 'IN', lat: 19.1, lng: 72.9 }.
 * The catalogue's records also carry `tz` (IANA zone) and, for same-name US
 * cities, `region` ('OH'). Only the five snapshot fields are ever stored on a
 * card, and only from the catalogue, never from free text.
 */

export const PLACE_ID_RE = /^g\d{1,9}$/;

const EARTH_RADIUS_KM = 6371.0088;

const fold = (s) =>
    String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * A stored or client-sent snapshot (JSON string or object) → a clean
 * { id, n, cc, lat, lng }, or null when it is not one. Shape check only.
 */
export function parsePlace(value) {
    let raw = value;
    if (typeof raw === 'string') {
        if (raw.length > 400) return null;
        try {
            raw = JSON.parse(raw);
        } catch {
            return null;
        }
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const { id, n, cc, lat, lng } = raw;
    if (typeof id !== 'string' || !PLACE_ID_RE.test(id)) return null;
    if (typeof n !== 'string') return null;
    const name = n.replace(/[\u0000-\u001f\u007f]/g, '').trim();
    if (!name || name.length > 80) return null;
    if (typeof cc !== 'string' || !/^[A-Z]{2}$/.test(cc)) return null;
    if (typeof lat !== 'number' || typeof lng !== 'number') return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { id, n: name, cc, lat: round2(lat), lng: round2(lng) };
}

/** The five fields a card stores, from a catalogue record or a parsed snapshot. */
export function placeSnapshot(place) {
    return { id: place.id, n: place.n, cc: place.cc, lat: place.lat, lng: place.lng };
}

let regionNames;
function countryName(cc) {
    try {
        regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
        return regionNames.of(cc) || cc;
    } catch {
        return cc;
    }
}

/** 'Mumbai, India'; 'Columbus, OH, United States' when the record has a region. */
export function placeLabel(place) {
    return [place.n, place.region, countryName(place.cc)].filter(Boolean).join(', ');
}

/** Great-circle (haversine) distance in km, unrounded. */
export function distanceKm(a, b) {
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The distance a card may print: nearest 100 km ("about 12,500 km"). */
export function roundKm(km) {
    return Math.round(km / 100) * 100;
}

// ---- The catalogue -------------------------------------------------------

let catalogue = null;
let loading = null;

function build(data) {
    if (!data || data.v !== 1) throw new Error('Unsupported places catalogue');
    const names = data.n.split('|');
    const count = names.length;
    const ids = new Array(count);
    let id = 0;
    for (let i = 0; i < count; i += 1) {
        id += data.id[i];
        ids[i] = id;
    }
    const indexById = new Map();
    const keys = new Array(count);
    const aliasKeys = new Array(count);
    for (let i = 0; i < count; i += 1) {
        indexById.set(ids[i], i);
        keys[i] = fold(names[i]);
        const aliases = data.x[i]?.a;
        aliasKeys[i] = aliases ? aliases.map(fold) : null;
    }
    const countryWords = new Map();
    const wordsFor = (cc) => {
        let words = countryWords.get(cc);
        if (!words) {
            words = [...fold(countryName(cc)).split(' '), cc.toLowerCase()];
            countryWords.set(cc, words);
        }
        return words;
    };
    return { data, names, ids, indexById, keys, aliasKeys, wordsFor, count };
}

/** Loads the catalogue once (a lazy chunk in the browser). Resolves to the row count. */
export function loadPlaces() {
    if (catalogue) return Promise.resolve(catalogue.count);
    loading ??= import('@/data/places.v1.json')
        .then((mod) => {
            catalogue = build(mod.default ?? mod);
            return catalogue.count;
        })
        .catch((error) => {
            loading = null;
            throw error;
        });
    return loading;
}

function requireCatalogue() {
    if (!catalogue) throw new Error('places catalogue not loaded: await loadPlaces() first');
    return catalogue;
}

function record(c, i) {
    const out = {
        id: `g${c.ids[i]}`,
        n: c.names[i],
        cc: c.data.cc.slice(i * 2, i * 2 + 2),
        lat: c.data.lat[i] / 10,
        lng: c.data.lng[i] / 10,
        tz: c.data.tz[c.data.z[i]],
    };
    const region = c.data.x[i]?.r;
    if (region) out.region = region;
    return out;
}

/** 'g1275339' → the catalogue record { id, n, cc, lat, lng, tz, region? }, or null. */
export function findPlace(id) {
    const c = requireCatalogue();
    if (typeof id !== 'string' || !PLACE_ID_RE.test(id)) return null;
    const i = c.indexById.get(Number(id.slice(1)));
    return i === undefined ? null : record(c, i);
}

const wordsOf = (key) => key.split(' ');
const wordPrefix = (words, tokens) => tokens.every((t) => words.some((w) => w.startsWith(t)));

// 0 exact name or alias · 1 name or alias starts with it · 2 a word does.
function nameScore(c, i, tokens, joined) {
    const key = c.keys[i];
    if (key === joined) return 0;
    const aliases = c.aliasKeys[i];
    if (aliases && aliases.includes(joined)) return 0;
    if (key.startsWith(joined)) return 1;
    if (aliases && aliases.some((a) => a.startsWith(joined))) return 1;
    const words = wordsOf(key);
    if (aliases) for (const a of aliases) words.push(...wordsOf(a));
    return wordPrefix(words, tokens) ? 2 : -1;
}

// → { score, head } where head is the part of the query that named the city.
function scoreRow(c, i, tokens) {
    const cc = c.data.cc.slice(i * 2, i * 2 + 2);
    // The last tokens may name the country ("toronto canada", "mumbai in").
    for (let split = tokens.length; split >= 1; split -= 1) {
        const rest = tokens.slice(split);
        if (rest.length) {
            const words = c.wordsFor(cc);
            if (!rest.every((t) => words.some((w) => w.startsWith(t)))) continue;
        }
        const head = tokens.slice(0, split);
        const score = nameScore(c, i, head, head.join(' '));
        if (score >= 0) return { score, head };
    }
    return null;
}

/**
 * Cities matching what someone typed, best first: exact names and aliases
 * (Bombay finds Mumbai), then those that start with it, then any word that
 * does; bigger cities first within a tier. Diacritics, case and punctuation are
 * ignored, and a trailing country ("toronto canada") narrows the match.
 * Each result is a catalogue record plus `label` and, when an alias matched,
 * `via`.
 */
export function searchPlaces(query, { limit = 8 } = {}) {
    const c = requireCatalogue();
    const q = fold(query || '');
    if (!q) return [];
    const tokens = q.split(' ');
    const hits = [];
    for (let i = 0; i < c.count; i += 1) {
        const scored = scoreRow(c, i, tokens);
        if (scored) hits.push({ i, score: scored.score, head: scored.head, k: c.data.k[i] });
    }
    hits.sort((a, b) => a.score - b.score || b.k - a.k || a.i - b.i);
    return hits.slice(0, limit).map(({ i, head }) => {
        const place = record(c, i);
        const result = { ...place, label: placeLabel(place) };
        const aliases = c.data.x[i]?.a;
        // Found through an alias ("Bombay"), not through the shown name: say so.
        if (aliases && !wordPrefix(wordsOf(c.keys[i]), head)) {
            const via = aliases.find((a) => wordPrefix(wordsOf(fold(a)), head));
            if (via) result.via = via;
        }
        return result;
    });
}
