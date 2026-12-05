/**
 * The stardust stage: one full-viewport canvas (and a night veil behind it)
 * appended to <body>, so the dust that bursts out of the gate keeps flying
 * while the open stage mounts and then gathers into the hero's porthole.
 * There is only ever one (module singleton `current`): the gate creates it,
 * the hero finds it with getStage().
 *
 *   createStage({ quality, particles }) → stage | null   (null: no renderer at all → the gate falls back to a CSS fade)
 *   getStage()                          → the live stage, or null
 *
 *   stage.setTarget(el)          the gate's porthole: the picture is drawn there
 *   stage.burst()                the tap: curl-swirl outward, the night veil comes down
 *   stage.gather(el, onSettle)   converge into `el` (the hero porthole); onSettle fires when
 *                                the dust is home, the canvas then fades and its WebGL
 *                                context is released
 *   stage.release()              "nobody wants this any more": destroyed shortly after,
 *                                unless gather() claims it again (StrictMode remounts)
 *   stage.downgrade()            sustained slow frames: fewer particles, DPR 1
 *   stage.phase                  'idle' | 'burst' | 'gather' | 'settled' | 'dead'
 *
 * Costs: WebGL1 or canvas2D (lite), DPR capped (2 / 1.5) and by canvas area
 * (about 1.4 MP / 0.9 MP), idle drawn at 30 fps, loop paused while the tab is
 * hidden or the porthole offscreen, destroyed after the crossfade (or after
 * ORPHAN_MS when no hero ever takes it over).
 */

import { degradeQuality } from '@/lib/editions/capability';
import { loop } from '@/lib/editions/toolkit';
import { createCanvasRenderer } from './canvasPoints';
import { createGLRenderer } from './glPoints';

export const BURST_MS = 900;
export const GATHER_MS = 1100;
const FADE_MS = 420;
const ORPHAN_MS = 5000;
const RELEASE_MS = 150;
const VEIL_OPACITY = 0.82;
/** Point diameter as a multiple of one photo cell; the 30% resting picture is a little bolder. */
const POINT_CELLS = 1.7;
const IDLE_BOOST = 1.25;

let current = null;

export function getStage() {
    return current && current.phase !== 'dead' ? current : null;
}

