/**
 * The animation clock of the night-sky scene: a base layer drawn once per
 * size, and a frame loop (at most 30 per second) that adds the name
 * constellation and, on capable phones, a shimmer for 8 s after it.
 *
 * It only runs while told it is `active` (on screen, tab visible), keeps its
 * place while paused, and stops by itself: nothing animates for ever.
 *
 *   const player = createSkyPlayer({ canvas, sky, catalogue, layout, twinkle, dprCap, onDone });
 *   player.resize(cssPx)   (re)build the layers for a square canvas of cssPx
 *   player.setActive(bool) start or pause the loop
 *   player.play()          run the name from the start (and again for "Watch again")
 *   player.finish()        jump to the finished frame (reduced motion)
 *   player.destroy()
 * onDone fires once per play, when the name is complete.
 */

import { drawBase, drawName, drawTwinkle, layoutSky, placeName } from './drawSky';
import { nameTiming } from './nameStars';

const FRAME_MS = 33;
export const TWINKLE_MS = 8000;

export function createSkyPlayer({ canvas, sky, catalogue, layout, twinkle = false, dprCap = 1.5, onDone }) {
    const ctx = canvas.getContext('2d');
    const timing = layout ? nameTiming(layout.stars.length) : { stepMs: 0, totalMs: 0 };
    const nameMs = layout ? timing.totalMs : 0;
    const endMs = nameMs + (twinkle ? TWINKLE_MS : 0);

    let geo = null;
    let name = null;
    let base = null;
    let size = 0;
    let dpr = 1;
    // Milliseconds into the animation; -1 = not started (the sky alone).
    let elapsed = -1;
    let finished = false;
    let doneFired = false;
    let active = false;
    let raf = 0;
    let last = 0;

    function paint(ms) {
        if (!geo) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(base, 0, 0, size, size);
        if (name) drawName(ctx, geo, name, ms >= nameMs ? Infinity : ms);
        if (twinkle && ms >= 0 && ms < endMs) drawTwinkle(ctx, geo, ms);
    }

    function fireDone() {
        if (doneFired) return;
        doneFired = true;
        if (onDone) onDone();
    }

    function finish() {
        finished = true;
        paint(Infinity);
        fireDone();
    }

    function tick(now) {
        raf = 0;
        if (!active || finished) return;
        if (now - last < FRAME_MS) {
            raf = requestAnimationFrame(tick);
            return;
        }
        elapsed += Math.min(now - last, 100);
        last = now;
        if (elapsed >= endMs) {
            finish();
            return;
        }
        paint(elapsed);
        if (elapsed >= nameMs) fireDone();
        raf = requestAnimationFrame(tick);
    }

    function schedule() {
        if (!active || finished || raf || elapsed < 0) return;
        last = performance.now();
        raf = requestAnimationFrame(tick);
    }

    return {
        resize(cssPx) {
            size = Math.max(120, Math.floor(cssPx));
            dpr = Math.min(window.devicePixelRatio || 1, dprCap);
            const px = Math.round(size * dpr);
            canvas.width = px;
            canvas.height = px;
            base = document.createElement('canvas');
            base.width = px;
            base.height = px;
            const baseCtx = base.getContext('2d');
            baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
            geo = layoutSky(sky, catalogue, size);
            name = layout ? placeName(geo, layout, timing) : null;
            drawBase(baseCtx, geo);
            paint(finished ? Infinity : elapsed);
        },
        setActive(on) {
            active = on;
            if (on) schedule();
            else if (raf) {
                cancelAnimationFrame(raf);
                raf = 0;
            }
        },
        play() {
            elapsed = 0;
            finished = false;
            doneFired = false;
            if (endMs === 0) {
                finish();
                return;
            }
            paint(0);
            schedule();
        },
        finish,
        destroy() {
            active = false;
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
        },
    };
}
