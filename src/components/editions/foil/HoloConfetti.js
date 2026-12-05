/**
 * Iridescent confetti for the foil opening: an own canvas2D particle system
 * (no library) whose gravity follows the phone, so it falls toward the real
 * floor when you hold the phone tilted.
 *
 *   burst({ rect | origin, count, quality, gravity, upward }) → { stop(), done }
 *
 *   rect      a DOMRect-like { left, top, width, height } in viewport px: particles
 *             spawn across it (the foil card dissolving)
 *   origin    { x, y } 0-1 of the viewport: a point burst (the shake from the cake)
 *   count     particles (250 full, 120 lite is the caller's choice)
 *   gravity   () => { gx, gy } unit "down" vector in screen space (sensors.js getGravity)
 *   upward    shoot against gravity first, as a popper does
 *
 * The canvas is appended to <body> (toolkit overlayCanvas), so the burst keeps
 * going after the gate unmounts. It removes itself when the last piece is gone.
 * Nothing is drawn under reduced motion. No per-frame allocation: one pooled
 * typed array, a fixed palette of pre-built colour strings.
 */

import { overlayCanvas, loop, prefersReducedMotion } from '@/lib/editions/toolkit';

const STRIDE = 12;
// x, y, vx, vy, rot, spin, width, height, hue, tumble phase, tumble speed, age
const X = 0, Y = 1, VX = 2, VY = 3, ROT = 4, SPIN = 5, W = 6, H = 7, HUE = 8, PHASE = 9, SPEED = 10, AGE = 11;

const GRAVITY_PX = 1500; // px/s²
const DRAG = 3.6; // 1/s: terminal fall about 420 px/s, a flutter, not a drop
const LIFE_S = 2.4;
const FADE_S = 0.5;
const SHADES = 36;
const FALLBACK_DOWN = { gx: 0, gy: 1 };

// Holographic hues, light enough to read on dark and light looks alike.
const PALETTE = Array.from({ length: SHADES }, (_, i) => `hsl(${Math.round((i / SHADES) * 360)} 92% ${i % 2 ? 68 : 62}%)`);

export function burst({ rect = null, origin = null, count = 200, quality = 'full', gravity = null, upward = false } = {}) {
    const idle = { stop() { }, done: Promise.resolve() };
    if (typeof window === 'undefined' || prefersReducedMotion() || quality === 'still') return idle;
    const overlay = overlayCanvas({ maxDpr: quality === 'lite' ? 1 : 1.5 });
    if (!overlay) return idle;
    const { canvas, ctx, width, height, dpr } = overlay;

    const down0 = (gravity && gravity()) || FALLBACK_DOWN;
    const n = Math.max(8, Math.floor(count));
    const p = new Float32Array(n * STRIDE);
    for (let i = 0; i < n; i += 1) {
        const o = i * STRIDE;
        if (rect) {
            p[o + X] = rect.left + Math.random() * rect.width;
            p[o + Y] = rect.top + Math.random() * rect.height;
        } else {
            const at = origin || { x: 0.5, y: 0.5 };
            p[o + X] = at.x * width + (Math.random() - 0.5) * 24;
            p[o + Y] = at.y * height + (Math.random() - 0.5) * 24;
        }
        // Outward from the spawn point; a popper adds a push against gravity.
        const angle = Math.random() * Math.PI * 2;
        const speed = (rect ? 90 : 260) + Math.random() * (rect ? 260 : 620);
        let vx = Math.cos(angle) * speed;
        let vy = Math.sin(angle) * speed;
        if (upward) {
            const lift = 380 + Math.random() * 520;
            vx -= down0.gx * lift;
            vy -= down0.gy * lift;
        }
        p[o + VX] = vx;
        p[o + VY] = vy;
        p[o + ROT] = Math.random() * Math.PI * 2;
        p[o + SPIN] = (Math.random() - 0.5) * 12;
        p[o + W] = 5 + Math.random() * 6;
        p[o + H] = 7 + Math.random() * 7;
        p[o + HUE] = Math.random() * SHADES;
        p[o + PHASE] = Math.random() * Math.PI * 2;
        p[o + SPEED] = 5 + Math.random() * 7;
        p[o + AGE] = Math.random() * 0.15; // desynchronised fade-out
    }

    let resolveDone;
    const done = new Promise((resolve) => { resolveDone = resolve; });
    let ended = false;
    let clock = 0;
    const end = () => {
        if (ended) return;
        ended = true;
        runner.stop();
        overlay.destroy();
        resolveDone();
    };

    const runner = loop((dt) => {
        clock += dt;
        const down = (gravity && gravity()) || FALLBACK_DOWN;
        const gx = down.gx * GRAVITY_PX;
        const gy = down.gy * GRAVITY_PX;
        const drag = Math.exp(-DRAG * dt);
        let alive = 0;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (let i = 0; i < n; i += 1) {
            const o = i * STRIDE;
            const age = p[o + AGE] + dt;
            p[o + AGE] = age;
            if (age >= LIFE_S) continue;
            p[o + VX] = (p[o + VX] + gx * dt) * drag;
            p[o + VY] = (p[o + VY] + gy * dt) * drag;
            p[o + X] += p[o + VX] * dt;
            p[o + Y] += p[o + VY] * dt;
            p[o + ROT] += p[o + SPIN] * dt;
            const x = p[o + X];
            const y = p[o + Y];
            if (x < -40 || x > width + 40 || y < -40 || y > height + 40) {
                p[o + AGE] = LIFE_S;
                continue;
            }
            alive += 1;
            const flip = Math.cos(p[o + PHASE] + clock * p[o + SPEED]);
            const cos = Math.cos(p[o + ROT]);
            const sin = Math.sin(p[o + ROT]);
            const w = p[o + W];
            const h = p[o + H] * flip;
            ctx.setTransform(cos * dpr, sin * dpr, -sin * dpr, cos * dpr, x * dpr, y * dpr);
            ctx.globalAlpha = age > LIFE_S - FADE_S ? Math.max(0, (LIFE_S - age) / FADE_S) : 1;
            // The hue drifts with time and tumble: the flash of a foil turning in the light.
            ctx.fillStyle = PALETTE[Math.floor(p[o + HUE] + clock * 18 + flip * 3 + SHADES * 4) % SHADES];
            ctx.fillRect(-w / 2, -h / 2, w, h);
        }
        if (!alive) end();
    });
    runner.start();
    return { stop: end, done };
}
