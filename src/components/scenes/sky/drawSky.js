/**
 * Canvas 2D drawing for the night-sky scene. Two layers, so a frame is cheap
 * enough for a low-end phone:
 *
 *   base   drawn once per size: the sky, the real stars, planets, the Moon
 *   frame  drawn on top each tick: the name constellation and the twinkle
 *          (a handful of path fills, well under 120 draw calls)
 *
 * All functions draw into a square [0, size] x [0, size] of whatever context
 * they are given, so the same code paints the 440 px card canvas and the
 * 1080 x 1350 image (exportPng.js, translated and scaled by the caller).
 * Pure drawing: no DOM, no timers. The square outside the sky disc is left
 * transparent: the host (the card panel, the poster) provides the night behind it.
 */

import { limbAngle, project } from '@/lib/astronomy/project';
import { PLANET_MAG_LIMIT } from '@/lib/astronomy/sky';
import { starColor } from '@/lib/astronomy/stars';
import { fitLayout, NAME_POP_MS } from './nameStars';
import { drawMoon } from './drawMoon';

export const SKY_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const NIGHT_INK = '#07070f';
export const GOLD = '242, 193, 78';

const TWINKLE_COUNT = 36;
const TAU = 2 * Math.PI;
const PLANET_COLOR = { mercury: '#d6d0c4', venus: '#fff4d2', mars: '#ff9466', jupiter: '#ffe2b3', saturn: '#ecd9a0' };

const clamp01 = (n) => Math.max(0, Math.min(1, n));

/**
 * Where everything lands for a canvas of `size` px.
 * @param {object} sky From computeSky().
 * @param {ReturnType<import('@/lib/astronomy/stars').loadStars>} catalogue
 */
export function layoutSky(sky, catalogue, size) {
    const u = size / 440;
    const cx = size / 2;
    const cy = size / 2;
    const R = size * 0.445;
    const horizon = sky.mode === 'horizon';

    const stars = [];
    const twinkle = [];
    for (let i = 0; i < catalogue.count; i++) {
        const p = project([catalogue.vec[i * 3], catalogue.vec[i * 3 + 1], catalogue.vec[i * 3 + 2]], sky, R);
        if (!p.visible) continue;
        const mag = catalogue.mag[i];
        const [r, g, b] = starColor(catalogue.ci[i]);
        const star = {
            x: cx + p.x,
            y: cy + p.y,
            r: u * (0.45 + 0.42 * (5.2 - mag)),
            a: Math.min(1, 0.35 + (5.2 - mag) * 0.2),
            rgb: `${r}, ${g}, ${b}`,
        };
        stars.push(star);
        if (mag < 3.4 && twinkle.length < TWINKLE_COUNT) {
            const n = twinkle.length;
            twinkle.push({ x: star.x, y: star.y, r: star.r, rgb: star.rgb, phase: n * 2.4, speed: 0.0016 + 0.0012 * ((n * 0.618) % 1) });
        }
    }

    const planets = sky.daylight
        ? []
        : sky.planets
              .filter((pl) => pl.mag <= PLANET_MAG_LIMIT)
              .map((pl) => ({ pl, p: project(pl.vec, sky, R) }))
              .filter(({ p }) => p.visible)
              .map(({ pl, p }) => ({
                  x: cx + p.x,
                  y: cy + p.y,
                  r: u * (1.6 + 0.5 * Math.max(0, Math.min(5, 3 - pl.mag))),
                  label: pl.label,
                  color: PLANET_COLOR[pl.id] || '#fff',
              }));

    const moonPoint = project(sky.moon.vec, sky, R);
    const moon = {
        x: cx + moonPoint.x,
        y: cy + moonPoint.y,
        r: size * (horizon ? 0.052 : 0.07),
        visible: moonPoint.visible,
        fraction: sky.moon.fraction,
        angle: limbAngle(sky),
    };
    const sunPoint = sky.daylight ? project(sky.sun.vec, sky, R) : null;

    return {
        size,
        u,
        cx,
        cy,
        R,
        horizon,
        daylight: sky.daylight,
        stars,
        twinkle: sky.daylight ? [] : twinkle,
        planets,
        moon,
        sun: sunPoint && sunPoint.visible ? { x: cx + sunPoint.x, y: cy + sunPoint.y, r: size * 0.07 } : null,
    };
}

