/**
 * Small motion helpers shared by the openings (editions). No GSAP, three.js
 * or Lottie on the card route: WAAPI + rAF + CSS 3D do the job.
 *
 *   tween(el, keyframes, opts)      WAAPI wrapper, falls back to the last keyframe
 *   springEasing({duration,bounce}) a CSS linear() easing sampled from a spring
 *   spring({from,to,...})           numeric rAF spring for values CSS cannot animate
 *   loop(tick, opts)                rAF loop that pauses hidden/offscreen and reports slow frames
 *   samplePath(path, n)             SVG path or polyline -> evenly spaced points + angles
 *   probeFrames(n)                  median frame time, ms (capability.js drops full to lite)
 *   overlayCanvas(opts)             a fixed, click-through canvas that outlives the gate
 *   anchorOrigin(name)              0-1 viewport origin of [data-ed-anchor="name"]
 *   sameOriginImage(url, w)         a CORS-safe /_next/image URL for canvas reads
 *
 * Pure of React and of `@/` imports so a Node test can import it; every DOM
 * access is guarded.
 */

import { prefersReducedMotion } from '../reducedMotion.js';

export { prefersReducedMotion };

export const CSS_EASE = {
    out: 'cubic-bezier(0.16, 1, 0.3, 1)',
    inOut: 'cubic-bezier(0.65, 0, 0.35, 1)',
    in: 'cubic-bezier(0.5, 0, 0.75, 0)',
    // The one that overshoots: celebration moments only.
    back: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
};

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;

