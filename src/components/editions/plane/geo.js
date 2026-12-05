/**
 * Paper plane geometry: everything the airmail map needs, with no React, no
 * DOM and no imports, so a Node test can import it (plan E, test 11).
 *
 *   distanceKm(a, b), roundKm, formatKm, kmLabel   real distances, printed to 100 km
 *   routeInfo(places)      → { mode, from, to, km }  mode: 'route' | 'town' | 'sky'
 *   routeLine(info)        the sentence under the hero ("From Mumbai to Toronto · about 12,500 km")
 *   buildScene(places, 'gate' | 'hero')   the route, the plane's path, the city tags
 *   pointAt(scene, u)      → { x, y, angle } along the route, u 0..1 by arc length
 *   decodeLand(json), landPath(land, scene)   public/editions/land.v1.json → SVG path data
 *
 * Coordinates are "scene units": the gate's SVG is 100 x 78.5, the hero's
 * 100 x 40 (SCENES). A city is { n, lat, lng } (the place snapshot on the card).
 *
 * Modes:
 *   route  two cities, 30 km or more apart: a great circle on an Equal Earth
 *          map centred on the route, over Natural Earth land
 *   town   two cities under 30 km apart: a loop-the-loop, "From across town"
 *   sky    fewer than two cities: a sweeping arc over paper clouds
 */

const RAD = Math.PI / 180;
// The same radius as src/lib/places.js, so a printed distance matches everywhere.
const EARTH_RADIUS_KM = 6371.0088;

/** Closer than this the two cities read as "across town". */
export const TOWN_KM = 30;

export const SCENES = {
    gate: {
        w: 100,
        h: 78.5,
        band: { x: 9, y: 26, w: 82, h: 32 },
        // The poster's stamp (plane-poster.v1.css) sits top right; tags keep clear of it.
        keepOut: [{ x: 76, y: 2, w: 24, h: 24 }],
    },
    hero: {
        w: 100,
        h: 40,
        band: { x: 9, y: 7, w: 82, h: 26 },
        keepOut: [],
    },
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (deg) => deg - 360 * Math.round(deg / 360);

// ── Cities and distances ──────────────────────────────────────────────────

/** A place snapshot → { n, lat, lng }, or null when it is not a usable city. */
export function cityOf(value) {
    if (!value || typeof value !== 'object') return null;
    const { n, lat, lng } = value;
    if (typeof n !== 'string' || !n.trim()) return null;
    if (typeof lat !== 'number' || typeof lng !== 'number') return null;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { n: n.trim(), lat, lng };
}

/** Great-circle (haversine) distance in km, unrounded. Takes anything with lat and lng. */
export function distanceKm(a, b) {
    const dLat = (b.lat - a.lat) * RAD;
    const dLng = (b.lng - a.lng) * RAD;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
    return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The nearest 100 km: Mumbai to Toronto is 12,500. */
export function roundKm(km) {
    return Math.round(km / 100) * 100;
}

/** 12500 → '12,500' (by hand: Intl differs between engines). */
export function formatKm(km) {
    return String(Math.round(km)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** The distance as printed: nearest 100 km, or nearest 10 km under 100 so a short hop never reads "0 km". */
export function kmLabel(km) {
    return formatKm(km >= 100 ? roundKm(km) : Math.max(10, Math.round(km / 10) * 10));
}

/** { mode, from, to, km } for a card's `places` ({ from, to } | null, each a snapshot or null). */
export function routeInfo(places) {
    const from = cityOf(places?.from);
    const to = cityOf(places?.to);
    if (from && to) {
        const km = distanceKm(from, to);
        return { mode: km < TOWN_KM ? 'town' : 'route', from, to, km };
    }
    return { mode: 'sky', from, to, km: 0 };
}

/** The hero's sentence: exact distances only, nothing invented. */
export function routeLine({ mode, from, to, km }) {
    if (mode === 'route') return `From ${from.n} to ${to.n} · about ${kmLabel(km)} km`;
    if (mode === 'town') return 'From across town';
    if (from) return `From ${from.n}`;
    if (to) return `On its way to ${to.n}`;
    return 'Delivered by air mail';
}

// ── Projection and the great circle ───────────────────────────────────────

const EE_A1 = 1.340264;
const EE_A2 = -0.081106;
const EE_A3 = 0.000893;
const EE_A4 = 0.003796;
const EE_M = Math.sqrt(3) / 2;

/**
 * Equal Earth projection (Savric et al. 2018) → [x, y] in map units (the
 * equator is about 0.86 per radian of longitude, y grows northward). Longitude
 * is not wrapped: x is linear in it, so a route that passes the antimeridian
 * stays one continuous curve.
 */
export function equalEarth(lngDeg, latDeg) {
    const theta = Math.asin(EE_M * Math.sin(latDeg * RAD));
    const t2 = theta * theta;
    const t6 = t2 * t2 * t2;
    const x = (lngDeg * RAD * Math.cos(theta)) / (EE_M * (EE_A1 + 3 * EE_A2 * t2 + t6 * (7 * EE_A3 + 9 * EE_A4 * t2)));
    const y = theta * (EE_A1 + EE_A2 * t2 + t6 * (EE_A3 + EE_A4 * t2));
    return [x, y];
}

/**
 * The great circle from a to b as n points [{ lat, lng }] (slerp). Longitude
 * is unwrapped: it never jumps by 360 along the way, so it may leave -180..180.
 * null for antipodal cities (no single route).
 */
export function greatCircle(a, b, n = 64) {
    const vec = (c) => [Math.cos(c.lat * RAD) * Math.cos(c.lng * RAD), Math.cos(c.lat * RAD) * Math.sin(c.lng * RAD), Math.sin(c.lat * RAD)];
    const u = vec(a);
    const v = vec(b);
    const omega = Math.acos(clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1));
    const sin = Math.sin(omega);
    if (sin < 1e-6) return omega < 1 ? [{ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }] : null;
    const out = [];
    let prev = a.lng;
    for (let i = 0; i < n; i += 1) {
        const t = i / (n - 1);
        const k1 = Math.sin((1 - t) * omega) / sin;
        const k2 = Math.sin(t * omega) / sin;
        const x = k1 * u[0] + k2 * v[0];
        const y = k1 * u[1] + k2 * v[1];
        const z = k1 * u[2] + k2 * v[2];
        const lng = i === 0 ? a.lng : prev + wrap(Math.atan2(y, x) / RAD - prev);
        prev = lng;
        out.push({ lat: Math.asin(clamp(z, -1, 1)) / RAD, lng });
    }
    return out;
}

/**
 * The scale and offset that fit map-unit points into a band (padded 16 %, and
 * never tighter than `minSpan` map units, about 30 degrees at the equator:
 * the land is 0.1 degree detail, too coarse to zoom into a single city).
 */
function fitBand(points, band, { minSpan = 0.5, pad = 0.16 } = {}) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of points) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    }
    const w = Math.max((maxX - minX) * (1 + 2 * pad), minSpan);
    const h = Math.max((maxY - minY) * (1 + 2 * pad), (minSpan * band.h) / band.w);
    return {
        scale: Math.min(band.w / w, band.h / h),
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
        bx: band.x + band.w / 2,
        by: band.y + band.h / 2,
    };
}