function skyGradient(ctx, geo) {
    const { cx, cy, R, horizon, daylight } = geo;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    if (!horizon) {
        g.addColorStop(0, '#0b1233');
        g.addColorStop(1, '#04050f');
    } else if (daylight) {
        // Lighter than the night, but dark enough for the gold name (3:1).
        g.addColorStop(0, '#1b3563');
        g.addColorStop(0.65, '#2a4f86');
        g.addColorStop(1, '#3b66a0');
    } else {
        g.addColorStop(0, '#04061a');
        g.addColorStop(0.65, '#0a1236');
        g.addColorStop(1, '#17225a');
    }
    return g;
}

function circle(ctx, x, y, r) {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, TAU);
}

/** Planet names beside their dots, nudged to a free spot when two planets are close together or the name is in the way. */
function drawPlanetLabels(ctx, geo) {
    const { u } = geo;
    ctx.font = `${11 * u}px ${SKY_FONT}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(224, 219, 244, 0.85)';
    const taken = geo.planets.map((pl) => ({ x: pl.x - pl.r, y: pl.y - pl.r, w: pl.r * 2, h: pl.r * 2 }));
    if (geo.avoid) taken.push(geo.avoid);
    const h = 12 * u;
    for (const pl of geo.planets) {
        const w = ctx.measureText(pl.label).width;
        const gap = pl.r + 4 * u;
        const spots = [
            { x: pl.x + gap, y: pl.y, align: 'left', left: pl.x + gap },
            { x: pl.x - gap, y: pl.y, align: 'right', left: pl.x - gap - w },
            { x: pl.x, y: pl.y - pl.r - 9 * u, align: 'center', left: pl.x - w / 2 },
            { x: pl.x, y: pl.y + pl.r + 9 * u, align: 'center', left: pl.x - w / 2 },
        ];
        const free = (s) => taken.every((t) => s.left > t.x + t.w || s.left + w < t.x || s.y - h / 2 > t.y + t.h || s.y + h / 2 < t.y);
        const spot = spots.find(free) || spots[0];
        taken.push({ x: spot.left, y: spot.y - h / 2, w, h });
        ctx.textAlign = spot.align;
        ctx.fillText(pl.label, spot.x, spot.y);
    }
}

/** The static layer: everything that does not move. */
export function drawBase(ctx, geo) {
    const { size, u, cx, cy, R, horizon, daylight } = geo;
    ctx.save();
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.clip();
    ctx.fillStyle = skyGradient(ctx, geo);
    ctx.fillRect(0, 0, size, size);

    if (horizon) {
        // Altitude rings at 60 and 30 degrees (stereographic: r = R * tan(zenith distance / 2)).
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.lineWidth = u;
        for (const k of [Math.tan(Math.PI / 12), Math.tan(Math.PI / 6)]) {
            ctx.beginPath();
            ctx.arc(cx, cy, R * k, 0, TAU);
            ctx.stroke();
        }
    }

    // Stars. Daylight hides them behind the sun's glare, so they are ghosts.
    const fade = daylight ? 0.22 : 1;
    for (const s of geo.stars) {
        ctx.fillStyle = `rgba(${s.rgb}, ${s.a * fade})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, TAU);
        ctx.fill();
        if (s.r > 1.6 * u && !daylight) {
            ctx.fillStyle = `rgba(${s.rgb}, 0.14)`;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.r * 2.6, 0, TAU);
            ctx.fill();
        }
    }

    if (geo.sun) {
        const { x, y, r } = geo.sun;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.6);
        g.addColorStop(0, 'rgba(255, 246, 214, 0.95)');
        g.addColorStop(0.3, 'rgba(255, 226, 150, 0.45)');
        g.addColorStop(1, 'rgba(255, 226, 150, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r * 2.6, 0, TAU);
        ctx.fill();
    }

    for (const pl of geo.planets) {
        const glow = ctx.createRadialGradient(pl.x, pl.y, 0, pl.x, pl.y, pl.r * 3);
        glow.addColorStop(0, 'rgba(255, 255, 255, 0.3)');
        glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(pl.x, pl.y, pl.r * 3, 0, TAU);
        ctx.fill();
        ctx.fillStyle = pl.color;
        ctx.beginPath();
        ctx.arc(pl.x, pl.y, pl.r, 0, TAU);
        ctx.fill();
    }
    drawPlanetLabels(ctx, geo);

    if (horizon) {
        // The glow at the horizon.
        const rim = ctx.createRadialGradient(cx, cy, R * 0.8, cx, cy, R);
        rim.addColorStop(0, daylight ? 'rgba(255, 214, 160, 0)' : 'rgba(130, 150, 225, 0)');
        rim.addColorStop(1, daylight ? 'rgba(255, 214, 160, 0.26)' : 'rgba(130, 150, 225, 0.3)');
        ctx.fillStyle = rim;
        ctx.fillRect(0, 0, size, size);
    }
    ctx.restore();

    ctx.strokeStyle = horizon ? 'rgba(200, 210, 255, 0.5)' : 'rgba(200, 210, 255, 0.22)';
    ctx.lineWidth = 1.5 * u;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.stroke();

    const { moon } = geo;
    if (moon.visible) {
        drawMoon(ctx, moon.x, moon.y, moon.r, moon);
    } else {
        // Below the horizon: the phase in a corner, so the card still shows it.
        const r = size * 0.04;
        const x = size * 0.875;
        const y = size * 0.86;
        drawMoon(ctx, x, y, r, { fraction: moon.fraction, angle: moon.angle });
        ctx.font = `${11 * u}px ${SKY_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#C9C2E6';
        ctx.fillText('The moon had set', x, y + r + 6 * u);
    }

    if (horizon) {
        ctx.font = `600 ${13 * u}px ${SKY_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#C9C2E6';
        const gap = 11 * u;
        ctx.fillText('N', cx, cy - R - gap);
        ctx.fillText('S', cx, cy + R + gap);
        // Looking up at the sky, east is on the left.
        ctx.fillText('E', cx - R - gap, cy);
        ctx.fillText('W', cx + R + gap, cy);
    }
    ctx.restore();
}

