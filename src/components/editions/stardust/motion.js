/**
 * The stardust particle model, in one place so the WebGL vertex shader
 * (glPoints.js) and the canvas2D lite renderer (canvasPoints.js) draw the same
 * flight. Pure: no DOM, no imports, so a Node test can import it.
 *
 * A particle is 9 floats (STRIDE): home x, y (-1..1 across the porthole disc),
 * four random numbers, and its colour r, g, b (0..1).
 *
 *   rest      home plus a slow breath
 *   burst     (u.burst, seconds since the tap) a curl-swirl outward, fast then easing
 *   gather    (u.gather, 0..1) back along an arc to home in the *new* porthole,
 *             each particle with its own head start, so the dust arrives in a wave
 *
 * The scattered cloud lives in the gate porthole's frame (A), the home in the
 * hero porthole's frame (B); at rest they are the same rect. u = { time, burst,
 * gather, ax, ay, ar, bx, by, br }, positions in CSS px, ar/br the radii.
 */

export const STRIDE = 9;
export const TAU = Math.PI * 2;

/** The portrait at rest draws this share of its particles; the tap lights up the rest. */
export const IDLE_DENSITY = 0.3;

const fract = (x) => x - Math.floor(x);
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** place(out, data, i, u): out = [x, y, E (burst 0..1), g (gather 0..1)], x and y in CSS px. */
export function place(out, data, i, u) {
    const o = i * STRIDE;
    const hx = data[o];
    const hy = data[o + 1];
    const r0 = data[o + 2];
    const r1 = data[o + 3];
    const r2 = data[o + 4];
    const r3 = data[o + 5];
    const ph = u.time * 1.4 + r0 * TAU;
    const k = 1 + 0.018 * Math.sin(ph);
    const bx = hx * k + 0.012 * Math.cos(ph * 1.3);
    const by = hy * k + 0.012 * Math.sin(ph * 0.9);
    const E = 1 - Math.exp(-3.2 * u.burst);
    let dx = hx + (r1 - 0.5) * 0.9;
    let dy = hy + (r2 - 0.5) * 0.9;
    const len = Math.max(Math.hypot(dx, dy), 0.001);
    dx /= len;
    dy /= len;
    const curl = E * 2.4 * (fract(r1 * 13.7 + r2 * 5.3) - 0.3);
    const cc = Math.cos(curl);
    const sc = Math.sin(curl);
    const reach = (1.1 + 3.4 * r3) * E;
    const sx = bx + (dx * cc - dy * sc) * reach + 0.45 * E * Math.sin(hy * 3.1 + r1 * TAU + u.burst * 2.3);
    const sy = by + (dx * sc + dy * cc) * reach + 0.45 * E * Math.cos(hx * 3.1 + r2 * TAU + u.burst * 1.9);
    const spx = u.ax + sx * u.ar;
    const spy = u.ay + sy * u.ar;
    const hpx = u.bx + bx * u.br;
    const hpy = u.by + by * u.br;
    let g = clamp01((u.gather - r0 * 0.4) / 0.6);
    g = g * g * (3 - 2 * g);
    const dlx = spx - hpx;
    const dly = spy - hpy;
    const arc = 0.28 * Math.sin(Math.PI * g);
    out[0] = hpx + dlx * (1 - g) - dly * arc;
    out[1] = hpy + dly * (1 - g) + dlx * arc;
    out[2] = E;
    out[3] = g;
}

/** Size factor (of the cell size), alpha and glow for a particle in flight state (E, g). */
export function shade(lum, E, g, time, r3) {
    const flight = E * (1 - g);
    return {
        size: (0.7 + 0.7 * lum) * (1 - 0.4 * flight),
        alpha: (0.78 + 0.22 * Math.sin(time * 3.1 + r3 * 40)) * (0.5 + 0.5 * lum),
        glow: 1 + 0.45 * flight,
    };
}
