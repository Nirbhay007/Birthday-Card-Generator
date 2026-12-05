/**
 * Tilt, shake and "which way is down" for the openings (foil, pop-up).
 *
 * One shared listener behind every subscriber:
 *   useTilt()           → { x, y, live, canAsk, ask }  (x, y: -1..1; a snapshot, re-renders only when live/canAsk change)
 *   useTiltVars(ref)    writes --ed-tx / --ed-ty (unitless -1..1) on ref.current every frame it changes
 *   subscribeTilt(fn)   the same, as a plain subscription: fn({ x, y, live, mode })
 *   useGravity()        → getGravity(): { gx, gy }, the unit "down" vector in screen space
 *   onShake(fn)         devicemotion shake; returns an unsubscribe
 *   askTiltPermission() both iOS prompts, called together inside the tap
 *
 * Where the numbers come from, in order:
 *   1. deviceorientation readings that arrive within 600 ms of the first
 *      subscriber → live ('sensor').
 *   2. No readings yet and DeviceOrientationEvent.requestPermission exists
 *      (iOS; Chrome 151 too, granting by default for now): canAsk is true, so
 *      the gate can show "Tilt to play with the light". Its tap must call ask()
 *      synchronously (the prompt needs transient activation). A denial is
 *      remembered for the session.
 *   3. No sensors: a mouse pointer drives the light on desktop; a phone gets a
 *      slow idle sweep. Reduced motion gets one still highlight and no listeners.
 *
 * Down vector: gx = sin γ · cos β, gy = sin β, rotated by screen.orientation.angle.
 * Never add accelerometer=() or gyroscope=() to Permissions-Policy.
 */

import { useEffect, useSyncExternalStore } from 'react';
import { prefersReducedMotion } from '../reducedMotion.js';

const RAD = Math.PI / 180;
const LIVE_WINDOW_MS = 600;
const DENIED_KEY = 'bgen_tilt_denied';
// A comfortable hold is about 55° back from flat; the light swings ±35° either way.
const NEUTRAL_PITCH = 55;
const PITCH_RANGE = 35;
const ROLL_RANGE = 35;

/** The still highlight used under reduced motion (and before any reading). */
export const STATIC_LIGHT = { x: 0.32, y: -0.28 };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * deviceFrame(beta, gamma, angle) → { gx, gy, nz }: the "down" vector in
 * screen space (x right, y down) and its component into the glass, for a
 * DeviceOrientation reading and screen.orientation.angle (0, 90, 180, 270).
 * Derived from R = Rz(α)·Rx(β)·Ry(γ): down in the device frame is
 * (sin γ cos β, sin β, cos γ cos β), then rotated to the upright UI.
 */
export function deviceFrame(beta, gamma, angle = 0) {
    const b = beta * RAD;
    const g = gamma * RAD;
    const dx = Math.sin(g) * Math.cos(b);
    const dy = Math.sin(b);
    const nz = Math.cos(g) * Math.cos(b);
    const a = angle * RAD;
    return {
        gx: dx * Math.cos(a) + dy * Math.sin(a),
        gy: -dx * Math.sin(a) + dy * Math.cos(a),
        nz,
    };
}

/** tiltFromOrientation(beta, gamma, angle) → { x, y } in -1..1 around a natural hold. */
export function tiltFromOrientation(beta, gamma, angle = 0) {
    const { gx, gy, nz } = deviceFrame(beta, gamma, angle);
    const roll = Math.atan2(gx, nz) / RAD;
    const pitch = Math.atan2(gy, nz) / RAD;
    return {
        x: clamp(roll / ROLL_RANGE, -1, 1),
        y: clamp((pitch - NEUTRAL_PITCH) / PITCH_RANGE, -1, 1),
    };
}

/**
 * A shake is two acceleration peaks above (gravity + threshold) within
 * windowMs; consecutive samples of one swing count once (peakGapMs). After a
 * shake the detector sleeps for cooldownMs. Pure: push(magnitude, nowMs) → boolean.
 */
export function createShakeDetector({ threshold = 12, gravity = 9.8, windowMs = 500, cooldownMs = 1200, peakGapMs = 90 } = {}) {
    let peaks = [];
    let lastAbove = -Infinity;
    let lastFire = -Infinity;
    return {
        push(magnitude, now) {
            if (magnitude - gravity <= threshold) return false;
            const newPeak = now - lastAbove >= peakGapMs;
            lastAbove = now;
            if (now - lastFire < cooldownMs) return false;
            if (!newPeak) return false;
            peaks = peaks.filter((t) => now - t <= windowMs);
            peaks.push(now);
            if (peaks.length < 2) return false;
            peaks = [];
            lastFire = now;
            return true;
        },
    };
}

