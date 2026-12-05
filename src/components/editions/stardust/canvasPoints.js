/**
 * The lite stardust renderer: canvas2D, about 3k particles, 'lighter'
 * compositing of pre-rendered soft sprites (one per quantised colour, so a
 * frame allocates nothing). Same flight as the shader (motion.js place()).
 *
 *   createCanvasRenderer(canvas, particles) → { mode: '2d', resize(w, h, dpr), draw(u), destroy() } | null
 *
 * u as in glPoints.js. Uses at most MAX_DRAWN particles even when handed more
 * (the WebGL set falling back here): they are shuffled, so any prefix is even.
 */

import { STRIDE, place, shade } from './motion.js';

export const MAX_DRAWN = 3200;
const LEVELS = 4;
const SPRITE = 32;

function sprite(r, g, b) {
    const canvas = document.createElement('canvas');
    canvas.width = SPRITE;
    canvas.height = SPRITE;
    const ctx = canvas.getContext('2d');
    const half = SPRITE / 2;
    const gradient = ctx.createRadialGradient(half, half, 0, half, half, half);
    const rgb = `${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)}`;
    gradient.addColorStop(0, `rgba(${rgb},1)`);
    gradient.addColorStop(0.25, `rgba(${rgb},0.9)`);
    gradient.addColorStop(0.5, `rgba(${rgb},0.4)`);
    gradient.addColorStop(0.75, `rgba(${rgb},0.1)`);
    gradient.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, SPRITE, SPRITE);
    return canvas;
}

export function createCanvasRenderer(canvas, particles) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const { data } = particles;
    const total = Math.min(particles.count, MAX_DRAWN);
    const lum = new Float32Array(total);
    const bucket = new Uint8Array(total);
    for (let i = 0; i < total; i += 1) {
        const o = i * STRIDE;
        const r = data[o + 6];
        const g = data[o + 7];
        const b = data[o + 8];
        lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
        const q = (v) => Math.min(LEVELS - 1, Math.floor(v * LEVELS));
        bucket[i] = (q(r) * LEVELS + q(g)) * LEVELS + q(b);
    }
    const sprites = new Array(LEVELS ** 3).fill(null);
    const spriteFor = (index) => {
        if (!sprites[index]) {
            const b = index % LEVELS;
            const g = Math.floor(index / LEVELS) % LEVELS;
            const r = Math.floor(index / (LEVELS * LEVELS));
            // Bucket centres, a touch brighter: additive dust on a night veil.
            const c = (v) => Math.min(1, (v + 0.5) / LEVELS + 0.08);
            sprites[index] = sprite(c(r), c(g), c(b));
        }
        return sprites[index];
    };
    const out = new Float32Array(4);

    return {
        mode: '2d',
        resize(w, h, dpr) {
            canvas.width = Math.max(1, Math.round(w * dpr));
            canvas.height = Math.max(1, Math.round(h * dpr));
        },
        draw(u) {
            ctx.setTransform(u.dpr, 0, 0, u.dpr, 0, 0);
            ctx.clearRect(0, 0, u.w, u.h);
            ctx.globalCompositeOperation = 'lighter';
            const n = Math.min(u.n, total);
            for (let i = 0; i < n; i += 1) {
                place(out, data, i, u);
                const x = out[0];
                const y = out[1];
                if (x < -24 || x > u.w + 24 || y < -24 || y > u.h + 24) continue;
                const s = shade(lum[i], out[2], out[3], u.time, data[i * STRIDE + 5]);
                const size = (u.sizeA + (u.sizeB - u.sizeA) * out[3]) * s.size;
                ctx.globalAlpha = Math.min(1, u.alpha * s.alpha * s.glow);
                ctx.drawImage(spriteFor(bucket[i]), x - size / 2, y - size / 2, size, size);
            }
            ctx.globalAlpha = 1;
        },
        destroy() {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            canvas.width = 1;
            canvas.height = 1;
        },
    };
}
