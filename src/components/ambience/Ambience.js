'use client';

import { useEffect, useRef, useState } from 'react';
import { getDeviceTier, prefersReducedMotion } from '@/lib/motion';

export const AMBIENCE_PAUSE_EVENT = 'bgen:ambience_pause';

/*
 * Ambience: the living background of a paid card.
 *
 * One position:fixed, viewport-sized canvas (DPR ≤ 1.5). Particles are
 * drawn from pre-rendered sprites (no per-frame gradients or shadowBlur).
 * Paused when the tab is hidden, when the canvas is not intersecting, and
 * while a full-screen overlay (film, lightbox) asks for it via
 * 'bgen:ambience_pause'. Not rendered at all on the low device tier.
 * Reduced motion: a single static frame.
 */

const GOLD = ['#F5C518', '#FFE58A', '#FFF4D6'];
// Gold that still reads on light looks (ivory, pink, white backgrounds).
const GOLD_ON_LIGHT = ['#D9A520', '#C8962B', '#F2C14E'];

const VARIANTS = {
    royal: { dust: GOLD, ribbons: [{ color: [147, 51, 234], alpha: 0.11, width: 70, speed: 0.12, y: 0.62, amp: 46 }] },
    neon: { sparks: ['#00F2FE', '#FF0080', '#7DF9FF'], scanlines: true },
    midnight: { stars: true, shooting: true },
    princess: { sparkles: ['#F472B6', '#F9A8D4', '#E0B04A'], petals: ['#F9A8D4', '#FBCFE8', '#F472B6'] },
    sunset: { bokeh: ['#FF9052', '#FEB47B', '#C471ED', '#FF7E5F'] },
    retro: { pixels: ['#39FF14', '#FFE600', '#FF0055', '#00E5FF'] },
    holo: {
        dust: ['#E0F2FE', '#C4B5FD'],
        ribbons: [
            { color: [125, 211, 252], alpha: 0.1, width: 56, speed: 0.22, y: 0.24, amp: 34 },
            { color: [167, 139, 250], alpha: 0.09, width: 44, speed: 0.17, y: 0.5, amp: 42 },
            { color: [244, 114, 182], alpha: 0.07, width: 36, speed: 0.27, y: 0.76, amp: 30 },
        ],
    },
    aurora: {
        ribbons: [
            { color: [52, 211, 153], alpha: 0.16, width: 64, speed: 0.16, y: 0.2, amp: 38 },
            { color: [14, 165, 233], alpha: 0.12, width: 50, speed: 0.21, y: 0.42, amp: 44 },
            { color: [5, 150, 105], alpha: 0.09, width: 40, speed: 0.13, y: 0.66, amp: 30 },
        ],
    },
    gold: { dust: GOLD_ON_LIGHT },
};

export function ambienceVariant(theme) {
    if (VARIANTS[theme] && theme !== 'gold') return VARIANTS[theme];
    return VARIANTS.gold; // elegant / fun / unicorn / minimal when paid
}

function sprite(color, size, soft = 0.55) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const r = size / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, color);
    grad.addColorStop(soft * 0.45, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(r, r, r, 0, Math.PI * 2);
    g.fill();
    return c;
}

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