// ---- The name ---------------------------------------------------------------

function distanceToRect(px, py, rect) {
    const dx = Math.max(rect.x - px, 0, px - (rect.x + rect.w));
    const dy = Math.max(rect.y - py, 0, py - (rect.y + rect.h));
    return Math.hypot(dx, dy);
}

/**
 * Put the name constellation on the sky: a band at 38% of the height, or 62%
 * if the Moon is in the way (then 26% / 74%, with a narrower name that stays
 * inside the disc). Call it before drawBase: it records the name's box in
 * geo.avoid so planet labels keep clear of it.
 * @param {ReturnType<typeof layoutSky>} geo
 * @param {import('./nameStars').layout} layout From layoutName().
 * @param {{ stepMs: number, totalMs: number }} timing From nameTiming().
 */
export function placeName(geo, layout, timing) {
    const { size, cx, cy, R, moon } = geo;
    const maxHeight = size * (layout.rows > 1 ? 0.27 : 0.16);
    const maxRowHeight = size * 0.125;
    const clearance = moon.r * (geo.horizon ? 1.6 : 1.4);

    let best = null;
    for (const fractions of [[0.38, 0.62], [0.26, 0.74]]) {
        for (const f of fractions) {
            const bandY = f * size;
            // The widest the box may be while its far corners stay inside the disc.
            const farDy = Math.abs(bandY - cy) + maxHeight / 2;
            const chord = 1.84 * Math.sqrt(Math.max(0, R * R - farDy * farDy));
            const fit = fitLayout(layout, { cx, cy: bandY, maxWidth: Math.min(size * 0.66, chord), maxHeight, maxRowHeight });
            const rect = { x: cx - (layout.width * fit.scale) / 2, y: bandY - (layout.height * fit.scale) / 2, w: layout.width * fit.scale, h: layout.height * fit.scale };
            const gap = moon.visible ? distanceToRect(moon.x, moon.y, rect) - clearance : 1;
            if (gap >= 0) {
                geo.avoid = rect;
                return { ...fit, rect, links: layout.links, timing };
            }
            if (!best || gap > best.gap) best = { gap, fit, rect };
        }
    }
    geo.avoid = best.rect;
    return { ...best.fit, rect: best.rect, links: layout.links, timing };
}

