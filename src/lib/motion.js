/**
 * Motion system: constants mirrored from globals.css (--ease-*, --dur-*) and
 * the Tailwind ease-* / duration-* utilities, plus small client helpers.
 *
 * No React and no static heavy imports: canvas-confetti is loaded lazily
 * inside celebrate(), so this module is safe on the homepage first load and
 * in server code (every browser API is guarded).
 */

import { prefersReducedMotion } from './reducedMotion';

export const EASE = {
    out: [0.16, 1, 0.3, 1],
    in: [0.5, 0, 0.75, 0],
    inOut: [0.65, 0, 0.35, 1],
    loop: [0.37, 0, 0.63, 1],
    std: [0.2, 0, 0, 1],
};

// Seconds (framer-motion units).
export const DUR = { press: 0.09, hover: 0.16, state: 0.24, step: 0.32, sheet: 0.38, reveal: 0.56, cinematic: 1.1 };

export const SPRING = {
    press: { type: 'spring', stiffness: 600, damping: 32, mass: 0.6 },
    snappy: { type: 'spring', stiffness: 420, damping: 34 },
    sheet: { type: 'spring', stiffness: 380, damping: 36, mass: 0.9 },
    gentle: { type: 'spring', stiffness: 180, damping: 24 },
    // The only spring that overshoots. Celebration moments only.
    celebrate: { type: 'spring', stiffness: 500, damping: 18 },
};

export const STAGGER = 0.06;
export const MAX_STAGGER = 6;

export const fadeUp = {
    hidden: { opacity: 0, y: 16 },
    show: (i = 0) => ({
        opacity: 1,
        y: 0,
        transition: { duration: DUR.reveal, ease: EASE.out, delay: Math.min(i, MAX_STAGGER) * STAGGER },
    }),
};

/** Create-flow step transition. direction: 1 forward, -1 back. */
export function stepVariants(direction = 1) {
    const dir = direction < 0 ? -1 : 1;
    return {
        initial: { opacity: 0, x: 24 * dir },
        animate: { opacity: 1, x: 0, transition: { duration: DUR.step, ease: EASE.out } },
        exit: { opacity: 0, x: -16 * dir, transition: { duration: DUR.hover, ease: EASE.in } },
    };
}

/** SSR-safe: false on the server. Lives in reducedMotion.js (first-load safe). */
export { prefersReducedMotion };

/** 'low' | 'high' — read from html[data-tier], set before paint by layout.js. */
export function getDeviceTier() {
    if (typeof document === 'undefined') return 'high';
    return document.documentElement?.dataset?.tier === 'low' ? 'low' : 'high';
}

const HAPTICS = { tap: 8, select: 10, open: 30, candles: [20, 40, 20], success: [12, 60, 24] };

/**
 * Android-only vibration. No-op when unsupported, before the first user
 * gesture (avoids Chrome's intervention warning), or for unknown kinds.
 * Haptics stay on under reduced motion: they are not visual motion.
 */
export function haptic(kind) {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
    const pattern = HAPTICS[kind];
    if (pattern == null) return false;
    try {
        if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;
        return navigator.vibrate(pattern);
    } catch {
        return false;
    }
}

const FALLBACK_PALETTE = ['#C5401A', '#F2C14E', '#FFB23E', '#FBE7B0', '#1C1917'];
const PAID_PALETTE = ['#F2C14E', '#FFF4D6', '#C5401A', '#FBE7B0'];

/**
 * Confetti colours from --confetti-1..5 on the closest [data-theme] (the
 * element itself, an ancestor, or the first themed node on the page).
 * Missing variables fall back slot by slot.
 */
export function themePalette(el) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return [...FALLBACK_PALETTE];
    try {
        let host = null;
        if (el && typeof el.closest === 'function') host = el.closest('[data-theme]');
        if (!host) host = document.querySelector('[data-theme]');
        if (!host) return [...FALLBACK_PALETTE];
        const cs = window.getComputedStyle(host);
        return FALLBACK_PALETTE.map((fallback, i) => cs.getPropertyValue(`--confetti-${i + 1}`).trim() || fallback);
    } catch {
        return [...FALLBACK_PALETTE];
    }
}

const CELEBRATIONS = {
    gift: { count: 90, spread: 80, startVelocity: 42 },
    candles: { count: 70, bursts: 2, spread: 60, startVelocity: 48 },
    created: { count: 120, spread: 100, startVelocity: 45 },
    paid: { count: 120, spread: 100, startVelocity: 45, colors: PAID_PALETTE },
    secret: { count: 80, spread: 70, startVelocity: 38 },
    small: { count: 40, spread: 60, startVelocity: 30 },
};

let confettiFire = null;
let confettiCanvas = null;
let confettiLoading = null;

async function getConfetti() {
    if (confettiFire && confettiCanvas && confettiCanvas.isConnected) return confettiFire;
    if (confettiLoading) return confettiLoading;
    confettiLoading = (async () => {
        const mod = await import('canvas-confetti');
        const create = mod.create || mod.default?.create;
        if (typeof create !== 'function') throw new Error('canvas-confetti did not load');
        // One fixed, full-viewport canvas reused across every celebration.
        const canvas = document.createElement('canvas');
        canvas.setAttribute('aria-hidden', 'true');
        canvas.dataset.bgenConfetti = '';
        Object.assign(canvas.style, {
            position: 'fixed',
            inset: '0',
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            zIndex: '80',
        });
        document.body.appendChild(canvas);
        confettiCanvas = canvas;
        confettiFire = create(canvas, { resize: true, useWorker: true, disableForReducedMotion: true });
        return confettiFire;
    })();
    try {
        return await confettiLoading;
    } finally {
        confettiLoading = null;
    }
}

function originFromElement(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    const clamp = (v) => Math.min(0.95, Math.max(0.05, v));
    return { x: clamp((r.left + r.width / 2) / vw), y: clamp((r.top + r.height / 2) / vh) };
}

/**
 * Earned celebrations only: 'gift' | 'candles' | 'created' | 'paid' | 'secret' | 'small'.
 * No-op on the server and under reduced motion (show a static badge instead).
 * Particle counts are halved on the low device tier.
 */
export async function celebrate(kind, { el, origin, colors } = {}) {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    if (prefersReducedMotion()) return false;
    const spec = CELEBRATIONS[kind] || CELEBRATIONS.small;
    try {
        // Read the element before awaiting the (lazy) confetti chunk: by the
        // time it loads, the element may be gone (the gift that was tapped).
        const palette = colors || spec.colors || themePalette(el);
        const at = origin || originFromElement(el) || { x: 0.5, y: 0.6 };
        const fire = await getConfetti();
        const factor = getDeviceTier() === 'low' ? 0.5 : 1;
        const particleCount = Math.max(8, Math.round(spec.count * factor));
        const base = {
            particleCount,
            spread: spec.spread,
            startVelocity: spec.startVelocity,
            colors: palette,
            ticks: 220,
            scalar: 0.9,
            disableForReducedMotion: true,
        };

        if (spec.bursts === 2) {
            // Two angled bursts from either side of the origin (the cake).
            const left = { ...base, angle: 62, origin: { x: Math.max(0.05, at.x - 0.18), y: at.y } };
            const right = { ...base, angle: 118, origin: { x: Math.min(0.95, at.x + 0.18), y: at.y } };
            const first = fire(left);
            const second = new Promise((resolve) => {
                setTimeout(() => Promise.resolve(fire(right)).then(resolve, resolve), 160);
            });
            await Promise.all([first, second]);
        } else {
            await fire({ ...base, origin: at });
        }
        return true;
    } catch {
        return false;
    }
}