function build(variant, w, h) {
    const area = w * h;
    const scale = Math.max(0.55, Math.min(1.4, area / (1280 * 800)));
    const parts = [];
    const sprites = {};
    const spriteFor = (color, size, soft) => {
        const key = `${color}|${size}|${soft}`;
        if (!sprites[key]) sprites[key] = sprite(color, size, soft);
        return sprites[key];
    };

    if (variant.dust) {
        const n = Math.round(46 * scale);
        for (let i = 0; i < n; i += 1) {
            const s = rnd(1.2, 3.2);
            parts.push({ kind: 'dot', x: rnd(0, w), y: rnd(0, h), vx: rnd(-4, 4), vy: rnd(-14, -4), r: s, img: spriteFor(pick(variant.dust), 32, 0.5), a: rnd(0.35, 0.9), tw: rnd(0.6, 1.8), ph: rnd(0, 6.28) });
        }
    }
    if (variant.stars) {
        const far = Math.round(90 * scale);
        const near = Math.round(26 * scale);
        for (let i = 0; i < far; i += 1) parts.push({ kind: 'dot', x: rnd(0, w), y: rnd(0, h), vx: -1.2, vy: 0, r: rnd(0.5, 1.2), img: spriteFor('#FFFFFF', 16, 0.6), a: rnd(0.25, 0.7), tw: rnd(0.4, 1.2), ph: rnd(0, 6.28) });
        for (let i = 0; i < near; i += 1) parts.push({ kind: 'dot', x: rnd(0, w), y: rnd(0, h), vx: -3.2, vy: 0, r: rnd(1.4, 2.6), img: spriteFor(pick(['#FFFFFF', '#C7D2FE', '#E9D5FF']), 32, 0.45), a: rnd(0.5, 0.95), tw: rnd(0.8, 1.8), ph: rnd(0, 6.28) });
    }
    if (variant.sparks) {
        const n = Math.round(22 * scale);
        for (let i = 0; i < n; i += 1) parts.push({ kind: 'spark', x: rnd(0, w), y: rnd(0, h), vx: rnd(30, 70), vy: rnd(-80, -40), len: rnd(10, 26), color: pick(variant.sparks), a: rnd(0.35, 0.8), life: rnd(0, 1), rate: rnd(0.25, 0.6) });
    }
    if (variant.sparkles) {
        const n = Math.round(26 * scale);
        for (let i = 0; i < n; i += 1) parts.push({ kind: 'sparkle', x: rnd(0, w), y: rnd(0, h), vx: 0, vy: rnd(-6, -2), r: rnd(2.5, 5.5), color: pick(variant.sparkles), a: rnd(0.5, 1), tw: rnd(0.8, 2), ph: rnd(0, 6.28) });
    }
    if (variant.petals) {
        const n = Math.round(14 * scale);
        for (let i = 0; i < n; i += 1) parts.push({ kind: 'petal', x: rnd(0, w), y: rnd(0, h), vx: rnd(6, 18), vy: rnd(14, 30), r: rnd(5, 9), color: pick(variant.petals), a: rnd(0.45, 0.8), rot: rnd(0, 6.28), vr: rnd(-1.2, 1.2), ph: rnd(0, 6.28) });
    }
    if (variant.bokeh) {
        const n = Math.round(16 * scale);
        for (let i = 0; i < n; i += 1) {
            const size = Math.round(rnd(60, 150));
            parts.push({ kind: 'dot', x: rnd(0, w), y: rnd(0, h), vx: rnd(-5, 5), vy: rnd(-9, -3), r: size / 2, img: spriteFor(pick(variant.bokeh), 128, 0.9), a: rnd(0.1, 0.26), tw: rnd(0.2, 0.5), ph: rnd(0, 6.28) });
        }
    }
    if (variant.pixels) {
        const n = Math.round(34 * scale);
        for (let i = 0; i < n; i += 1) parts.push({ kind: 'pixel', x: rnd(0, w), y: rnd(0, h), vx: 0, vy: rnd(-18, -6), r: Math.round(rnd(2, 5)), color: pick(variant.pixels), a: rnd(0.4, 0.9), tw: rnd(1, 3), ph: rnd(0, 6.28) });
    }
    return parts;
}

function drawSparkle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.quadraticCurveTo(x, y, x, y + r);
    ctx.quadraticCurveTo(x, y, x - r, y);
    ctx.quadraticCurveTo(x, y, x, y - r);
    ctx.fill();
}

/**
 * Ambience({ theme })
 * Mounted for paid cards only. Variants by theme: royal gold dust with an
 * amethyst ribbon, neon spark streaks over scanlines, a two-layer midnight
 * starfield with shooting stars, princess sparkles and petals, sunset bokeh,
 * retro pixel motes, holo/aurora ribbons, and soft gold dust otherwise.
 */
