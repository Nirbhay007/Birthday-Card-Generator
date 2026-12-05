/**
 * The name constellation: the first word of the recipient's name laid out as
 * stars joined by lines, in the order they light up.
 *
 *   Latin letters (accents stripped)  the built-in single-stroke font in
 *                                     nameGlyphs.js: its vertices are the stars
 *   any other script (Devanagari,     the grapheme is drawn once on a hidden
 *   Tamil, Arabic, CJK ...)           canvas, the ink is sampled every 4 px,
 *                                     4-8 farthest-point stars are kept per
 *                                     grapheme and joined by a minimum spanning
 *                                     tree
 *
 * Length: Latin up to 7 letters on one line, 8-12 on two, cut at 12. Other
 * scripts up to 6 graphemes on one line, 7-10 on two, cut at 10.
 *
 * Everything here is pure except rasterizeGraphemes (needs a canvas) and has
 * relative imports only, so the e2e specs run it in Node. A layout is in its
 * own units (a Latin capital is 6 high); fitLayout() puts it on a canvas.
 *
 *   layout = {
 *     kind: 'latin' | 'raster', glyphs, rows, width, height, rowHeight,
 *     stars: [{ x, y }],       // in lighting order, inside [0, width] x [0, height]
 *     links: [[a, b]],         // a < b: the line appears when star b lights
 *   }
 */

import { GLYPHS, GLYPH_GAP, GLYPH_HEIGHT } from './nameGlyphs.js';

export const NAME_LIMITS = {
    latin: { oneLine: 7, max: 12 },
    other: { oneLine: 6, max: 10 },
};

/** Each star lights this long after the last (ms), within a total of NAME_CAP_MS. */
export const NAME_STEP_MS = 110;
export const NAME_CAP_MS = 3200;
/** How long one star takes to swell to full brightness (ms). */
export const NAME_POP_MS = 180;

// Units between two rows of Latin capitals (a capital is 6 high).
const ROW_GAP = 2.5;

/** { stepMs, totalMs } for a name of `count` stars: 110 ms each, capped at 3.2 s in all. */
export function nameTiming(count) {
    const stepMs = count > 0 ? Math.min(NAME_STEP_MS, NAME_CAP_MS / count) : NAME_STEP_MS;
    return { stepMs, totalMs: count * stepMs + NAME_POP_MS };
}

/** The first whitespace-separated word of a name ('' when blank). */
export function firstWord(name) {
    return String(name ?? '').trim().split(/\s+/)[0] || '';
}

/** 'latin' (A-Z after stripping accents), 'other' (any other script) or 'none' (no letters at all). */
export function nameScript(word) {
    if (/\p{L}/u.test(word.replace(/\p{Script=Latin}/gu, ''))) return 'other';
    return /\p{L}/u.test(word) ? 'latin' : 'none';
}

const FOLD = { Æ: 'AE', Œ: 'OE', Ø: 'O', Ł: 'L', Đ: 'D', Ð: 'D', Þ: 'TH' };

/** 'Zoë-Łukasz' → 'ZOELUKASZ': upper case A-Z only, accents stripped, ß as SS. */
export function latinLetters(word) {
    return String(word)
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toUpperCase()
        .replace(/[ÆŒØŁĐÐÞ]/g, (c) => FOLD[c])
        .replace(/[^A-Z]/g, '');
}

/** How many glyphs go on each line: [n] or [ceil(n/2), floor(n/2)]. */
export function splitRows(count, limits) {
    return count <= limits.oneLine ? [count] : [Math.ceil(count / 2), Math.floor(count / 2)];
}

function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
}

/** Lay out the Latin letters of `word` with the built-in font. → layout | null when it has no A-Z letter. */
export function layoutLatin(word) {
    const letters = latinLetters(word).slice(0, NAME_LIMITS.latin.max);
    if (!letters) return null;
    const counts = splitRows(letters.length, NAME_LIMITS.latin);
    const rows = [];
    let at = 0;
    for (const count of counts) {
        rows.push(letters.slice(at, at + count).split(''));
        at += count;
    }
    const rowWidth = (row) => row.reduce((sum, ch) => sum + GLYPHS[ch].width, 0) + GLYPH_GAP * (row.length - 1);
    const width = Math.max(...rows.map(rowWidth));
    const height = rows.length * GLYPH_HEIGHT + (rows.length - 1) * ROW_GAP;

    const stars = [];
    const links = [];
    const index = new Map();
    const linked = new Set();
    rows.forEach((row, r) => {
        let x = (width - rowWidth(row)) / 2;
        const y = r * (GLYPH_HEIGHT + ROW_GAP);
        for (const ch of row) {
            const glyph = GLYPHS[ch];
            for (const stroke of glyph.strokes) {
                let previous = -1;
                for (const [px, py] of stroke) {
                    const key = `${x + px},${y + py}`;
                    let id = index.get(key);
                    if (id === undefined) {
                        id = stars.length;
                        index.set(key, id);
                        stars.push({ x: x + px, y: y + py });
                    }
                    if (previous !== -1 && previous !== id) {
                        const a = Math.min(previous, id);
                        const b = Math.max(previous, id);
                        if (!linked.has(`${a}-${b}`)) {
                            linked.add(`${a}-${b}`);
                            links.push([a, b]);
                        }
                    }
                    previous = id;
                }
            }
            x += glyph.width + GLYPH_GAP;
        }
    });
    return { kind: 'latin', glyphs: letters.length, rows: rows.length, width, height, rowHeight: GLYPH_HEIGHT, stars, links };
}

