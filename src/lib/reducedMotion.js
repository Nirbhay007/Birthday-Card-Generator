/**
 * prefersReducedMotion(): SSR-safe (false on the server).
 *
 * Its own tiny module so first-load components (HeroStage, CountUp) can ask
 * without pulling all of motion.js (celebrate, themePalette, springs) into
 * the homepage's first-load JS. motion.js re-exports it.
 */
export function prefersReducedMotion() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
        return false;
    }
}