export default function Ambience({ theme = 'royal' }) {
    const canvasRef = useRef(null);
    const [tier] = useState(() => getDeviceTier());
    const variant = ambienceVariant(theme);

    useEffect(() => {
        if (tier === 'low') return undefined;
        const canvas = canvasRef.current;
        const ctx = canvas?.getContext('2d');
        if (!canvas || !ctx) return undefined;

        const reduced = prefersReducedMotion();
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        let w = 0;
        let h = 0;
        let parts = [];
        let raf = 0;
        let last = 0;
        let time = 0;
        let visible = true;
        let paused = 0;
        let running = false;
        let nextShot = rnd(7, 11);
        let shot = null;

        const size = () => {
            const nw = window.innerWidth;
            const nh = window.innerHeight;
            // Ignore small height changes (mobile URL bar) to avoid re-allocating.
            if (Math.abs(nw - w) < 1 && Math.abs(nh - h) < 120 && parts.length) return false;
            w = nw;
            h = nh;
            canvas.width = Math.max(1, Math.round(w * dpr));
            canvas.height = Math.max(1, Math.round(h * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            parts = build(variant, w, h);
            return true;
        };

        // Ribbons are drawn as three nested strokes (wide + faint → narrow +
        // brighter) so their edges fall off softly instead of reading as a band.
        const LAYERS = [[1, 0.28], [0.62, 0.42], [0.28, 0.6]];
        const drawRibbons = (t) => {
            if (!variant.ribbons) return;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            for (const rb of variant.ribbons) {
                const baseY = h * rb.y;
                ctx.beginPath();
                for (let x = -40; x <= w + 40; x += 36) {
                    const y = baseY + Math.sin(x * 0.0042 + t * rb.speed * 2.2) * rb.amp + Math.sin(x * 0.0011 - t * rb.speed) * rb.amp * 0.6;
                    if (x === -40) ctx.moveTo(x, y);
                    else ctx.lineTo(x, y);
                }
                const a = rb.alpha * (0.8 + 0.2 * Math.sin(t * 0.5 + rb.y * 9));
                for (const [wk, ak] of LAYERS) {
                    ctx.strokeStyle = `rgba(${rb.color[0]},${rb.color[1]},${rb.color[2]},${(a * ak).toFixed(3)})`;
                    ctx.lineWidth = rb.width * wk;
                    ctx.stroke();
                }
            }
        };

        const step = (dt, t) => {
            ctx.clearRect(0, 0, w, h);
            drawRibbons(t);
            for (const p of parts) {
                if (p.kind === 'spark') {
                    p.life += dt * p.rate;
                    p.x += p.vx * dt;
                    p.y += p.vy * dt;
                    if (p.life > 1 || p.y < -30 || p.x > w + 30) {
                        p.life = 0;
                        p.x = rnd(-20, w * 0.8);
                        p.y = rnd(h * 0.3, h + 20);
                    }
                    const fade = Math.sin(Math.min(1, p.life) * Math.PI);
                    const k = p.len / Math.hypot(p.vx, p.vy);
                    ctx.strokeStyle = p.color;
                    ctx.globalAlpha = p.a * fade;
                    ctx.lineWidth = 1.6;
                    ctx.beginPath();
                    ctx.moveTo(p.x, p.y);
                    ctx.lineTo(p.x - p.vx * k, p.y - p.vy * k);
                    ctx.stroke();
                    continue;
                }
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                if (p.y < -20) { p.y = h + 20; p.x = rnd(0, w); }
                if (p.y > h + 24) { p.y = -20; p.x = rnd(0, w); }
                if (p.x < -24) p.x = w + 20;
                if (p.x > w + 24) p.x = -20;
                const twinkle = p.tw ? 0.55 + 0.45 * Math.sin(t * p.tw + p.ph) : 1;
                ctx.globalAlpha = p.a * twinkle;
                if (p.kind === 'dot') {
                    const d = p.r * 2 * (p.img.width > 64 ? 1 : 3.2);
                    ctx.drawImage(p.img, p.x - d / 2, p.y - d / 2, d, d);
                } else if (p.kind === 'pixel') {
                    ctx.fillStyle = p.color;
                    ctx.globalAlpha = p.a * (Math.sin(t * p.tw + p.ph) > -0.2 ? 1 : 0.15);
                    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.r, p.r);
                } else if (p.kind === 'sparkle') {
                    ctx.fillStyle = p.color;
                    drawSparkle(ctx, p.x, p.y, p.r * (0.6 + 0.4 * twinkle));
                } else if (p.kind === 'petal') {
                    p.rot += p.vr * dt;
                    p.x += Math.sin(t * 0.8 + p.ph) * 0.3;
                    ctx.fillStyle = p.color;
                    ctx.save();
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.rot);
                    ctx.beginPath();
                    ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                }
            }
            ctx.globalAlpha = 1;

            if (variant.shooting) {
                if (!shot && t > nextShot) {
                    shot = { x: rnd(w * 0.2, w * 0.95), y: rnd(0, h * 0.35), age: 0, dur: 0.9, dx: -rnd(380, 520), dy: rnd(150, 220) };
                    nextShot = t + rnd(7, 11);
                }
                if (shot) {
                    shot.age += dt;
                    const k = shot.age / shot.dur;
                    if (k >= 1) shot = null;
                    else {
                        const x = shot.x + shot.dx * k;
                        const y = shot.y + shot.dy * k;
                        const tail = 0.18;
                        const grad = ctx.createLinearGradient(x, y, x - shot.dx * tail, y - shot.dy * tail);
                        const a = Math.sin(k * Math.PI);
                        grad.addColorStop(0, `rgba(255,255,255,${(0.9 * a).toFixed(3)})`);
                        grad.addColorStop(1, 'rgba(255,255,255,0)');
                        ctx.strokeStyle = grad;
                        ctx.lineWidth = 1.8;
                        ctx.beginPath();
                        ctx.moveTo(x, y);
                        ctx.lineTo(x - shot.dx * tail, y - shot.dy * tail);
                        ctx.stroke();
                    }
                }
            }
        };

        const frame = (now) => {
            if (!running) return;
            const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
            last = now;
            time += dt;
            step(dt, time);
            raf = window.requestAnimationFrame(frame);
        };
        const start = () => {
            if (running || reduced || !visible || paused > 0 || document.hidden) return;
            running = true;
            last = 0;
            raf = window.requestAnimationFrame(frame);
        };
        const stop = () => {
            running = false;
            window.cancelAnimationFrame(raf);
        };

        size();
        // Reduced motion: one still frame, mid-twinkle.
        step(0, 2.4);
        start();

        let resizeTimer = 0;
        const onResize = () => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(() => {
                if (size()) step(0, time || 2.4);
            }, 150);
        };
        const onVisibility = () => (document.hidden ? stop() : start());
        const onPause = (e) => {
            paused = Math.max(0, paused + (e?.detail?.on ? 1 : -1));
            if (paused > 0) stop();
            else start();
        };
        let io = null;
        if (typeof IntersectionObserver === 'function') {
            io = new IntersectionObserver((entries) => {
                visible = entries.some((en) => en.isIntersecting);
                if (visible) start();
                else stop();
            });
            io.observe(canvas);
        }

        window.addEventListener('resize', onResize);
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener(AMBIENCE_PAUSE_EVENT, onPause);
        return () => {
            stop();
            io?.disconnect();
            window.clearTimeout(resizeTimer);
            window.removeEventListener('resize', onResize);
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener(AMBIENCE_PAUSE_EVENT, onPause);
        };
    }, [tier, variant]);

    if (tier === 'low') return null;

    return (
        <div className="bgc-fade-in pointer-events-none fixed inset-0 z-0" aria-hidden="true">
            {variant.scanlines ? <div className="bgc-scanlines absolute inset-0" /> : null}
            <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" data-ambience={theme} />
        </div>
    );
}