// ---- Other scripts: ink -> stars -> spanning tree ---------------------------

export const RASTER_FONT_PX = 112;
const INK_STEP = 4;
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}]/u;

/** The grapheme clusters of `word` that carry a letter, in reading order. */
export function splitGraphemes(word) {
    const parts =
        typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
            ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(word), (s) => s.segment)
            : word.match(/\P{M}\p{M}*/gu) || [];
    return parts.filter((part) => /\p{L}/u.test(part));
}

/**
 * Ink positions from RGBA pixels: the pixel at the centre of every `step` px
 * cell whose alpha is above `threshold`. → [[x, y], ...].
 * @param {{ data: ArrayLike<number>, width: number, height: number }} image
 */
export function inkPoints(image, step = INK_STEP, threshold = 128) {
    const { data, width, height } = image;
    const points = [];
    const half = Math.floor(step / 2);
    for (let y = half; y < height; y += step) {
        for (let x = half; x < width; x += step) {
            if (data[(y * width + x) * 4 + 3] > threshold) points.push([x, y]);
        }
    }
    return points;
}

/**
 * `k` points spread as far apart as possible (greedy farthest-point sampling),
 * starting from the point farthest from the centroid. Deterministic.
 */
export function farthestPoints(points, k) {
    if (points.length <= k) return points.slice();
    const mx = points.reduce((s, p) => s + p[0], 0) / points.length;
    const my = points.reduce((s, p) => s + p[1], 0) / points.length;
    let first = 0;
    let best = -1;
    points.forEach((p, i) => {
        const d = (p[0] - mx) ** 2 + (p[1] - my) ** 2;
        if (d > best) {
            best = d;
            first = i;
        }
    });
    const picked = [points[first]];
    const dist = points.map((p) => (p[0] - points[first][0]) ** 2 + (p[1] - points[first][1]) ** 2);
    while (picked.length < k) {
        let next = 0;
        best = -1;
        for (let i = 0; i < points.length; i++) {
            if (dist[i] > best) {
                best = dist[i];
                next = i;
            }
        }
        picked.push(points[next]);
        for (let i = 0; i < points.length; i++) {
            const d = (points[i][0] - points[next][0]) ** 2 + (points[i][1] - points[next][1]) ** 2;
            if (d < dist[i]) dist[i] = d;
        }
    }
    return picked;
}

/**
 * Minimum spanning tree of `points` (Prim), rooted at the left-most point and
 * walked depth-first, so each star's line comes from a star already lit.
 * → { stars: points in lighting order, links: [[parentPosition, childPosition]] }
 */
export function spanningTree(points) {
    const n = points.length;
    if (n === 0) return { stars: [], links: [] };
    let root = 0;
    points.forEach((p, i) => {
        if (p[0] < points[root][0] || (p[0] === points[root][0] && p[1] < points[root][1])) root = i;
    });
    const parent = new Array(n).fill(-1);
    const reach = points.map((p) => (p[0] - points[root][0]) ** 2 + (p[1] - points[root][1]) ** 2);
    const inTree = new Array(n).fill(false);
    inTree[root] = true;
    parent.fill(root);
    parent[root] = -1;
    for (let added = 1; added < n; added++) {
        let next = -1;
        for (let i = 0; i < n; i++) if (!inTree[i] && (next === -1 || reach[i] < reach[next])) next = i;
        inTree[next] = true;
        for (let i = 0; i < n; i++) {
            if (inTree[i]) continue;
            const d = (points[i][0] - points[next][0]) ** 2 + (points[i][1] - points[next][1]) ** 2;
            if (d < reach[i]) {
                reach[i] = d;
                parent[i] = next;
            }
        }
    }
    const children = points.map(() => []);
    parent.forEach((p, i) => {
        if (p !== -1) children[p].push(i);
    });
    for (const list of children) list.sort((a, b) => points[a][0] - points[b][0] || points[a][1] - points[b][1]);

    const position = new Array(n);
    const stars = [];
    const links = [];
    const walk = [root];
    while (walk.length) {
        const i = walk.pop();
        position[i] = stars.length;
        stars.push(points[i]);
        if (parent[i] !== -1) links.push([position[parent[i]], position[i]]);
        for (let c = children[i].length - 1; c >= 0; c--) walk.push(children[i][c]);
    }
    return { stars, links };
}

