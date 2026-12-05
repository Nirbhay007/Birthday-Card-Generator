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
    // Growth looks (themes.css section 3). Festival: fireworks, snow, diyas.
    // Kids: bubbles and comic pops. All gentle: nothing here is dark or scary.
    newyear: { dust: ['#E8C766', '#FFF1C2', '#FFFFFF'], fireworks: ['#E8C766', '#FFF1C2', '#E9A9A0', '#8FD3F4', '#FFFFFF'] },
    christmas: { snow: true, bokeh: ['#FFD98E', '#FF6B6B', '#86EFAC'] },
    diwali: { embers: ['#FFB020', '#FFCB5C', '#F97316', '#FFF4DE'], diyas: true },
    dino: { bubbles: ['#84CC16', '#F97316', '#FACC15', '#38BDF8'] },
    space: { stars: true, shooting: true, sparkles: ['#FB923C', '#FFFFFF', '#FDE68A'] },
    superhero: { pops: ['#FACC15', '#F87171', '#FFFFFF'] },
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

// Sprites are tiny and few (one per colour/size), so one cache serves every
// variant and the fireworks drawn outside build().
const spriteCache = new Map();
function getSprite(color, size, soft) {
    const key = `${color}|${size}|${soft}`;
    if (!spriteCache.has(key)) spriteCache.set(key, sprite(color, size, soft));
    return spriteCache.get(key);
}