export function createStage({ quality, particles }) {
    if (typeof document === 'undefined' || !particles?.count) return null;
    if (current) current.destroy();

    const veil = document.createElement('div');
    veil.className = 'sd-veil';
    veil.setAttribute('aria-hidden', 'true');

    let canvas = document.createElement('canvas');
    canvas.className = 'sd-canvas';
    canvas.setAttribute('aria-hidden', 'true');

    let phase = 'idle';
    let renderer = quality === 'full' ? createGLRenderer(canvas, particles, { onLost: () => stage.destroy() }) : null;
    if (!renderer) {
        // A canvas keeps the context type it was first asked for: 2D needs a fresh element.
        canvas = document.createElement('canvas');
        canvas.className = 'sd-canvas';
        canvas.setAttribute('aria-hidden', 'true');
        renderer = createCanvasRenderer(canvas, particles);
    }
    if (!renderer) return null;
    const mode = renderer.mode;

    const view = { w: 1, h: 1, dpr: 1 };
    // Rects of the gate porthole (A: where the cloud scatters from) and the target porthole (B: where it gathers).
    const A = { x: 0, y: 0, r: 80 };
    const B = { x: 0, y: 0, r: 80 };
    let targetEl = null;
    let hero = null;
    let time = 0;
    let burstT = 0;
    let gatherT = 0;
    let burstOn = false;
    let gathering = false;
    let slow = false;
    let skip = false;
    let onSettle = null;
    let runner = null;
    let loopEl = null;
    let released = 0;
    let orphan = 0;
    let guard = 0;
    let killer = 0;
    const timers = () => {
        window.clearTimeout(released);
        window.clearTimeout(orphan);
        window.clearTimeout(guard);
    };

    const measure = (el, into) => {
        if (!el || !el.isConnected) return false;
        const r = el.getBoundingClientRect();
        into.x = r.left + r.width / 2;
        into.y = r.top + r.height / 2;
        into.r = Math.max(8, r.width / 2);
        return true;
    };

    const fit = () => {
        const w = Math.max(1, window.innerWidth);
        const h = Math.max(1, window.innerHeight);
        let dpr = Math.min(window.devicePixelRatio || 1, mode === 'gl' ? 2 : 1.5);
        if (slow) dpr = Math.min(dpr, 1);
        dpr = Math.max(0.5, Math.min(dpr, Math.sqrt((mode === 'gl' ? 1.4e6 : 0.9e6) / (w * h))));
        view.w = w;
        view.h = h;
        view.dpr = dpr;
        renderer.resize(w, h, dpr);
    };

    const cell = (r) => Math.max(1.6, ((2 * r) / particles.grid) * POINT_CELLS * (particles.pointScale || 1));

    const uniforms = { n: 0, w: 1, h: 1, dpr: 1, time: 0, burst: 0, gather: 0, ax: 0, ay: 0, ar: 80, bx: 0, by: 0, br: 80, sizeA: 2, sizeB: 2, alpha: 1 };

    const frame = (dt) => {
        time += dt;
        if (phase === 'idle') {
            skip = !skip;
            if (skip) return;
        }
        if (burstOn) burstT += dt;
        if (gathering) gatherT = Math.min(GATHER_MS / 1000, gatherT + dt);
        // The cloud scatters from the gate porthole until the gather starts, then A stays where it was.
        if (gathering) {
            measure(hero, B);
        } else {
            measure(targetEl, A);
            B.x = A.x;
            B.y = A.y;
            B.r = A.r;
        }
        const g = gathering ? gatherT / (GATHER_MS / 1000) : 0;
        const all = burstOn ? particles.count : particles.idleCount;
        const u = uniforms;
        u.n = Math.max(1, Math.floor(all * (slow ? 0.45 : 1)));
        u.w = view.w;
        u.h = view.h;
        u.dpr = view.dpr;
        u.time = time;
        u.burst = burstT;
        u.gather = g;
        u.ax = A.x;
        u.ay = A.y;
        u.ar = A.r;
        u.bx = B.x;
        u.by = B.y;
        u.br = B.r;
        const calm = 1 + (IDLE_BOOST - 1) * Math.max(0, 1 - burstT * 4);
        u.sizeA = cell(A.r) * calm;
        u.sizeB = cell(B.r);
        renderer.draw(u);
        if (gathering && g >= 1) settle();
    };

    const startLoop = (el) => {
        runner?.stop();
        loopEl = el;
        runner = loop(frame, {
            el,
            onSlow: () => {
                degradeQuality();
                stage.downgrade();
            },
        });
        runner.start();
    };

    function settle() {
        if (phase === 'settled' || phase === 'dead') return;
        phase = 'settled';
        timers();
        const done = onSettle;
        onSettle = null;
        try { done?.(); } catch { }
        canvas.style.opacity = '0';
        veil.style.opacity = '0';
        killer = window.setTimeout(() => stage.destroy(), FADE_MS + 80);
    }

    const stage = {
        get phase() { return phase; },
        get mode() { return mode; },
        get source() { return particles.source; },
        setTarget(el) {
            if (phase !== 'idle') return;
            targetEl = el;
            measure(el, A);
            startLoop(el);
        },
        burst() {
            if (phase !== 'idle') return;
            phase = 'burst';
            burstOn = true;
            veil.style.transition = 'opacity 260ms ease-out';
            veil.style.opacity = String(VEIL_OPACITY);
            orphan = window.setTimeout(settle, BURST_MS + ORPHAN_MS);
        },
        gather(el, onDone) {
            if (phase === 'dead' || phase === 'settled' || !el) return false;
            if (phase === 'idle') {
                stage.destroy();
                return false;
            }
            timers();
            onSettle = onDone || null;
            hero = el;
            if (phase === 'burst') {
                phase = 'gather';
                gathering = true;
                gatherT = 0;
                veil.style.transition = 'opacity 900ms ease-in-out';
                veil.style.opacity = '0';
                guard = window.setTimeout(settle, GATHER_MS + 2500);
                startLoop(el);
            } else {
                guard = window.setTimeout(settle, GATHER_MS + 2500);
                if (el !== loopEl) startLoop(el);
            }
            return true;
        },
        release() {
            window.clearTimeout(released);
            released = window.setTimeout(() => stage.destroy(), RELEASE_MS);
        },
        downgrade() {
            if (slow || phase === 'dead') return;
            slow = true;
            fit();
        },
        destroy() {
            if (phase === 'dead') return;
            phase = 'dead';
            timers();
            window.clearTimeout(killer);
            runner?.stop();
            window.removeEventListener('resize', onResize);
            renderer.destroy();
            canvas.remove();
            veil.remove();
            if (current === stage) current = null;
        },
    };

    let resizeRaf = 0;
    function onResize() {
        if (resizeRaf) return;
        resizeRaf = window.requestAnimationFrame(() => {
            resizeRaf = 0;
            if (phase !== 'dead') fit();
        });
    }
    window.addEventListener('resize', onResize);

    fit();
    canvas.style.opacity = '0';
    document.body.append(veil, canvas);
    // Next frame, so the opacity transition has a start to fade from.
    window.requestAnimationFrame(() => {
        if (phase !== 'dead') canvas.style.opacity = '1';
    });
    current = stage;
    return stage;
}
