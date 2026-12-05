/**
 * Turns a photo (or, without one, the name) into the stardust particles.
 *
 *   readPhoto(img, grid, rng, palette)            → particles | throws (a tainted canvas)
 *   readName(name, family, lite, rng, palette)    → particles
 *   loadImage(url, timeoutMs)                     → Promise<HTMLImageElement>
 *   readPalette(el)                               → [[r,g,b]] 0..1, the look's --confetti-1..5
 *
 * particles = { data: Float32Array(count * STRIDE), count, idleCount, grid, pointScale, source: 'photo' | 'name' }
 * (layout in motion.js). Particles are shuffled, so the first `idleCount` are an
 * even share of the picture (30% of a photo): the gate draws only those until the tap.
 *
 * The photo is cropped to a square from the top centre (faces sit high; no face
 * detection), drawn into a grid x grid canvas and read back: one particle per
 * cell inside the porthole's circle (~13k at grid 130, ~3k at grid 62). 25% of
 * every colour is tinted towards the look's confetti colours. The pure steps
 * (crop, layout, builders) take their inputs, so a Node test can import this file.
 */

import { IDLE_DENSITY, STRIDE } from './motion.js';

export const GRID = { full: 130, lite: 62 };
/** Name particles: letters are thin, so far fewer than a photo. */
export const TEXT_COUNT = { full: 7000, lite: 1800 };
export const TINT = 0.25;
/** Letters are thin: smaller points than a photo cell, and half of them already at rest so the name reads. */
const TEXT_POINT_SCALE = 0.62;
const TEXT_IDLE_DENSITY = 0.5;
const TEXT_SIZE = 256;
const FALLBACK_PALETTE = [[1, 0.8, 0.35], [1, 0.45, 0.72], [0.4, 0.82, 1]];

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** '#rgb' | '#rrggbb' | 'rgb(r, g, b)' → [r, g, b] in 0..1, else null. */
export function parseColor(value) {
    const text = String(value || '').trim();
    let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
    if (m) {
        const hex = m[1].length === 3 ? m[1].replace(/./g, (c) => c + c) : m[1];
        return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    }
    m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(text);
    if (m) return [m[1], m[2], m[3]].map((v) => clamp01(Number(v) / 255));
    return null;
}

const luminance = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

/** The look's confetti colours that are bright enough to read as dust on a night sky. */
export function readPalette(el) {
    const list = [];
    try {
        const style = getComputedStyle(el);
        for (let i = 1; i <= 5; i += 1) {
            const c = parseColor(style.getPropertyValue(`--confetti-${i}`));
            if (c && luminance(c) > 0.22) list.push(c);
        }
    } catch { }
    return list.length ? list : FALLBACK_PALETTE;
}

/** The square a portrait is read from: full width (or height), from the top centre. */
export function cropRect(iw, ih) {
    const side = Math.max(1, Math.min(iw, ih));
    return { sx: Math.round((iw - side) / 2), sy: 0, sw: side, sh: side };
}

/** Cell (x, y) of a grid x grid picture lies inside the porthole circle. */
const inDisc = (x, y, grid) => {
    const nx = ((x + 0.5) / grid) * 2 - 1;
    const ny = ((y + 0.5) / grid) * 2 - 1;
    return nx * nx + ny * ny <= 1;
};

/** Number of cells (= particles) a photo of this grid yields. */
export function discCount(grid) {
    let n = 0;
    for (let y = 0; y < grid; y += 1) for (let x = 0; x < grid; x += 1) if (inDisc(x, y, grid)) n += 1;
    return n;
}

/** A photo colour, lifted so dark hair and shadows still glow a little, and 25% tinted. */
function dust(r, g, b, tint) {
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const out = [r, g, b].map((v) => {
        const sat = lum + (v - lum) * 1.25;
        return clamp01(Math.pow(clamp01(sat), 0.8) * 1.06 + 0.04);
    });
    return out.map((v, i) => v + (tint[i] - v) * TINT);
}

/** Colours enough in the palette to tint with: the picker never returns an empty list. */
const pickTint = (palette, rng) => palette[Math.floor(rng() * palette.length) % palette.length];

/**
 * buildPhoto(rgba, grid, rng, palette): rgba is the grid x grid RGBA read-back.
 * Only cells inside the circle become particles, in a shuffled order.
 */
export function buildPhoto(rgba, grid, rng, palette) {
    const cells = [];
    for (let y = 0; y < grid; y += 1) for (let x = 0; x < grid; x += 1) if (inDisc(x, y, grid)) cells.push(y * grid + x);
    for (let i = cells.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const t = cells[i];
        cells[i] = cells[j];
        cells[j] = t;
    }
    const count = cells.length;
    const data = new Float32Array(count * STRIDE);
    for (let k = 0; k < count; k += 1) {
        const cell = cells[k];
        const x = cell % grid;
        const y = (cell - x) / grid;
        const o = k * STRIDE;
        const a = rgba[cell * 4 + 3] / 255;
        const c = dust((rgba[cell * 4] / 255) * a, (rgba[cell * 4 + 1] / 255) * a, (rgba[cell * 4 + 2] / 255) * a, pickTint(palette, rng));
        data[o] = ((x + 0.5 + (rng() - 0.5) * 0.8) / grid) * 2 - 1;
        data[o + 1] = ((y + 0.5 + (rng() - 0.5) * 0.8) / grid) * 2 - 1;
        data[o + 2] = rng();
        data[o + 3] = rng();
        data[o + 4] = rng();
        data[o + 5] = rng();
        data[o + 6] = c[0];
        data[o + 7] = c[1];
        data[o + 8] = c[2];
    }
    return { data, count, idleCount: Math.floor(count * IDLE_DENSITY), grid, pointScale: 1, source: 'photo' };
}

