/**
 * Vibration for the openings: Android only (iOS Safari has no Vibration API).
 *
 * Unlike motion.js's haptic('open'), which stays on under reduced motion, the
 * longer patterns here are decoration, so they are off when the viewer asked
 * for less motion. Nothing vibrates before the first user gesture (Chrome
 * logs an intervention and ignores it).
 */

import { prefersReducedMotion } from '../reducedMotion.js';

/** lub-dub, a pause, lub-dub: timed to the sign-off line (sfx.js 'heartbeat' matches it). */
export const HEARTBEAT = [40, 120, 70, 600, 40, 120, 70];

export function canVibrate() {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
    if (prefersReducedMotion()) return false;
    try {
        return !(navigator.userActivation && !navigator.userActivation.hasBeenActive);
    } catch {
        return false;
    }
}

export function vibrate(pattern) {
    if (!canVibrate()) return false;
    try {
        return navigator.vibrate(pattern);
    } catch {
        return false;
    }
}

export function heartbeat() {
    return vibrate(HEARTBEAT);
}
