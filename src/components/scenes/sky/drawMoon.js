/**
 * The Moon at its true phase, drawn on a 2D canvas.
 *
 * The lit part is bounded by the half-circle of the limb that faces the Sun
 * and by the terminator, which projects to half an ellipse with the same
 * height and an x-radius of r * |2k - 1| (k = lit fraction): it bulges
 * towards the dark side for a gibbous moon and towards the lit side for a
 * crescent. Everything is drawn in a frame turned so that +x points at the Sun.
 *
 * The disc is drawn far larger than life (the real Moon is a speck at this
 * scale); the scene says so under "About this sky".
 */

const HALF_PI = Math.PI / 2;

// Darker patches (the maria), in unit-disc coordinates [x, y, radius], so the
// lit part looks like a moon and not a coin.
const PATCHES = [
    [-0.28, -0.3, 0.3],
    [0.1, -0.5, 0.18],
    [0.34, -0.08, 0.26],
    [-0.12, 0.12, 0.2],
    [-0.4, 0.28, 0.16],
    [0.15, 0.42, 0.15],
];

/** The lit region as a path in the Sun-facing frame (x towards the Sun). */
function litPath(ctx, r, fraction) {
    const a = r * Math.abs(2 * fraction - 1);
    ctx.beginPath();
    ctx.arc(0, 0, r, -HALF_PI, HALF_PI, false);
    if (a < 0.01) ctx.lineTo(0, -r);
    else if (fraction >= 0.5) ctx.ellipse(0, 0, a, r, 0, HALF_PI, 3 * HALF_PI, false);
    else ctx.ellipse(0, 0, a, r, 0, HALF_PI, -HALF_PI, true);
    ctx.closePath();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} x Centre, canvas px.
 * @param {number} y
 * @param {number} r Radius, canvas px.
 * @param {{ fraction: number, angle: number }} phase fraction: lit share of the disc (0-1); angle: canvas angle
 *   (radians, atan2(dy, dx)) from the Moon towards the Sun, from limbAngle().
 */
export function drawMoon(ctx, x, y, r, { fraction, angle }) {
    ctx.save();
    ctx.translate(x, y);

    // Glow: brighter the fuller the moon.
    const glow = ctx.createRadialGradient(0, 0, r * 0.8, 0, 0, r * 3.4);
    glow.addColorStop(0, `rgba(255, 244, 214, ${0.1 + 0.26 * fraction})`);
    glow.addColorStop(1, 'rgba(255, 244, 214, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, r * 3.4, 0, 2 * Math.PI);
    ctx.fill();

    // The dark side, faintly visible (earthshine).
    ctx.fillStyle = 'rgba(138, 146, 182, 0.3)';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.fill();

    if (fraction > 0.012) {
        ctx.save();
        ctx.rotate(angle);
        litPath(ctx, r, fraction);
        const lit = ctx.createRadialGradient(r * 0.35, -r * 0.2, r * 0.1, 0, 0, r * 1.05);
        lit.addColorStop(0, '#fffaf0');
        lit.addColorStop(1, '#ddd5bd');
        ctx.fillStyle = lit;
        ctx.fill();
        ctx.clip();
        ctx.rotate(-angle);
        ctx.fillStyle = 'rgba(112, 106, 92, 0.2)';
        for (const [px, py, pr] of PATCHES) {
            ctx.beginPath();
            ctx.arc(px * r, py * r, pr * r, 0, 2 * Math.PI);
            ctx.fill();
        }
        ctx.restore();
    }

    ctx.strokeStyle = 'rgba(225, 228, 245, 0.28)';
    ctx.lineWidth = Math.max(1, r * 0.04);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.restore();
}