/**
 * Lines and a font size that fit a name inside the porthole of a `size` px
 * square: measure(text, px) → width. Up to 3 lines; the biggest size that fits.
 */
export function layoutName(measure, name, size = TEXT_SIZE) {
    const words = String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 6);
    if (!words.length) return { lines: [], px: 10 };
    const widths = [0.84, 0.76, 0.64];
    for (let px = Math.round(size * 0.4); px >= 10; px -= 3) {
        for (let maxLines = 1; maxLines <= 3; maxLines += 1) {
            const lines = [];
            let line = '';
            for (const word of words) {
                const next = line ? `${line} ${word}` : word;
                if (!line || measure(next, px) <= size * widths[maxLines - 1]) line = next;
                else {
                    lines.push(line);
                    line = word;
                }
            }
            lines.push(line);
            const widest = Math.max(...lines.map((l) => measure(l, px)));
            if (lines.length === maxLines && widest <= size * widths[maxLines - 1] && lines.length * px * 1.15 <= size * 0.62) {
                return { lines, px };
            }
        }
    }
    return { lines: [words.join(' ')], px: 10 };
}

/**
 * buildText(alpha, size, count, rng, palette, grid): alpha is a size x size
 * coverage map (0..255) of the name; particles are drawn at random from its
 * lit pixels, warm gold at the top to deeper gold at the bottom, 25% tinted.
 * Returns null when nothing is lit.
 */
export function buildText(alpha, size, count, rng, palette, grid) {
    const lit = [];
    for (let i = 0; i < alpha.length; i += 1) if (alpha[i] > 110) lit.push(i);
    if (!lit.length) return null;
    const data = new Float32Array(count * STRIDE);
    for (let k = 0; k < count; k += 1) {
        const px = lit[Math.floor(rng() * lit.length)];
        const x = px % size;
        const y = (px - x) / size;
        const o = k * STRIDE;
        const t = y / size;
        const tint = pickTint(palette, rng);
        const base = [1, 0.95 - 0.17 * t, 0.75 - 0.37 * t];
        data[o] = ((x + rng()) / size) * 2 - 1;
        data[o + 1] = ((y + rng()) / size) * 2 - 1;
        data[o + 2] = rng();
        data[o + 3] = rng();
        data[o + 4] = rng();
        data[o + 5] = rng();
        data[o + 6] = base[0] + (tint[0] - base[0]) * TINT;
        data[o + 7] = base[1] + (tint[1] - base[1]) * TINT;
        data[o + 8] = base[2] + (tint[2] - base[2]) * TINT;
    }
    return { data, count, idleCount: Math.floor(count * TEXT_IDLE_DENSITY), grid, pointScale: TEXT_POINT_SCALE, source: 'name' };
}

// ── Browser side ─────────────────────────────────────────────────────────

/** Resolves with the decoded image, rejects on an error or after `timeoutMs` (the name takes over). */
export function loadImage(url, timeoutMs = 4000) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.decoding = 'async';
        const timer = window.setTimeout(() => {
            img.onload = null;
            img.onerror = null;
            img.src = '';
            reject(new Error('Photo took too long'));
        }, timeoutMs);
        img.onload = () => {
            window.clearTimeout(timer);
            resolve(img);
        };
        img.onerror = () => {
            window.clearTimeout(timer);
            reject(new Error('Photo did not load'));
        };
        img.src = url;
    });
}

/** Particles from a loaded photo. Throws on a tainted canvas or a zero-size image. */
export function readPhoto(img, grid, rng, palette) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) throw new Error('Empty photo');
    const { sx, sy, sw, sh } = cropRect(iw, ih);
    const canvas = document.createElement('canvas');
    canvas.width = grid;
    canvas.height = grid;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('No canvas');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, grid, grid);
    return buildPhoto(ctx.getImageData(0, 0, grid, grid).data, grid, rng, palette);
}

/** Particles that spell the name (no photo, or one that would not load). Always succeeds for a non-empty name. */
export function readName(name, family, lite, rng, palette) {
    const label = String(name || '').trim() || 'Friend';
    const canvas = document.createElement('canvas');
    canvas.width = TEXT_SIZE;
    canvas.height = TEXT_SIZE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const grid = lite ? GRID.lite : GRID.full;
    const count = lite ? TEXT_COUNT.lite : TEXT_COUNT.full;
    if (!ctx) return null;
    const font = (px) => `700 ${px}px ${family || 'serif'}`;
    const { lines, px } = layoutName((text, size) => {
        ctx.font = font(size);
        return ctx.measureText(text).width;
    }, label);
    ctx.clearRect(0, 0, TEXT_SIZE, TEXT_SIZE);
    ctx.font = font(px);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, i) => ctx.fillText(line, TEXT_SIZE / 2, TEXT_SIZE / 2 + (i - (lines.length - 1) / 2) * px * 1.15));
    const rgba = ctx.getImageData(0, 0, TEXT_SIZE, TEXT_SIZE).data;
    const alpha = new Uint8Array(TEXT_SIZE * TEXT_SIZE);
    for (let i = 0; i < alpha.length; i += 1) alpha[i] = rgba[i * 4 + 3];
    return buildText(alpha, TEXT_SIZE, count, rng, palette, grid);
}