/**
 * The name at `elapsedMs` into its animation (Infinity = finished): a soft
 * scrim, then gold stars in stroke order with their lines growing after them.
 * Two stroke calls and two fills for everything lit, plus the few stars still
 * swelling.
 */
export function drawName(ctx, geo, name, elapsedMs) {
    const { u } = geo;
    const { stars, links, timing, rect } = name;
    const { stepMs, totalMs } = timing;
    const n = stars.length;
    const done = elapsedMs === Infinity;
    const started = done ? n : Math.min(n, Math.floor(elapsedMs / stepMs) + 1);
    if (started <= 0) return;

    // Quiet the real stars behind the letters, growing with the name.
    const scrim = done ? 1 : clamp01(elapsedMs / Math.max(1, totalMs - NAME_POP_MS));
    const mx = rect.x + rect.w / 2;
    const my = rect.y + rect.h / 2;
    const radius = Math.max(rect.w, rect.h * 1.8) * 0.62;
    ctx.save();
    ctx.translate(mx, my);
    ctx.scale(1, rect.h / Math.max(1, rect.w) * 1.7);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
    g.addColorStop(0, `rgba(4, 6, 18, ${0.42 * scrim})`);
    g.addColorStop(0.7, `rgba(4, 6, 18, ${0.3 * scrim})`);
    g.addColorStop(1, 'rgba(4, 6, 18, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const [a, b] of links) {
        const grown = done ? 1 : clamp01((elapsedMs - b * stepMs) / NAME_POP_MS);
        if (grown <= 0) continue;
        const A = stars[a];
        const B = stars[b];
        ctx.moveTo(A.x, A.y);
        ctx.lineTo(A.x + (B.x - A.x) * grown, A.y + (B.y - A.y) * grown);
    }
    ctx.strokeStyle = `rgba(${GOLD}, 0.26)`;
    ctx.lineWidth = 5 * u;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 220, 130, 0.95)';
    ctx.lineWidth = 1.5 * u;
    ctx.stroke();

    const steady = done ? n : Math.max(0, Math.min(n, Math.floor((elapsedMs - NAME_POP_MS) / stepMs) + 1));
    ctx.beginPath();
    for (let i = 0; i < steady; i++) circle(ctx, stars[i].x, stars[i].y, 5.5 * u);
    ctx.fillStyle = `rgba(${GOLD}, 0.28)`;
    ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < steady; i++) circle(ctx, stars[i].x, stars[i].y, 2.1 * u);
    ctx.fillStyle = '#ffe7a3';
    ctx.fill();

    for (let i = steady; i < started; i++) {
        const p = clamp01((elapsedMs - i * stepMs) / NAME_POP_MS);
        const flare = 1 + (1 - p) * 1.6;
        ctx.fillStyle = `rgba(${GOLD}, ${0.3 * p})`;
        ctx.beginPath();
        ctx.arc(stars[i].x, stars[i].y, 5.5 * u * flare, 0, TAU);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 231, 163, ${p})`;
        ctx.beginPath();
        ctx.arc(stars[i].x, stars[i].y, 2.1 * u * (0.5 + 0.5 * p), 0, TAU);
        ctx.fill();
    }
    ctx.restore();
}

/** A soft shimmer on the brightest stars (at most 36 fills). */
export function drawTwinkle(ctx, geo, tMs) {
    for (const s of geo.twinkle) {
        const k = 0.5 + 0.5 * Math.sin(tMs * s.speed + s.phase);
        ctx.fillStyle = `rgba(${s.rgb}, ${0.12 + 0.45 * k})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * (1.2 + 0.9 * k), 0, TAU);
        ctx.fill();
    }
}