/** A tiny seeded RNG (mulberry32): the same card always scatters the same way. */
export function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** FNV-1a: a string to a 32-bit seed. */
export function hashSeed(text) {
    let h = 0x811c9dc5;
    const s = String(text ?? '');
    for (let i = 0; i < s.length; i += 1) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

// ── WAAPI ─────────────────────────────────────────────────────────────────

const NON_STYLE_KEYS = new Set(['offset', 'easing', 'composite']);

/**
 * tween(el, keyframes, { duration, easing, delay, fill, iterations })
 * → { animation, finished, cancel(), finish() }
 *
 * `finished` resolves when the animation ends or is cancelled and never
 * rejects, so `await tween(...).finished` is safe in a cleanup race. Without
 * Element.animate the last keyframe is applied at once.
 */
export function tween(el, keyframes, { duration = 400, easing = CSS_EASE.out, delay = 0, fill = 'forwards', iterations = 1 } = {}) {
    if (!el || typeof el.animate !== 'function') {
        const last = keyframes[keyframes.length - 1] || {};
        if (el?.style) {
            for (const [key, value] of Object.entries(last)) {
                if (!NON_STYLE_KEYS.has(key)) el.style[key] = value;
            }
        }
        return { animation: null, finished: Promise.resolve(), cancel() { }, finish() { } };
    }
    let animation;
    try {
        animation = el.animate(keyframes, { duration, easing, delay, fill, iterations });
    } catch {
        return { animation: null, finished: Promise.resolve(), cancel() { }, finish() { } };
    }
    const finished = new Promise((resolve) => {
        animation.addEventListener('finish', () => resolve());
        animation.addEventListener('cancel', () => resolve());
    });
    return {
        animation,
        finished,
        cancel() { try { animation.cancel(); } catch { } },
        finish() { try { animation.finish(); } catch { } },
    };
}

// ── Springs ───────────────────────────────────────────────────────────────

const SPRING_STEP = 1 / 240;

/**
 * Samples (0 → 1) of a damped spring, one per `sampleMs`, until it settles.
 * stiffness and damping come from a perceptual duration and bounce, the way
 * design tools describe a spring: k = (2π/d)², c = 4π(1−bounce)/d.
 * Pure: the Node test checks it settles on 1.
 */
export function springSamples({ duration = 0.7, bounce = 0.25, sampleMs = 16, maxMs = 2000 } = {}) {
    const d = Math.max(0.1, duration);
    const stiffness = (2 * Math.PI / d) ** 2;
    const damping = (4 * Math.PI * (1 - clamp(bounce, 0, 0.9))) / d;
    const values = [0];
    let x = 0;
    let v = 0;
    let t = 0;
    let nextSample = sampleMs / 1000;
    let settledFor = 0;
    while (t < maxMs / 1000) {
        const a = -stiffness * (x - 1) - damping * v;
        v += a * SPRING_STEP;
        x += v * SPRING_STEP;
        t += SPRING_STEP;
        if (t + 1e-9 >= nextSample) {
            values.push(x);
            nextSample += sampleMs / 1000;
            settledFor = Math.abs(x - 1) < 0.002 && Math.abs(v) < 0.05 ? settledFor + 1 : 0;
            if (settledFor >= 2) break;
        }
    }
    values[values.length - 1] = 1;
    return { values, duration: values.length * sampleMs };
}

/**
 * springEasing({ duration, bounce }) → { easing, duration } for WAAPI: the
 * spring as a CSS linear() easing (compositor-thread, no per-frame JS).
 * Browsers without linear() get an overshooting cubic-bezier of the same length.
 */
export function springEasing({ duration = 0.7, bounce = 0.25 } = {}) {
    const supported = typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
        && CSS.supports('animation-timing-function', 'linear(0, 1)');
    if (!supported) return { easing: CSS_EASE.back, duration: Math.round(duration * 1000) };
    const { values, duration: ms } = springSamples({ duration, bounce });
    const points = values.map((v) => Number(v.toFixed(3)));
    return { easing: `linear(${points.join(', ')})`, duration: ms };
}

/**
 * spring({ from, to, velocity, stiffness, damping, mass, onUpdate, onDone })
 * → { stop(), finished } for values CSS cannot animate (a canvas uniform).
 * Fixed 1/240 s sub-steps, so it behaves the same at 30 and 120 fps.
 */
export function spring({ from = 0, to = 1, velocity = 0, stiffness = 170, damping = 18, mass = 1, restDelta = 0.001, restSpeed = 0.01, onUpdate, onDone } = {}) {
    let x = from;
    let v = velocity;
    let raf = 0;
    let last = 0;
    let stopped = false;
    let resolveFinished;
    const finished = new Promise((resolve) => { resolveFinished = resolve; });
    const end = (completed) => {
        if (stopped) return;
        stopped = true;
        if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
        if (completed) onDone?.();
        resolveFinished();
    };
    const frame = (now) => {
        raf = 0;
        if (stopped) return;
        const dt = last ? Math.min((now - last) / 1000, 0.1) : 1 / 60;
        last = now;
        let remaining = dt;
        while (remaining > 1e-9) {
            const h = Math.min(SPRING_STEP, remaining);
            v += ((-stiffness * (x - to) - damping * v) / mass) * h;
            x += v * h;
            remaining -= h;
        }
        if (Math.abs(x - to) < restDelta && Math.abs(v) < restSpeed) {
            onUpdate?.(to);
            end(true);
            return;
        }
        onUpdate?.(x);
        raf = requestAnimationFrame(frame);
    };
    if (typeof requestAnimationFrame !== 'function') {
        onUpdate?.(to);
        end(true);
    } else {
        raf = requestAnimationFrame(frame);
    }
    return { stop: () => end(false), finished };
}

// ── Frame loop and probe ──────────────────────────────────────────────────

/**
 * loop(tick, { el, onSlow, slowMs, slowFor }) → { start(), stop() }
 *
 * tick(dtSeconds, nowSeconds). Pauses while the tab is hidden and, when `el`
 * is given, while it is offscreen (IntersectionObserver). `onSlow` fires once
 * after frames slower than `slowMs` (34 ms, i.e. under 30 fps) add up to
 * `slowFor` (1000 ms): the caller drops to lite. dt is capped at 100 ms so a
 * resumed tab does not jump.
 */
export function loop(tick, { el = null, onSlow = null, slowMs = 34, slowFor = 1000 } = {}) {
    let raf = 0;
    let last = 0;
    let running = false;
    let onscreen = true;
    let slow = 0;
    let slowCb = onSlow;
    let observer = null;

    const hidden = () => typeof document !== 'undefined' && document.hidden;
    const schedule = () => {
        if (raf || !running || !onscreen || hidden() || typeof requestAnimationFrame !== 'function') return;
        raf = requestAnimationFrame(step);
    };
    function step(now) {
        raf = 0;
        if (!running) return;
        const dt = last ? Math.min(now - last, 100) : 16.7;
        last = now;
        if (dt > slowMs) {
            slow += dt;
            if (slowCb && slow >= slowFor) {
                const cb = slowCb;
                slowCb = null;
                cb();
            }
        } else {
            slow = Math.max(0, slow - dt);
        }
        tick(dt / 1000, now / 1000);
        schedule();
    }
    const onVisibility = () => {
        if (hidden()) {
            if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
            raf = 0;
        } else {
            last = 0;
            schedule();
        }
    };
    return {
        start() {
            if (running) return;
            running = true;
            last = 0;
            if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
            if (el && typeof IntersectionObserver === 'function') {
                observer = new IntersectionObserver((entries) => {
                    onscreen = entries[entries.length - 1].isIntersecting;
                    if (onscreen) { last = 0; schedule(); }
                });
                observer.observe(el);
            }
            schedule();
        },
        stop() {
            running = false;
            if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
            raf = 0;
            if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
            observer?.disconnect();
            observer = null;
        },
    };
}

/**
 * probeFrames(count = 45, { warmup = 4 }) → Promise<median frame ms>.
 * The first frames after hydration are always slow, so `warmup` are dropped.
 * Resolves 16 (fine) when there is no rAF or the tab is hidden.
 */
export function probeFrames(count = 45, { warmup = 4 } = {}) {
    return new Promise((resolve) => {
        if (typeof requestAnimationFrame !== 'function' || (typeof document !== 'undefined' && document.hidden)) {
            resolve(16);
            return;
        }
        const deltas = [];
        let last = 0;
        let seen = 0;
        const frame = (now) => {
            if (typeof document !== 'undefined' && document.hidden) {
                resolve(16);
                return;
            }
            if (last) {
                seen += 1;
                if (seen > warmup) deltas.push(now - last);
            }
            last = now;
            if (deltas.length >= count) {
                deltas.sort((a, b) => a - b);
                resolve(deltas[Math.floor(deltas.length / 2)]);
                return;
            }
            requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
    });
}

// ── Paths ─────────────────────────────────────────────────────────────────

function resamplePolyline(points, count) {
    const segs = [];
    let total = 0;
    for (let i = 1; i < points.length; i += 1) {
        const [x0, y0] = points[i - 1];
        const [x1, y1] = points[i];
        const len = Math.hypot(x1 - x0, y1 - y0);
        segs.push({ x0, y0, x1, y1, len, start: total });
        total += len;
    }
    if (!segs.length) return [];
    const out = [];
    let s = 0;
    for (let i = 0; i < count; i += 1) {
        const t = i / (count - 1);
        const dist = t * total;
        while (s < segs.length - 1 && dist > segs[s].start + segs[s].len) s += 1;
        const seg = segs[s];
        const u = seg.len ? clamp((dist - seg.start) / seg.len, 0, 1) : 0;
        out.push({
            x: lerp(seg.x0, seg.x1, u),
            y: lerp(seg.y0, seg.y1, u),
            angle: Math.atan2(seg.y1 - seg.y0, seg.x1 - seg.x0),
            t,
        });
    }
    return out;
}

/**
 * samplePath(pathOrPoints, count = 64) → [{ x, y, angle (rad), t }]
 * Accepts an SVGGeometryElement (getPointAtLength) or [[x, y], ...] (resampled
 * by arc length). `angle` is the direction of travel, for pointing a plane.
 */
export function samplePath(path, count = 64) {
    const n = Math.max(2, Math.floor(count));
    if (Array.isArray(path)) return resamplePolyline(path, n);
    if (!path || typeof path.getTotalLength !== 'function') return [];
    const total = path.getTotalLength();
    const out = [];
    for (let i = 0; i < n; i += 1) {
        const t = i / (n - 1);
        const at = total * t;
        const p = path.getPointAtLength(at);
        const behind = path.getPointAtLength(Math.max(0, at - 0.5));
        const ahead = path.getPointAtLength(Math.min(total, at + 0.5));
        out.push({ x: p.x, y: p.y, angle: Math.atan2(ahead.y - behind.y, ahead.x - behind.x), t });
    }
    return out;
}

// ── DOM helpers ───────────────────────────────────────────────────────────

/**
 * A fixed full-viewport canvas appended to <body>, so an effect started at
 * the gate keeps running after React unmounts the gate. Click-through and
 * aria-hidden. destroy() removes it.
 */
export function overlayCanvas({ maxDpr = 2, zIndex = 80 } = {}) {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.className = 'ed-canvas';
    Object.assign(canvas.style, {
        position: 'fixed',
        inset: '0',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: String(zIndex),
    });
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, maxDpr));
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    document.body.appendChild(canvas);
    return { canvas, ctx, width, height, dpr, destroy: () => canvas.remove() };
}

/**
 * The centre of [data-ed-anchor="hero" | "message" | "cake"] as a 0-1
 * viewport origin (canvas-confetti style), clamped. null when absent or not laid out.
 */
export function anchorOrigin(name) {
    if (typeof document === 'undefined') return null;
    const el = document.querySelector(`[data-ed-anchor="${name}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    const clampEdge = (v) => clamp(v, 0.05, 0.95);
    return {
        x: clampEdge((r.left + r.width / 2) / (window.innerWidth || 1)),
        y: clampEdge((r.top + r.height / 2) / (window.innerHeight || 1)),
    };
}

/**
 * A card photo as a URL a canvas may read. R2's public host sends no CORS
 * headers; Next's image route fetches a cross-origin photo server side and
 * re-serves it from our origin (KeepsakeCard does the same). Relative, blob:,
 * data: and same-origin URLs are already readable and pass through.
 */
export function sameOriginImage(url, width = 384) {
    if (typeof url !== 'string' || !url) return '';
    if (!/^https?:\/\//i.test(url)) return url;
    try {
        if (typeof window !== 'undefined' && new URL(url).origin === window.location.origin) return url;
    } catch { }
    return `/_next/image?url=${encodeURIComponent(url)}&w=${width}&q=75`;
}
