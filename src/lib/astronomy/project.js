/**
 * Sky projection for the night-sky scene: one stereographic projection about
 * `sky.centre` (see computeSky), drawn the way a star chart is held overhead:
 * `sky.up` points to the top of the canvas and EAST IS ON THE LEFT.
 *
 * Pure maths on unit vectors ([x, y, z] arrays in the J2000 equatorial frame).
 * Stereographic keeps small shapes (the Moon, the name constellation) true to
 * form and shows a whole hemisphere without blowing up the edge.
 */

/**
 * @param {number[]} vec Unit vector [x, y, z] (J2000 equatorial).
 * @param {{ centre: number[], right: number[], up: number[], fieldDeg: number }} sky From computeSky().
 * @param {number} radiusPx Radius of the sky disc: a point `fieldDeg` away from the centre lands exactly on it.
 * @returns {{ x: number, y: number, visible: boolean }} Offsets from the disc centre in pixels, y growing
 *   downward (canvas coordinates). `visible` is false outside the disc; in horizon mode that is exactly
 *   "below the horizon". Off-disc points still get coordinates, except the antipode, which gets (0, 0).
 */
export function project(vec, sky, radiusPx) {
    const { centre, right, up, fieldDeg } = sky;
    const cosTheta = vec[0] * centre[0] + vec[1] * centre[1] + vec[2] * centre[2];
    // The epsilon keeps points exactly on the rim (the horizon) inside despite rounding.
    const visible = cosTheta >= Math.cos((fieldDeg * Math.PI) / 180) - 1e-9;
    const w = 1 + cosTheta;
    if (w < 1e-9) return { x: 0, y: 0, visible: false };
    const k = radiusPx / Math.tan((fieldDeg * Math.PI) / 360) / w;
    return {
        x: k * (vec[0] * right[0] + vec[1] * right[1] + vec[2] * right[2]),
        y: -k * (vec[0] * up[0] + vec[1] * up[1] + vec[2] * up[2]),
        visible,
    };
}

/**
 * Canvas angle (radians, atan2(dy, dx): 0 is right, PI/2 is down) from the
 * Moon's centre towards the Sun, i.e. where its bright limb faces.
 * @param {{ centre: number[], right: number[], up: number[], fieldDeg: number, moon: { vec: number[], limbVec: number[] } }} sky
 */
export function limbAngle(sky) {
    const { vec, limbVec } = sky.moon;
    // limbVec is a tangent at the Moon; a small step along it keeps the
    // stereographic map (conformal, so directions are preserved) exact.
    const step = 0.01;
    const s = [vec[0] + limbVec[0] * step, vec[1] + limbVec[1] * step, vec[2] + limbVec[2] * step];
    const len = Math.hypot(s[0], s[1], s[2]);
    const a = project(vec, sky, 1000);
    const b = project([s[0] / len, s[1] / len, s[2] / len], sky, 1000);
    return Math.atan2(b.y - a.y, b.x - a.x);
}