function build(variant, w, h) {
    const area = w * h;
    const scale = Math.max(0.55, Math.min(1.4, area / (1280 * 800)));
    const parts = [];
    const spriteFor = getSprite;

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
    if (variant.snow) {
        const n = Math.round(54 * scale);
        for (let i = 0; i < n; i += 1) parts.push({ kind: 'dot', x: rnd(0, w), y: rnd(0, h), vx: rnd(-5, 5), vy: rnd(18, 46), sway: rnd(8, 22), r: rnd(1, 3.1), img: spriteFor('#FFFFFF', 16, 0.6), a: rnd(0.35, 0.85), ph: rnd(0, 6.28) });
    }
    if (variant.embers) {
        const n = Math.round(34 * scale);
        for (let i = 0; i < n; i += 1) parts.push({ kind: 'dot', x: rnd(0, w), y: rnd(0, h), vx: rnd(-5, 5), vy: rnd(-34, -12), sway: rnd(6, 14), r: rnd(1.2, 3), img: spriteFor(pick(variant.embers), 32, 0.5), a: rnd(0.4, 1), tw: rnd(2.5, 6), ph: rnd(0, 6.28) });
    }
    if (variant.bubbles) {
        const n = Math.round(15 * scale);
        for (let i = 0; i < n; i += 1) parts.push({ kind: 'bubble', x: rnd(0, w), y: rnd(0, h), vx: rnd(-3, 3), vy: rnd(-24, -10), sway: rnd(6, 14), r: rnd(8, 22), color: pick(variant.bubbles), a: rnd(0.35, 0.6), ph: rnd(0, 6.28) });
    }
    if (variant.pops) {
        const n = Math.max(4, Math.round(8 * scale));
        for (let i = 0; i < n; i += 1) parts.push({ kind: 'pop', x: rnd(w * 0.05, w * 0.95), y: rnd(h * 0.08, h * 0.9), r: rnd(14, 34), color: pick(variant.pops), rot: rnd(0, 1), life: rnd(0, 1), rate: rnd(0.35, 0.6) });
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

// A comic "POW" burst: `spikes` points alternating between r and 0.55 r.
function drawBurst(ctx, x, y, r, rot, spikes = 12) {
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i += 1) {
        const a = rot + (i / (spikes * 2)) * Math.PI * 2;
        const rad = i % 2 ? r * 0.55 : r;
        const px = x + Math.cos(a) * rad;
        const py = y + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
    }
    ctx.closePath();
}

/**
 * Ambience({ theme })
 * Mounted for paid cards only. Variants by theme: royal gold dust with an
 * amethyst ribbon, neon spark streaks over scanlines, a two-layer midnight
 * starfield with shooting stars, princess sparkles and petals, sunset bokeh,
 * retro pixel motes, holo/aurora ribbons, and soft gold dust otherwise.
 * Growth looks: New Year fireworks bursts over champagne dust, Christmas
 * snowfall with warm bokeh, Diwali rising embers over a row of flickering
 * diyas, Dino bubbles, Space stars with orange sparkles and shooting stars,
 * Superhero comic bursts that pop in and out.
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
        let bursts = [];
        let nextBurst = rnd(0.5, 1.2);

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

        // Fireworks: a radial burst whose points slow with drag, fall with a
        // little gravity and fade. Two at most, one every 1.6 to 3 s.
        const spawnBurst = (age = 0) => {
            const n = 24 + Math.floor(rnd(0, 10));
            const a = pick(variant.fireworks);
            const b = pick(variant.fireworks);
            const speed = rnd(90, 150);
            const ps = [];
            for (let i = 0; i < n; i += 1) {
                const ang = (i / n) * Math.PI * 2 + rnd(-0.08, 0.08);
                const v = speed * rnd(0.55, 1);
                ps.push({ vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, c: i % 3 === 0 ? b : a });
            }
            bursts.push({ x: rnd(w * 0.15, w * 0.85), y: rnd(h * 0.1, h * 0.45), age, dur: rnd(1.5, 2), ps });
        };
        const drawBursts = (dt) => {
            if (dt > 0) {
                nextBurst -= dt;
                if (nextBurst <= 0 && bursts.length < 2) {
                    spawnBurst();
                    nextBurst = rnd(1.6, 3);
                }
            }
            const DRAG = 2.2;
            for (const bst of bursts) {
                bst.age += dt;
                const k = bst.age / bst.dur;
                if (k >= 1) continue;
                const fade = (1 - k) ** 1.3;
                if (bst.age < 0.14) {
                    ctx.globalAlpha = 0.3 * (1 - bst.age / 0.14);
                    ctx.drawImage(getSprite('#FFFFFF', 64, 0.6), bst.x - 70, bst.y - 70, 140, 140);
                }
                for (const q of bst.ps) {
                    for (let tail = 0; tail < 2; tail += 1) {
                        const tt = Math.max(0, bst.age - tail * 0.07);
                        const travel = (1 - Math.exp(-DRAG * tt)) / DRAG;
                        const px = bst.x + q.vx * travel;
                        const py = bst.y + q.vy * travel + 0.5 * 55 * tt * tt;
                        const d = (tail ? 6 : 11) * (1 - 0.35 * k);
                        ctx.globalAlpha = fade * (tail ? 0.45 : 1);
                        ctx.drawImage(getSprite(q.c, 32, 0.5), px - d / 2, py - d / 2, d, d);
                    }
                }
            }
            ctx.globalAlpha = 1;
            bursts = bursts.filter((bst) => bst.age < bst.dur);
        };

        // Diyas: a row of small clay lamps along the bottom edge, flames
        // flickering out of phase. Drawn only when the screen is tall enough
        // not to crowd the card.
        const drawDiyas = (t) => {
            if (h < 380) return;
            const count = Math.max(3, Math.floor(w / 112));
            const gap = w / count;
            const y = h - 22;
            const glow = getSprite('#FFB020', 64, 0.9);
            for (let i = 0; i < count; i += 1) {
                const x = gap * (i + 0.5);
                const flick = 0.86 + 0.14 * Math.sin(t * 7.3 + i * 1.7) + 0.05 * Math.sin(t * 13.1 + i);
                ctx.globalAlpha = 0.5 * flick;
                ctx.drawImage(glow, x - 46, y - 70, 92, 92);
                ctx.globalAlpha = 0.85;
                ctx.fillStyle = '#7C2D12';
                ctx.beginPath();
                ctx.ellipse(x, y, 14, 6.5, 0, 0, Math.PI);
                ctx.fill();
                ctx.fillStyle = '#B45309';
                ctx.beginPath();
                ctx.ellipse(x, y, 14, 2.6, 0, 0, Math.PI * 2);
                ctx.fill();
                const fh = 13 * flick;
                ctx.fillStyle = '#FFB020';
                ctx.beginPath();
                ctx.moveTo(x, y - 3 - fh);
                ctx.quadraticCurveTo(x + 5.5, y - 3, x, y);
                ctx.quadraticCurveTo(x - 5.5, y - 3, x, y - 3 - fh);
                ctx.fill();
                ctx.fillStyle = '#FFF4DE';
                ctx.beginPath();
                ctx.moveTo(x, y - 2 - fh * 0.55);
                ctx.quadraticCurveTo(x + 2.4, y - 2, x, y);
                ctx.quadraticCurveTo(x - 2.4, y - 2, x, y - 2 - fh * 0.55);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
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
                if (p.kind === 'pop') {
                    p.life += dt * p.rate;
                    if (p.life > 1) {
                        p.life = 0;
                        p.x = rnd(w * 0.05, w * 0.95);
                        p.y = rnd(h * 0.08, h * 0.9);
                        p.r = rnd(14, 34);
                        p.color = pick(variant.pops);
                        p.rot = rnd(0, 1);
                    }
                    const k = p.life;
                    // Pops in with a small overshoot, holds, then fades.
                    const grow = k < 0.22 ? (k / 0.22) * 1.12 : Math.max(1, 1.12 - (k - 0.22) * 0.5);
                    const alpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
                    ctx.globalAlpha = 0.2 * alpha;
                    ctx.fillStyle = p.color;
                    drawBurst(ctx, p.x, p.y, p.r * grow, p.rot);
                    ctx.fill();
                    ctx.globalAlpha = 0.35 * alpha;
                    ctx.strokeStyle = p.color;
                    ctx.lineWidth = 1.5;
                    ctx.stroke();
                    continue;
                }
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                if (p.sway) p.x += Math.sin(t * 0.8 + p.ph) * p.sway * dt;
                if (p.y < -20) { p.y = h + 20; p.x = rnd(0, w); }
                if (p.y > h + 24) { p.y = -20; p.x = rnd(0, w); }
                if (p.x < -24) p.x = w + 20;
                if (p.x > w + 24) p.x = -20;
                const twinkle = p.tw ? 0.55 + 0.45 * Math.sin(t * p.tw + p.ph) : 1;
                ctx.globalAlpha = p.a * twinkle;
                if (p.kind === 'dot') {
                    const d = p.r * 2 * (p.img.width > 64 ? 1 : 3.2);
                    ctx.drawImage(p.img, p.x - d / 2, p.y - d / 2, d, d);
                } else if (p.kind === 'bubble') {
                    ctx.strokeStyle = p.color;
                    ctx.lineWidth = 1.6;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                    ctx.stroke();
                    ctx.fillStyle = '#FFFFFF';
                    ctx.globalAlpha = p.a * 0.8;
                    ctx.beginPath();
                    ctx.arc(p.x - p.r * 0.38, p.y - p.r * 0.38, p.r * 0.18, 0, Math.PI * 2);
                    ctx.fill();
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
            if (variant.fireworks) drawBursts(dt);
            if (variant.diyas) drawDiyas(t);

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
        // Reduced motion: one still frame, mid-twinkle (fireworks: one burst
        // caught mid-air).
        if (reduced && variant.fireworks) spawnBurst(0.6);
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
