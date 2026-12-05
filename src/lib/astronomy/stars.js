/**
 * Star catalogue for the night-sky scene: ~1,600 stars at magnitude 5.0 or
 * brighter, decoded once from the packed table in starsData.js (HYG v4.x,
 * CC BY-SA 4.0; see that file's header for the credit and how it is built).
 *
 * Pure: no DOM, no astronomy-engine. Positions are J2000 unit vectors in the
 * same equatorial frame computeSky() uses (x: March equinox, z: north pole),
 * so a star and a planet can be projected with the same project() call.
 * Proper motion is ignored (at most a few arcminutes over the last century).
 */

import { STAR_COUNT, STAR_NAMES, STARS_B64 } from './starsData.js';

let cache = null;

function decodeBase64(text) {
    const binary = atob(text.replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

/**
 * @returns {{
 *   count: number,
 *   vec: Float32Array,   // 3 * count, unit vectors [x, y, z, x, y, z, ...]
 *   mag: Float32Array,   // apparent magnitude; sorted ascending (brightest first)
 *   ci: Float32Array,    // B-V colour index (0.6 where HYG has none)
 *   names: { index: number, name: string }[]  // IAU proper names: mag <= 1.6, plus Polaris
 * }}
 */
export function loadStars() {
    if (cache) return cache;
    const n = STAR_COUNT;
    const bytes = decodeBase64(STARS_B64);
    if (bytes.length !== n * 6) throw new Error('starsData.js is out of step with stars.js: rebuild it');
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const vec = new Float32Array(n * 3);
    const mag = new Float32Array(n);
    const ci = new Float32Array(n);
    for (let i = 0; i < n; i++) {
        const ra = (view.getUint16(i * 2, true) / 65536) * 2 * Math.PI;
        const dec = (view.getUint16(n * 2 + i * 2, true) / 65535) * Math.PI - Math.PI / 2;
        const cosDec = Math.cos(dec);
        vec[i * 3] = cosDec * Math.cos(ra);
        vec[i * 3 + 1] = cosDec * Math.sin(ra);
        vec[i * 3 + 2] = Math.sin(dec);
        mag[i] = bytes[n * 4 + i] / 35 - 1.5;
        ci[i] = bytes[n * 5 + i] / 50 - 0.5;
    }
    cache = { count: n, vec, mag, ci, names: STAR_NAMES.map(([index, name]) => ({ index, name })) };
    return cache;
}

// B-V colour index to a display colour, interpolated between the usual
// spectral-class tints (blue-white O/B, white A/F, yellow G, orange K, red M).
const TINTS = [
    [-0.3, 155, 176, 255],
    [0.0, 202, 216, 255],
    [0.35, 248, 247, 255],
    [0.65, 255, 244, 232],
    [1.0, 255, 215, 170],
    [1.5, 255, 190, 120],
    [2.0, 255, 170, 100],
];

/** @param {number} bv B-V colour index. @returns {[number, number, number]} 0-255 RGB. */
export function starColor(bv) {
    if (bv <= TINTS[0][0]) return [TINTS[0][1], TINTS[0][2], TINTS[0][3]];
    for (let i = 1; i < TINTS.length; i++) {
        const hi = TINTS[i];
        if (bv <= hi[0]) {
            const lo = TINTS[i - 1];
            const f = (bv - lo[0]) / (hi[0] - lo[0]);
            return [Math.round(lo[1] + (hi[1] - lo[1]) * f), Math.round(lo[2] + (hi[2] - lo[2]) * f), Math.round(lo[3] + (hi[3] - lo[3]) * f)];
        }
    }
    const last = TINTS[TINTS.length - 1];
    return [last[1], last[2], last[3]];
}
