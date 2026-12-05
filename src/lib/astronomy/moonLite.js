/**
 * Moon phase without astronomy-engine (Meeus, Astronomical Algorithms ch. 48
 * low-precision terms): well under 1 KB, within about 1% of the USNO's
 * illuminated fraction. Powers the owner's "that night the moon was 98% lit"
 * teaser and anything else that must not pull in the 42 KB sky engine.
 */

const RAD = Math.PI / 180;
const norm360 = (x) => ((x % 360) + 360) % 360;

/**
 * Name for a phase angle (0 new, 90 first quarter, 180 full, 270 last quarter).
 * Quarters and new/full each own a +/-6 degree window (about half a day).
 * @param {number} phaseDeg
 */
export function moonPhaseName(phaseDeg) {
    const d = norm360(phaseDeg);
    if (d < 6 || d >= 354) return 'new moon';
    if (d < 84) return 'waxing crescent';
    if (d < 96) return 'first quarter';
    if (d < 174) return 'waxing gibbous';
    if (d < 186) return 'full moon';
    if (d < 264) return 'waning gibbous';
    if (d < 276) return 'last quarter';
    return 'waning crescent';
}

/**
 * @param {Date | number | string} when A Date, epoch milliseconds or ISO string.
 * @returns {{ phaseDeg: number, fraction: number, waxing: boolean, phaseName: string } | null}
 *   phaseDeg is the Moon's elongation east of the Sun in [0, 360); fraction is
 *   the lit share of the disc in [0, 1]. Null for an invalid date.
 */
export function moonLite(when) {
    const ms = new Date(when).getTime();
    if (!Number.isFinite(ms)) return null;
    const T = (ms / 86400000 + 2440587.5 - 2451545) / 36525;
    const D = (297.8501921 + 445267.1114034 * T) * RAD;
    const M = (357.5291092 + 35999.0502909 * T) * RAD;
    const Mp = (134.9633964 + 477198.8675055 * T) * RAD;
    const phaseDeg = norm360(
        D / RAD +
            6.289 * Math.sin(Mp) -
            2.1 * Math.sin(M) +
            1.274 * Math.sin(2 * D - Mp) +
            0.658 * Math.sin(2 * D) +
            0.214 * Math.sin(2 * Mp) +
            0.11 * Math.sin(D)
    );
    return {
        phaseDeg,
        fraction: (1 - Math.cos(phaseDeg * RAD)) / 2,
        waxing: phaseDeg < 180,
        phaseName: moonPhaseName(phaseDeg),
    };
}