function shapeOf(ink) {
    const points = ink?.points;
    if (!points || !points.length) return null;
    const k = clamp(Math.round(points.length / 22), 4, 8);
    const { stars, links } = spanningTree(farthestPoints(points, k));
    const xs = stars.map((s) => s[0]);
    const ys = stars.map((s) => s[1]);
    return { stars, links, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

/**
 * Stars for graphemes drawn on a shared baseline.
 * @param {{ points: number[][] }[]} inks One per grapheme in reading order, ink points on a shared canvas frame.
 * @param {{ oneLine: number, max: number }} limits
 * @returns layout | null when there is no ink
 */
export function layoutRaster(inks, limits = NAME_LIMITS.other) {
    const shapes = inks.slice(0, limits.max).map(shapeOf).filter(Boolean);
    if (!shapes.length) return null;
    const gap = RASTER_FONT_PX * 0.2;
    const rowGap = RASTER_FONT_PX * 0.25;
    const counts = splitRows(shapes.length, limits);

    const rows = [];
    let at = 0;
    for (const count of counts) {
        const row = shapes.slice(at, at + count);
        at += count;
        rows.push({
            row,
            width: row.reduce((sum, s) => sum + (s.maxX - s.minX), 0) + gap * (row.length - 1),
            top: Math.min(...row.map((s) => s.minY)),
            bottom: Math.max(...row.map((s) => s.maxY)),
        });
    }
    const width = Math.max(1, ...rows.map((r) => r.width));
    const rowHeight = Math.max(1, ...rows.map((r) => r.bottom - r.top));

    const stars = [];
    const links = [];
    let y0 = 0;
    for (const { row, width: rowWidth, top, bottom } of rows) {
        let x = (width - rowWidth) / 2;
        for (const shape of row) {
            const base = stars.length;
            for (const [sx, sy] of shape.stars) stars.push({ x: x + sx - shape.minX, y: y0 + sy - top });
            for (const [a, b] of shape.links) links.push([base + a, base + b]);
            x += shape.maxX - shape.minX + gap;
        }
        y0 += bottom - top + rowGap;
    }
    const height = Math.max(1, y0 - rowGap);
    return { kind: 'raster', glyphs: shapes.length, rows: rows.length, width, height, rowHeight, stars, links };
}

/**
 * Draw each grapheme once on a hidden canvas and sample its ink. Browser only.
 * → [{ points }] on a shared baseline, or null when there is no canvas.
 */
export function rasterizeGraphemes(graphemes) {
    if (typeof document === 'undefined') return null;
    const w = Math.round(RASTER_FONT_PX * 2.4);
    const h = Math.round(RASTER_FONT_PX * 2);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    return graphemes.map((grapheme) => {
        ctx.clearRect(0, 0, w, h);
        ctx.font = `800 ${RASTER_FONT_PX}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = '#000';
        ctx.fillText(grapheme, w / 2, Math.round(RASTER_FONT_PX * 1.3));
        return { points: inkPoints(ctx.getImageData(0, 0, w, h)) };
    });
}

/**
 * The layout for a recipient's name, or null when nothing can be drawn.
 * `rasterize` stands in for rasterizeGraphemes (tests pass a fake).
 */
export function layoutName(name, { rasterize = rasterizeGraphemes } = {}) {
    const word = firstWord(name);
    const script = nameScript(word);
    if (script === 'latin') return layoutLatin(word);
    if (script !== 'other') return null;
    const graphemes = splitGraphemes(word).slice(0, NAME_LIMITS.other.max);
    if (!graphemes.length) return null;
    const inks = rasterize(graphemes);
    if (!inks) return null;
    return layoutRaster(RTL.test(word) ? inks.slice().reverse() : inks, NAME_LIMITS.other);
}

/**
 * Put a layout on a canvas, centred on (cx, cy), no wider than maxWidth, no
 * taller than maxHeight, and with a letter no taller than maxRowHeight (a
 * three-letter name must not fill the sky). → { scale, stars: [{ x, y }] }
 */
export function fitLayout(layout, { cx, cy, maxWidth, maxHeight, maxRowHeight }) {
    const scale = Math.min(maxWidth / layout.width, maxHeight / layout.height, maxRowHeight / layout.rowHeight);
    const ox = cx - (layout.width * scale) / 2;
    const oy = cy - (layout.height * scale) / 2;
    return { scale, stars: layout.stars.map((s) => ({ x: ox + s.x * scale, y: oy + s.y * scale })) };
}