// ── The shared store ──────────────────────────────────────────────────────

const view = { x: STATIC_LIGHT.x, y: STATIC_LIGHT.y, live: false, mode: 'idle' };
const tiltSubs = new Set();
const metaSubs = new Set();
const SERVER_META = { live: false, canAsk: false };

const s = {
    refs: 0,
    startedAt: 0,
    timer: 0,
    raf: 0,
    last: 0,
    tx: STATIC_LIGHT.x,
    ty: STATIC_LIGHT.y,
    gx: 0,
    gy: 1,
    sawReading: false,
    windowOver: false,
    granted: false,
    denied: false,
    sweep: false,
    meta: SERVER_META,
};

function hasPermissionApi() {
    return typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';
}

function screenAngle() {
    try {
        return screen.orientation?.angle ?? window.orientation ?? 0;
    } catch {
        return 0;
    }
}

function updateMeta() {
    const live = s.sawReading;
    const canAsk = s.windowOver && !live && !s.denied && !s.granted && hasPermissionApi();
    if (live === s.meta.live && canAsk === s.meta.canAsk) return;
    s.meta = { live, canAsk };
    metaSubs.forEach((fn) => fn());
}

function notifyTilt() {
    tiltSubs.forEach((fn) => fn(view));
}

function frame(now) {
    s.raf = 0;
    if (!tiltSubs.size) return;
    const dt = s.last ? Math.min((now - s.last) / 1000, 0.1) : 1 / 60;
    s.last = now;
    if (s.sweep) {
        const t = (now - s.startedAt) / 1000;
        s.tx = 0.7 * Math.sin(t * 0.9);
        s.ty = 0.5 * Math.sin(t * 0.62 + 1);
    }
    const k = 1 - Math.exp(-dt * 14);
    view.x += (s.tx - view.x) * k;
    view.y += (s.ty - view.y) * k;
    notifyTilt();
    if (s.sweep || Math.abs(s.tx - view.x) + Math.abs(s.ty - view.y) > 0.0008) kick();
}

function kick() {
    if (s.raf || typeof requestAnimationFrame !== 'function') return;
    s.raf = requestAnimationFrame(frame);
}

function onOrientation(e) {
    if (e.beta == null || e.gamma == null) return;
    const { gx, gy, nz } = deviceFrame(e.beta, e.gamma, screenAngle());
    const t = tiltFromOrientation(e.beta, e.gamma, screenAngle());
    s.tx = t.x;
    s.ty = t.y;
    s.sweep = false;
    // Phone flat on a table: no meaningful "down" on screen, keep the last one.
    if (Math.hypot(gx, gy) > 0.2) {
        const len = Math.hypot(gx, gy) || 1;
        s.gx += (gx / len - s.gx) * 0.25;
        s.gy += (gy / len - s.gy) * 0.25;
    } else if (nz > 0.9) {
        s.gx += (0 - s.gx) * 0.25;
        s.gy += (1 - s.gy) * 0.25;
    }
    if (!s.sawReading) {
        s.sawReading = true;
        view.live = true;
        view.mode = 'sensor';
        updateMeta();
    }
    kick();
}

function onPointer(e) {
    if (s.sawReading || e.pointerType !== 'mouse') return;
    view.mode = 'pointer';
    s.tx = clamp((e.clientX / (window.innerWidth || 1) - 0.5) * 2, -1, 1);
    s.ty = clamp((e.clientY / (window.innerHeight || 1) - 0.5) * 2, -1, 1);
    kick();
}