const toScene = (fit, x, y) => [fit.bx + (x - fit.cx) * fit.scale, fit.by - (y - fit.cy) * fit.scale];

// ── Routes that need no map ───────────────────────────────────────────────

/** Rises from bottom left to upper right over the band (a quadratic curve, 72 points). */
function skyPoints(band) {
    const p0 = [band.x + 6, band.y + band.h - 6];
    const p1 = [band.x + band.w * 0.42, band.y - 4];
    const p2 = [band.x + band.w - 6, band.y + 9];
    const out = [];
    for (let i = 0; i <= 72; i += 1) {
        const t = i / 72;
        const m = 1 - t;
        out.push([m * m * p0[0] + 2 * m * t * p1[0] + t * t * p2[0], m * m * p0[1] + 2 * m * t * p1[1] + t * t * p2[1]]);
    }
    return out;
}

/**
 * A flat run, one loop and a flat run. The loop is a prolate trochoid
 * (x = c*a + b*sin a, y up = b*(1 - cos a)): level at the bottom, so it joins
 * the straight parts without a kink.
 */
function loopPoints(band) {
    const base = band.y + band.h - 8;
    const x0 = band.x + 6;
    const x1 = band.x + band.w - 6;
    const c = 2.4;
    const b = 7.2;
    const entry = (x0 + x1) / 2 - Math.PI * c;
    const out = [];
    const run = (from, to, steps) => {
        for (let i = 0; i < steps; i += 1) out.push([from + ((to - from) * i) / steps, base]);
    };
    run(x0, entry, 14);
    for (let i = 0; i <= 56; i += 1) {
        const a = (i / 56) * 2 * Math.PI;
        out.push([entry + c * a + b * Math.sin(a), base - b * (1 - Math.cos(a))]);
    }
    const exit = out[out.length - 1][0];
    for (let i = 1; i <= 14; i += 1) out.push([exit + ((x1 - exit) * i) / 14, base]);
    return out;
}

// ── Arc-length lookup ─────────────────────────────────────────────────────

function measure(pts) {
    const cum = [0];
    for (let i = 1; i < pts.length; i += 1) {
        cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    }
    return { cum, total: cum[cum.length - 1] || 1 };
}

