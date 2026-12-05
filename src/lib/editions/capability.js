/**
 * What this phone can do, in one word, for the openings (editions).
 *
 *   'still'  prefers-reduced-motion: the poster, a 400 ms crossfade, no confetti.
 *   'lite'   saveData, deviceMemory <= 2, hardwareConcurrency <= 2, (stardust)
 *            no usable WebGL, or the frame probe measured a slow device:
 *            fewer particles, no blend-mode sparkle, cheaper shadows.
 *   'full'   everything.
 *
 * It deliberately does not read html[data-tier=low]: that flag marks most 4 GB
 * phones low, and a 4 GB phone runs a foil card fine.
 *
 * Test hook: `window.__bgenQuality = 'still' | 'lite' | 'full'`, set with
 * page.addInitScript (never the URL, so a shared link cannot switch it).
 * Reduced motion always wins over the hook, except for 'still' itself.
 *
 * Pure of React and of `@/` imports so a Node test can import it.
 */

import { prefersReducedMotion } from '../reducedMotion.js';
import { probeFrames } from './toolkit.js';

export const QUALITIES = ['still', 'lite', 'full'];

/** A median frame time above this (ms) on the 45-frame probe drops full to lite. */
export const SLOW_FRAME_MS = 22;
export const PROBE_FRAMES = 45;

let degraded = false;
let probed = false;
let webglResult = null;
const listeners = new Set();

function forcedQuality() {
    try {
        const value = window.__bgenQuality;
        return QUALITIES.includes(value) ? value : null;
    } catch {
        return null;
    }
}

/**
 * WebGL1 without a major performance caveat (software rasterisers fail here),
 * cached for the visit. The probe context is released straight away.
 */
export function hasWebGL() {
    if (webglResult !== null) return webglResult;
    if (typeof document === 'undefined') return false;
    let ok = false;
    try {
        const canvas = document.createElement('canvas');
        const gl = canvas.getContext('webgl', { failIfMajorPerformanceCaveat: true });
        ok = !!gl;
        gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
        ok = false;
    }
    webglResult = ok;
    return ok;
}

/** True on a phone the plan treats as low end. Unknown values never count. */
export function isLowEnd() {
    if (typeof navigator === 'undefined') return false;
    if (navigator.connection?.saveData) return true;
    if (typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 2) return true;
    if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 2) return true;
    return false;
}

/**
 * detectQuality({ webgl }) → 'still' | 'lite' | 'full'.
 * `webgl: true` for an opening that needs it (stardust). On the server it
 * answers 'full'; nothing renders from it there.
 */
export function detectQuality({ webgl = false } = {}) {
    if (typeof window === 'undefined') return 'full';
    if (prefersReducedMotion()) return 'still';
    const forced = forcedQuality();
    if (forced) return forced;
    if (isLowEnd()) return 'lite';
    if (webgl && !hasWebGL()) return 'lite';
    return degraded ? 'lite' : 'full';
}

/** Drop every opening from full to lite for the rest of the visit. */
export function degradeQuality() {
    if (degraded) return;
    degraded = true;
    listeners.forEach((fn) => fn());
}

/**
 * subscribeQuality(fn) → unsubscribe. Fires when the probe degrades the
 * visit or the reduced-motion setting changes (useSyncExternalStore-shaped).
 */
export function subscribeQuality(fn) {
    listeners.add(fn);
    let mql = null;
    try {
        mql = window.matchMedia('(prefers-reduced-motion: reduce)');
        mql.addEventListener?.('change', fn);
    } catch { }
    return () => {
        listeners.delete(fn);
        try { mql?.removeEventListener?.('change', fn); } catch { }
    };
}

/**
 * Measure 45 frames once per visit; a slow median degrades 'full' to 'lite'.
 * Skipped when the quality is forced, already below full, or the tab is hidden
 * (a hidden tab's throttled frames say nothing about the phone).
 */
export function runQualityProbe({ webgl = false } = {}) {
    if (probed || typeof window === 'undefined') return Promise.resolve(null);
    if (forcedQuality() || detectQuality({ webgl }) !== 'full') return Promise.resolve(null);
    probed = true;
    return probeFrames(PROBE_FRAMES).then((median) => {
        if (median > SLOW_FRAME_MS) degradeQuality();
        return median;
    });
}