function onWindowOver() {
    s.timer = 0;
    s.windowOver = true;
    updateMeta();
    if (!s.sawReading && view.mode === 'idle') {
        let finePointer = false;
        try { finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch { }
        if (!finePointer) {
            s.sweep = true;
            view.mode = 'sweep';
            kick();
        }
    }
}

function start() {
    s.startedAt = typeof performance !== 'undefined' ? performance.now() : 0;
    s.last = 0;
    try { s.denied = window.sessionStorage.getItem(DENIED_KEY) === '1'; } catch { }
    if (prefersReducedMotion()) {
        s.tx = STATIC_LIGHT.x;
        s.ty = STATIC_LIGHT.y;
        view.x = s.tx;
        view.y = s.ty;
        view.mode = 'static';
        return;
    }
    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('pointermove', onPointer, { passive: true });
    view.live = s.sawReading;
    if (s.sawReading) {
        view.mode = 'sensor';
        s.windowOver = true;
    } else {
        view.mode = 'idle';
        s.windowOver = false;
        s.timer = window.setTimeout(onWindowOver, LIVE_WINDOW_MS);
    }
    updateMeta();
}

function stop() {
    window.removeEventListener('deviceorientation', onOrientation);
    window.removeEventListener('pointermove', onPointer);
    window.clearTimeout(s.timer);
    s.timer = 0;
    if (s.raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(s.raf);
    s.raf = 0;
    s.sweep = false;
}

function retain() {
    if (typeof window === 'undefined') return;
    s.refs += 1;
    if (s.refs === 1) start();
}

function release() {
    if (typeof window === 'undefined') return;
    s.refs = Math.max(0, s.refs - 1);
    if (s.refs === 0) stop();
}

/** fn({ x, y, live, mode }) once now and then every frame the light moves. Do not keep the object. */
export function subscribeTilt(fn) {
    retain();
    tiltSubs.add(fn);
    fn(view);
    kick();
    return () => {
        tiltSubs.delete(fn);
        release();
    };
}

/** The unit "down" vector on screen, (0, 1) until a phone reports its orientation. */
export function getGravity() {
    return { gx: s.gx, gy: s.gy };
}

/**
 * Ask for motion access on iOS (and Chrome when it starts asking). Calls both
 * requestPermissions in the same synchronous turn, so call it directly from
 * the tap handler. Resolves 'granted' | 'denied' | 'unsupported'.
 */
export function askTiltPermission() {
    const calls = [];
    const attempt = (Ctor) => {
        if (typeof Ctor?.requestPermission !== 'function') return;
        try {
            calls.push(Ctor.requestPermission());
        } catch (error) {
            calls.push(Promise.reject(error));
        }
    };
    attempt(typeof DeviceOrientationEvent !== 'undefined' ? DeviceOrientationEvent : null);
    attempt(typeof DeviceMotionEvent !== 'undefined' ? DeviceMotionEvent : null);
    if (!calls.length) return Promise.resolve('unsupported');
    return Promise.allSettled(calls).then((results) => {
        const granted = results.some((r) => r.status === 'fulfilled' && r.value === 'granted');
        if (granted) {
            s.granted = true;
        } else {
            s.denied = true;
            try { window.sessionStorage.setItem(DENIED_KEY, '1'); } catch { }
        }
        updateMeta();
        return granted ? 'granted' : 'denied';
    });
}

// ── React ─────────────────────────────────────────────────────────────────

function subscribeMeta(fn) {
    retain();
    metaSubs.add(fn);
    return () => {
        metaSubs.delete(fn);
        release();
    };
}
const getMeta = () => s.meta;
const getServerMeta = () => SERVER_META;

export function useTilt() {
    const meta = useSyncExternalStore(subscribeMeta, getMeta, getServerMeta);
    return { x: view.x, y: view.y, live: meta.live, canAsk: meta.canAsk, ask: askTiltPermission };
}

/** Writes --ed-tx / --ed-ty (unitless, -1..1) on ref.current whenever the light moves. */
export function useTiltVars(ref, enabled = true) {
    useEffect(() => {
        const el = ref.current;
        if (!enabled || !el) return undefined;
        return subscribeTilt((state) => {
            el.style.setProperty('--ed-tx', state.x.toFixed(3));
            el.style.setProperty('--ed-ty', state.y.toFixed(3));
        });
    }, [ref, enabled]);
}

/** Keeps the sensors on while mounted; returns getGravity (stable, read it every frame). */
export function useGravity() {
    useEffect(() => {
        retain();
        return release;
    }, []);
    return getGravity;
}

let shakesThisVisit = 0;

/**
 * onShake(fn, { max = 5 }) → unsubscribe. fn fires on a shake (twice
 * |a incl. gravity| − 9.8 > 12 m/s² inside 500 ms), at most once per 1.2 s and
 * `max` times per visit across all callers. Silent under reduced motion.
 */
export function onShake(fn, { max = 5, ...detectorOptions } = {}) {
    if (typeof window === 'undefined' || prefersReducedMotion()) return () => { };
    const detector = createShakeDetector(detectorOptions);
    const onMotion = (e) => {
        const a = e.accelerationIncludingGravity;
        if (!a || a.x == null || a.y == null) return;
        if (shakesThisVisit >= max) return;
        if (detector.push(Math.hypot(a.x, a.y, a.z || 0), performance.now())) {
            shakesThisVisit += 1;
            fn();
        }
    };
    window.addEventListener('devicemotion', onMotion, { passive: true });
    return () => window.removeEventListener('devicemotion', onMotion);
}