function positionAt(scene, dist) {
    const { pts, cum, total } = scene;
    const s = clamp(dist, 0, total);
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= s) lo = mid;
        else hi = mid;
    }
    const span = cum[hi] - cum[lo];
    const t = span > 0 ? (s - cum[lo]) / span : 0;
    return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * t, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * t];
}

/** Where the plane is after u (0..1) of the route, and where it points (radians, 0 = right). */
export function pointAt(scene, u) {
    const dist = clamp(u, 0, 1) * scene.total;
    const [x, y] = positionAt(scene, dist);
    const ahead = positionAt(scene, dist + scene.total * 0.025);
    const behind = positionAt(scene, dist - scene.total * 0.025);
    return { x, y, angle: Math.atan2(ahead[1] - behind[1], ahead[0] - behind[0]) };
}

// ── City tags ─────────────────────────────────────────────────────────────

export const TAG_H = 6.2;
const TAG_CHAR_W = 2.3;
const TAG_PAD = 4.4;
const TAG_MAX_CHARS = 12;

/** The tag text: the city, cut to 12 characters. */
export function tagText(name) {
    const chars = Array.from(name);
    return chars.length > TAG_MAX_CHARS ? `${chars.slice(0, TAG_MAX_CHARS - 1).join('').trimEnd()}…` : name;
}

const overlap = (a, b, gap = 0) => a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;

/**
 * Put a perforated name tag beside each city dot, where it covers neither the
 * route nor the other tag nor the stamp. `items` is [{ text, at: [x, y], order }]
 * with order a list of 'below' | 'above' | 'left' | 'right'. → [{ text, x, y, w, h }]
 */
function placeTags(items, cfg, pts) {
    const placed = [];
    const lo = cfg.band.y - 1;
    const hi = cfg.band.y + cfg.band.h + 1;
    for (const item of items) {
        const w = Array.from(item.text).length * TAG_CHAR_W + TAG_PAD;
        const [cx, cy] = item.at;
        let best = null;
        for (const side of item.order) {
            const x = side === 'left' ? cx - 3 - w : side === 'right' ? cx + 3 : cx - w / 2;
            const y = side === 'above' ? cy - 2.8 - TAG_H : side === 'below' ? cy + 2.8 : cy - TAG_H / 2;
            const rect = { x: clamp(x, 2.5, cfg.w - 2.5 - w), y: clamp(y, lo, hi - TAG_H), w, h: TAG_H, text: item.text };
            let penalty = Math.hypot(rect.x + w / 2 - cx, rect.y + TAG_H / 2 - cy) > 9 ? 12 : 0;
            if (overlap(rect, { x: cx - 2.4, y: cy - 2.4, w: 4.8, h: 4.8 })) penalty += 60;
            for (const p of pts) if (p[0] > rect.x - 1.4 && p[0] < rect.x + w + 1.4 && p[1] > rect.y - 1.4 && p[1] < rect.y + TAG_H + 1.4) penalty += 3;
            if (placed.some((other) => overlap(rect, other, 1))) penalty += 80;
            if (cfg.keepOut.some((zone) => overlap(rect, zone))) penalty += 80;
            if (!best || penalty < best.penalty) best = { rect, penalty };
            if (penalty === 0) break;
        }
        placed.push(best.rect);
    }
    return placed;
}

// ── The scene ─────────────────────────────────────────────────────────────

/** Paper clouds for the sky and loop scenes: [{ x, y, s }] (a cloud is 24 x 10 units at s = 1). */
function cloudsFor(band) {
    return [
        { x: band.x + 3, y: band.y + 1, s: 0.8 },
        { x: band.x + band.w * 0.5, y: band.y - 1, s: 1 },
        { x: band.x + band.w * 0.16, y: band.y + band.h * 0.56, s: 0.7 },
        { x: band.x + band.w * 0.62, y: band.y + band.h * 0.5, s: 0.9 },
    ];
}

/**
 * buildScene(places, 'gate' | 'hero') → {
 *   mode, from, to, km, cfg,       // cfg: one of SCENES
 *   pts, cum, total,               // the route as [x, y] scene points with cumulative length
 *   start, end,                    // [x, y] of the two dots
 *   tags,                          // [{ text, x, y, w, h }] perforated city tags
 *   clouds,                        // [] on a map; paper clouds for sky and town
 *   project,                       // (lng, lat) → [x, y] on the map (route mode only), else null
 * }
 */
export function buildScene(places, which = 'gate') {
    const cfg = SCENES[which] || SCENES.gate;
    const info = routeInfo(places);
    let { mode } = info;
    let pts = null;
    let project = null;
    if (mode === 'route') {
        const circle = greatCircle(info.from, info.to, 64);
        if (circle) {
            const lngs = circle.map((p) => p.lng);
            const lng0 = (Math.min(...lngs) + Math.max(...lngs)) / 2;
            const flat = circle.map((p) => equalEarth(p.lng - lng0, p.lat));
            const fit = fitBand(flat, cfg.band);
            pts = flat.map(([x, y]) => toScene(fit, x, y));
            project = (lng, lat) => {
                const [x, y] = equalEarth(lng - lng0, lat);
                return toScene(fit, x, y);
            };
        } else {
            mode = 'sky';
        }
    }
    if (!pts) pts = mode === 'town' ? loopPoints(cfg.band) : skyPoints(cfg.band);
    const start = pts[0];
    const end = pts[pts.length - 1];

    const items = [];
    if (info.from) items.push({ text: tagText(info.from.n), at: start, order: ['below', 'above', 'left', 'right'] });
    if (info.to && mode !== 'town') items.push({ text: tagText(info.to.n), at: end, order: ['above', 'below', 'right', 'left'] });
    else if (info.to && mode === 'town' && info.to.n !== info.from?.n) items.push({ text: tagText(info.to.n), at: end, order: ['below', 'above', 'right', 'left'] });
    return {
        ...info,
        mode,
        cfg,
        ...measure(pts),
        pts,
        start,
        end,
        tags: placeTags(items, cfg, pts),
        clouds: mode === 'route' ? [] : cloudsFor(cfg.band),
        project,
    };
}

/** The route as SVG path data (two decimals). */
export function routePath(scene) {
    return scene.pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join('');
}

// ── Land ──────────────────────────────────────────────────────────────────

/**
 * public/editions/land.v1.json ({ v: 1, s, r: [ring...] }, delta-coded: see
 * scripts/build-land.mjs) → { rings: [{ pts: Float32Array [lon, lat, ...], box: [lon0, lat0, lon1, lat1] }] }.
 * null when the file is not what we expect.
 */
export function decodeLand(data) {
    if (!data || data.v !== 1 || !(data.s > 0) || !Array.isArray(data.r)) return null;
    const rings = [];
    for (const ring of data.r) {
        const pts = new Float32Array(ring.length);
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        let x = 0;
        let y = 0;
        for (let i = 0; i + 1 < ring.length; i += 2) {
            x += ring[i];
            y += ring[i + 1];
            const lon = x / data.s;
            const lat = y / data.s;
            pts[i] = lon;
            pts[i + 1] = lat;
            if (lon < box[0]) box[0] = lon;
            if (lat < box[1]) box[1] = lat;
            if (lon > box[2]) box[2] = lon;
            if (lat > box[3]) box[3] = lat;
        }
        if (pts.length >= 6) rings.push({ pts, box });
    }
    return { rings };
}

const MIN_STEP2 = 0.3 * 0.3;

/**
 * The land inside the scene as one SVG path (fill-rule evenodd): rings are
 * culled by their box, drawn at -360, 0 and +360 degrees so a route over the
 * antimeridian keeps its coast, thinned to points 0.3 unit apart and written
 * to 0.1 unit. '' outside route mode.
 */
export function landPath(land, scene) {
    const { project, cfg } = scene;
    if (!land || !project) return '';
    const parts = [];
    for (const { pts, box } of land.rings) {
        const nearEquator = box[1] <= 0 && box[3] >= 0 ? 0 : Math.abs(box[1]) < Math.abs(box[3]) ? box[1] : box[3];
        const midLon = (box[0] + box[2]) / 2;
        for (let k = -1; k <= 1; k += 1) {
            const shift = 360 * k;
            const [xa] = project(box[0] + shift, nearEquator);
            const [xb] = project(box[2] + shift, nearEquator);
            const [, ya] = project(midLon + shift, box[1]);
            const [, yb] = project(midLon + shift, box[3]);
            const minX = Math.min(xa, xb);
            const maxX = Math.max(xa, xb);
            const minY = Math.min(ya, yb);
            const maxY = Math.max(ya, yb);
            if (maxX < -2 || minX > cfg.w + 2 || maxY < -2 || minY > cfg.h + 2) continue;
            if (maxX - minX < 0.6 && maxY - minY < 0.6) continue;
            let d = '';
            let kept = 0;
            let lx = 0;
            let ly = 0;
            const last = pts.length - 2;
            for (let i = 0; i <= last; i += 2) {
                const [px, py] = project(pts[i] + shift, pts[i + 1]);
                if (kept && i !== last && (px - lx) ** 2 + (py - ly) ** 2 < MIN_STEP2) continue;
                d += `${kept ? 'L' : 'M'}${Math.round(px * 10) / 10} ${Math.round(py * 10) / 10}`;
                lx = px;
                ly = py;
                kept += 1;
            }
            if (kept >= 3) parts.push(`${d}Z`);
        }
    }
    return parts.join('');
}
