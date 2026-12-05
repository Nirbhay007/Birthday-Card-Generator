/**
 * Celebration sound effects, synthesised in the browser with Web Audio.
 * No audio files, no network, no running cost: party poppers, a cheering
 * crowd, bell chimes, a dhol groove, sleigh bells, firework crackle and a
 * soft pop for love taps. Look-aware: playMoment(kind, theme) picks the
 * scale, the timbre and one signature extra per look (New Year fireworks,
 * Christmas sleigh bells, Diwali dhol, Space whoosh, Superhero fanfare...).
 *
 * Rules this module keeps:
 *  - The AudioContext is created and resumed only inside a user gesture
 *    (unlockSfx(), called by CelebrationSounds from pointer / key events), so
 *    no browser autoplay warning and no sound before the recipient taps.
 *  - One master gain at 0.45 into a compressor, so stacked effects never clip.
 *  - No storms: each kind has a minimum gap, a louder moment suppresses a
 *    quieter one while it rings (candles > gift > open > love), and love taps
 *    are dropped when too many voices are alive.
 *  - Nothing plays while the tab is hidden.
 *
 * Moments: 'open' (gift opened), 'candles' (candles blown out), 'gift' (secret
 * gift revealed), 'love' (heart tap), and the opening (edition) cues 'whoosh'
 * (a swoosh of air), 'paper' (card stock rustling), 'land' (a soft landing)
 * and 'heartbeat' (a quiet lub-dub, timed to the vibration pattern in
 * lib/editions/haptics.js). Style follows src/lib/synth.js (oscillators,
 * shared noise buffer, exponential decays).
 */

const MASTER_GAIN = 0.45; // brief: master <= 0.5
const FLOOR = 0.0001; // exponential ramps need a positive target
export const SFX_KINDS = ['open', 'candles', 'gift', 'love', 'whoosh', 'paper', 'land', 'heartbeat'];

// The opening cues rank with 'open': they start in the same tap as the gift's
// own sound and must not be muted by it.
const PRIORITY = { love: 0, open: 1, whoosh: 1, paper: 1, land: 1, heartbeat: 1, gift: 2, candles: 3 };
const MIN_GAP_MS = { love: 110, open: 1200, gift: 1500, candles: 2500, whoosh: 500, paper: 250, land: 700, heartbeat: 1500 };
// How long a moment keeps quieter ones out (most of its audible length).
const BUSY_MS = { love: 120, open: 800, gift: 1300, candles: 3400, whoosh: 300, paper: 200, land: 300, heartbeat: 150 };
const MAX_VOICES_FOR_LOVE = 48;

// ── Context ───────────────────────────────────────────────────────────────

let ctx = null;
let master = null;
let comp = null;
let noiseBuf = null;
const panners = new Map();
let active = 0;
let busyUntil = 0;
let busyPriority = -1;
const lastAt = {};

function ContextClass() {
    if (typeof window === 'undefined') return null;
    return window.AudioContext || window.webkitAudioContext || null;
}

/**
 * Create (first call) and resume the context. Call from a user-gesture
 * handler. Returns true when the context is running right now; a resume that
 * is still settling returns false, and a later call (the next gesture) sees
 * the running state.
 */
export function unlockSfx() {
    try {
        if (!ctx) {
            const Ctx = ContextClass();
            if (!Ctx) return false;
            ctx = new Ctx();
            comp = ctx.createDynamicsCompressor();
            comp.threshold.value = -14;
            comp.knee.value = 12;
            comp.ratio.value = 6;
            comp.attack.value = 0.003;
            comp.release.value = 0.2;
            comp.connect(ctx.destination);
            newMaster();
        }
        if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume?.().catch(() => { });
        return ctx.state === 'running';
    } catch {
        return false;
    }
}

// One master gain (<= 0.5) into the compressor. stopSfx() swaps in a fresh one.
function newMaster() {
    master = ctx.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(comp);
    panners.clear();
}

export function isSfxReady() {
    return !!ctx && ctx.state === 'running';
}

/**
 * Silence anything still ringing (unmount, tab hidden); the context stays.
 * Voices already scheduled keep feeding the old master, which is faded out
 * and cut loose, so nothing comes back when new sounds start.
 */
export function stopSfx() {
    if (!ctx || !master) return;
    try {
        const old = master;
        old.gain.cancelScheduledValues(ctx.currentTime);
        old.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
        setTimeout(() => { try { old.disconnect(); } catch { } }, 250);
        newMaster();
    } catch { }
    busyUntil = 0;
    busyPriority = -1;
}

const rnd = (a, b) => a + Math.random() * (b - a);

function noise() {
    if (noiseBuf && noiseBuf.sampleRate === ctx.sampleRate) return noiseBuf;
    const len = Math.floor(ctx.sampleRate * 2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    return noiseBuf;
}

function track(source) {
    active += 1;
    source.onended = () => { active = Math.max(0, active - 1); };
}

// A destination for one voice: optionally panned (where StereoPanner exists).
// Panners are shared per fifth of the stereo field instead of one per voice.
function dest(pan) {
    if (!pan || typeof ctx.createStereoPanner !== 'function') return master;
    const key = Math.max(-5, Math.min(5, Math.round(pan * 5)));
    if (!key) return master;
    let p = panners.get(key);
    if (!p) {
        p = ctx.createStereoPanner();
        p.pan.value = key / 5;
        p.connect(master);
        panners.set(key, p);
    }
    return p;
}

// ── Voices ────────────────────────────────────────────────────────────────

/** One oscillator with a fast attack and an exponential decay. */
function tone(t, { freq, endFreq, type = 'sine', gain: peak = 0.2, attack = 0.004, dur = 0.3, pan = 0, lp = 0 }) {
    const gain = Math.max(peak, FLOOR * 2); // a ramp from 0 is meaningless
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + attack + dur * 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(FLOOR, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(FLOOR, t + attack + dur);
    o.connect(g);
    let tail = g;
    if (lp) {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = lp;
        g.connect(f);
        tail = f;
    }
    tail.connect(dest(pan));
    o.start(t);
    o.stop(t + attack + dur + 0.05);
    track(o);
}

/** A filtered noise burst (claps, cracks, hiss, sweeps). */
function hiss(t, { dur = 0.1, gain: peak = 0.2, type = 'bandpass', freq = 2000, endFreq, q = 1, attack = 0.002, pan = 0 }) {
    const gain = Math.max(peak, FLOOR * 2);
    const s = ctx.createBufferSource();
    s.buffer = noise();
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (endFreq) f.frequency.exponentialRampToValueAtTime(endFreq, t + attack + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(FLOOR, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(FLOOR, t + attack + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest(pan));
    s.start(t, rnd(0, 1), attack + dur + 0.05);
    track(s);
}

// Bell partials: [frequency ratio, gain, decay fraction]. Inharmonic ratios
// make a glockenspiel / sparkle; 'soft' is breathy and long; 'pluck' is a
// short marimba-ish note for the kids' looks; 'coin' is the arcade blip.
const TIMBRES = {
    bell: [[1, 1, 1], [2.76, 0.42, 0.55], [5.4, 0.2, 0.32], [8.93, 0.09, 0.2]],
    soft: [[1, 1, 1], [2, 0.24, 0.7], [3, 0.12, 0.5]],
    pluck: [[1, 1, 0.5], [2.01, 0.3, 0.3], [3.02, 0.12, 0.2]],
};

function bell(t, freq, { kind = 'bell', dur = 0.9, gain = 0.2, pan = 0 } = {}) {
    if (kind === 'coin') {
        tone(t, { freq, type: 'square', gain: gain * 0.5, dur: 0.07, pan, lp: 5000 });
        tone(t + 0.07, { freq: freq * 1.335, type: 'square', gain: gain * 0.5, dur: 0.2, pan, lp: 5000 });
        return;
    }
    for (const [ratio, g, decay] of TIMBRES[kind] || TIMBRES.bell) {
        const f = freq * ratio;
        if (f > 11000) continue;
        tone(t, { freq: f, gain: gain * g, dur: dur * decay, pan });
    }
}

const noteHz = (root, semis) => root * 2 ** (semis / 12);

/** An upward run through the look's scale. */
function run(look, t, count, gap, { start = 0, gain = 0.16, dur = 0.8 } = {}) {
    for (let i = 0; i < count; i += 1) {
        const idx = start + i;
        const octave = Math.floor(idx / look.scale.length);
        const semis = look.scale[idx % look.scale.length] + 12 * octave;
        bell(t + i * gap, noteHz(look.root, semis), { kind: look.bell, gain, dur, pan: (i % 2 ? 0.25 : -0.25) });
    }
}

/** Party popper: crack, thump, a pitch blip and a little confetti tinkle. */
function popper(t, { pan = 0, pitch = 1, level = 1 } = {}) {
    hiss(t, { dur: 0.09, gain: 0.5 * level, type: 'bandpass', freq: 1900 * pitch, q: 0.9, pan });
    hiss(t, { dur: 0.05, gain: 0.28 * level, type: 'highpass', freq: 5000, pan });
    tone(t, { freq: 190, endFreq: 55, gain: 0.45 * level, dur: 0.09, pan });
    tone(t + 0.012, { freq: 900 * pitch, endFreq: 2600 * pitch, gain: 0.1 * level, dur: 0.07, pan });
    for (let i = 0; i < 5; i += 1) {
        hiss(t + 0.08 + i * 0.05 + rnd(0, 0.03), { dur: 0.02, gain: 0.04 * level, type: 'bandpass', freq: 5200 + rnd(0, 2500), q: 6, pan });
    }
}

/**
 * Cheering crowd, 2 to 3 s: a band-passed noise bed with a slow swell and
 * amplitude modulation, a few "whoo" voices through vowel formants, and
 * applause (many tiny noise claps, densest in the middle).
 */
function cheer(t, { dur = 2.6, level = 1, pitch = 1 } = {}) {
    const bed = ctx.createBufferSource();
    bed.buffer = noise();
    bed.loop = true;
    const lo = ctx.createBiquadFilter();
    lo.type = 'bandpass';
    lo.frequency.value = 700;
    lo.Q.value = 0.9;
    const hi = ctx.createBiquadFilter();
    hi.type = 'bandpass';
    hi.frequency.value = 1900;
    hi.Q.value = 1.1;
    const env = ctx.createGain();
    env.gain.setValueAtTime(FLOOR, t);
    env.gain.linearRampToValueAtTime(0.2 * level, t + 0.55);
    env.gain.setValueAtTime(0.2 * level, t + dur * 0.55);
    env.gain.exponentialRampToValueAtTime(FLOOR, t + dur);
    const am = ctx.createGain();
    am.gain.value = 0.75;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 6.5;
    const depth = ctx.createGain();
    depth.gain.value = 0.25;
    lfo.connect(depth);
    depth.connect(am.gain);
    bed.connect(lo);
    bed.connect(hi);
    lo.connect(env);
    hi.connect(env);
    env.connect(am);
    am.connect(master);
    bed.start(t, rnd(0, 0.5), dur + 0.1);
    lfo.start(t);
    lfo.stop(t + dur + 0.1);
    track(bed);

    for (let i = 0; i < 6; i += 1) {
        const start = t + 0.05 + rnd(0, 0.55);
        const len = 0.7 + rnd(0, 0.6);
        const f0 = (300 + rnd(0, 130)) * pitch;
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f0, start);
        o.frequency.exponentialRampToValueAtTime(f0 * 1.5, start + len * 0.6);
        const f1 = ctx.createBiquadFilter();
        f1.type = 'bandpass';
        f1.frequency.value = 800;
        f1.Q.value = 2.5;
        const f2 = ctx.createBiquadFilter();
        f2.type = 'bandpass';
        f2.frequency.value = 1250;
        f2.Q.value = 3;
        const g = ctx.createGain();
        g.gain.setValueAtTime(FLOOR, start);
        g.gain.linearRampToValueAtTime(0.045 * level, start + 0.1);
        g.gain.exponentialRampToValueAtTime(FLOOR, start + len);
        o.connect(f1);
        o.connect(f2);
        f1.connect(g);
        f2.connect(g);
        g.connect(dest(rnd(-0.6, 0.6)));
        o.start(start);
        o.stop(start + len + 0.05);
        track(o);
    }

    const claps = 34;
    for (let i = 0; i < claps; i += 1) {
        // sin() puts most claps mid-swell.
        const u = Math.sin(Math.random() * Math.PI * 0.5 + Math.PI * 0.25);
        hiss(t + 0.15 + u * (dur - 0.5) * Math.random(), { dur: 0.018 + rnd(0, 0.02), gain: (0.04 + rnd(0, 0.06)) * level, type: 'bandpass', freq: 2200 + rnd(0, 1200), q: 0.7, pan: rnd(-0.7, 0.7) });
    }
}

/** Dhol: bass (dagga) and treble (tilli) hits on an eighth-note grid, 2 bars. */
function dholHit(t, kind, g) {
    if (kind === 'D' || kind === 'B') {
        tone(t, { freq: 150, endFreq: 70, gain: 0.55 * g, dur: 0.28 });
        tone(t, { freq: 300, endFreq: 140, type: 'triangle', gain: 0.1 * g, dur: 0.08 });
        hiss(t, { dur: 0.03, gain: 0.16 * g, type: 'lowpass', freq: 900 });
    }
    if (kind === 'T' || kind === 'B') {
        hiss(t, { dur: 0.06, gain: 0.26 * g, type: 'bandpass', freq: 3200, q: 1.4 });
        tone(t, { freq: 520, endFreq: 420, type: 'triangle', gain: 0.08 * g, dur: 0.09 });
    }
}
const DHOL_BARS = ['D.TTD.T.', 'D.TTDTBB'];
function dhol(t, { bpm = 136, level = 1, bars = 2 } = {}) {
    const step = 60 / bpm / 2;
    for (let bar = 0; bar < bars; bar += 1) {
        const pattern = DHOL_BARS[bar % DHOL_BARS.length];
        for (let i = 0; i < pattern.length; i += 1) {
            if (pattern[i] === '.') continue;
            // The second bar tapers so the groove rides out under the cheer.
            const taper = bar === bars - 1 ? 1 - (i / pattern.length) * 0.35 : 1;
            dholHit(t + (bar * pattern.length + i) * step, pattern[i], level * taper);
        }
    }
}

/** Sleigh bells: a shaken cluster of small metal partials, swelling and fading. */
function sleigh(t, { dur = 1.1, level = 1 } = {}) {
    const n = Math.round(dur / 0.07);
    const partials = [3150, 4230, 5370, 7010];
    for (let i = 0; i < n; i += 1) {
        const tt = t + i * 0.07 + rnd(0, 0.02);
        const swell = Math.sin((i / Math.max(1, n - 1)) * Math.PI) ** 0.6;
        const g = (0.5 + rnd(0, 0.5)) * swell * level;
        for (const f of partials) tone(tt, { freq: f * rnd(0.985, 1.015), gain: 0.04 * g, dur: 0.1 + rnd(0, 0.08), pan: rnd(-0.4, 0.4) });
        hiss(tt, { dur: 0.06, gain: 0.07 * g, type: 'bandpass', freq: 6200, q: 2.5 });
    }
}

/** A firework: rising whistle, a low boom, then crackle that thins out. */
function fireworks(t, { dur = 2.2, level = 1 } = {}) {
    tone(t, { freq: 500, endFreq: 2400, gain: 0.06 * level, attack: 0.05, dur: 0.5 });
    const boom = t + 0.55;
    tone(boom, { freq: 110, endFreq: 38, gain: 0.55 * level, dur: 0.5 });
    hiss(boom, { dur: 0.35, gain: 0.3 * level, type: 'lowpass', freq: 700, endFreq: 150 });
    const ticks = 34;
    for (let i = 0; i < ticks; i += 1) {
        const at = boom + 0.1 + (Math.random() ** 1.6) * Math.max(0.4, dur - 0.7);
        hiss(at, { dur: 0.012 + rnd(0, 0.02), gain: (0.05 + rnd(0, 0.09)) * level, type: 'highpass', freq: 3000 + rnd(0, 3000), pan: rnd(-0.6, 0.6) });
    }
}

/** Soft pop for love taps: a short rising bubble. */
function softPop(t, pitch = 1) {
    tone(t, { freq: 480 * pitch, endFreq: 820 * pitch, gain: 0.15, dur: 0.07, attack: 0.002 });
    hiss(t, { dur: 0.02, gain: 0.04, type: 'highpass', freq: 2600 });
}

function whoosh(t, level = 1) {
    hiss(t, { dur: 0.55, gain: 0.2 * level, type: 'bandpass', freq: 250, endFreq: 3200, q: 1.2, attack: 0.15 });
}

function boing(t, level = 1) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(260, t);
    o.frequency.exponentialRampToValueAtTime(560, t + 0.09);
    o.frequency.exponentialRampToValueAtTime(300, t + 0.26);
    const g = ctx.createGain();
    g.gain.setValueAtTime(FLOOR, t);
    g.gain.linearRampToValueAtTime(0.16 * level, t + 0.01);
    g.gain.exponentialRampToValueAtTime(FLOOR, t + 0.3);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + 0.35);
    track(o);
}

/** Card stock: a quick run of tiny filtered-noise crackles, like a pop-up card unfolding. */
function paperRustle(t, { level = 1 } = {}) {
    hiss(t, { dur: 0.1, gain: 0.07 * level, type: 'lowpass', freq: 1400, endFreq: 500 });
    let at = t;
    for (let i = 0; i < 9; i += 1) {
        at += 0.012 + rnd(0, 0.04);
        hiss(at, { dur: 0.012 + rnd(0, 0.03), gain: (0.04 + rnd(0, 0.07)) * level, type: 'bandpass', freq: 2600 + rnd(0, 3200), q: 0.8, pan: rnd(-0.3, 0.3) });
    }
}

/** A soft landing: a muted thud with a short slide of paper after it. */
function softLand(t, level = 1) {
    tone(t, { freq: 150, endFreq: 62, gain: 0.34 * level, dur: 0.16, lp: 600 });
    hiss(t, { dur: 0.09, gain: 0.12 * level, type: 'lowpass', freq: 900, endFreq: 300 });
    hiss(t + 0.07, { dur: 0.16, gain: 0.05 * level, type: 'bandpass', freq: 3400, endFreq: 1800, q: 0.9, attack: 0.04 });
}

/**
 * One lub-dub: a low thump, then a lighter one 160 ms later. The harmonic an
 * octave and a bit above keeps it audible on a phone speaker, which cannot
 * reproduce 50 Hz.
 */
function lubDub(t, level = 1) {
    tone(t, { freq: 64, endFreq: 42, gain: 0.34 * level, attack: 0.008, dur: 0.14, lp: 240 });
    tone(t, { freq: 140, endFreq: 90, gain: 0.07 * level, attack: 0.008, dur: 0.1, lp: 420 });
    tone(t + 0.16, { freq: 72, endFreq: 46, gain: 0.26 * level, attack: 0.008, dur: 0.12, lp: 240 });
    tone(t + 0.16, { freq: 150, endFreq: 100, gain: 0.05 * level, attack: 0.008, dur: 0.09, lp: 420 });
}

/** Superhero fanfare: four bright saw notes through a low-pass, the last held. */
function fanfare(t, level = 1) {
    [[0, 0.1], [4, 0.1], [7, 0.1], [12, 0.55]].forEach(([semis, len], i) => {
        tone(t + i * 0.11, { freq: noteHz(261.63, semis), type: 'sawtooth', gain: 0.1 * level, attack: 0.01, dur: len, lp: 2300 });
    });
    tone(t + 0.33, { freq: noteHz(130.81, 12), type: 'square', gain: 0.05 * level, attack: 0.01, dur: 0.55, lp: 1400 });
}

/** A comic impact: low thump plus a short noise slap. */
function pow(t, level = 1) {
    tone(t, { freq: 120, endFreq: 45, gain: 0.5 * level, dur: 0.22 });
    hiss(t, { dur: 0.12, gain: 0.25 * level, type: 'bandpass', freq: 1400, q: 0.8 });
}

// ── Looks ─────────────────────────────────────────────────────────────────

const LOOK_SFX = {
    default: { root: 784, scale: [0, 2, 4, 7, 9], bell: 'bell' },
    newyear: { root: 880, scale: [0, 2, 4, 7, 9], bell: 'bell', extra: 'fireworks' },
    christmas: { root: 698.46, scale: [0, 2, 4, 5, 7, 9, 11], bell: 'bell', extra: 'sleigh' },
    // Bhairav-flavoured scale for the dhol looks.
    diwali: { root: 523.25, scale: [0, 1, 4, 5, 7, 8, 11], bell: 'bell', extra: 'dhol' },
    dino: { root: 659.25, scale: [0, 2, 4, 7, 9], bell: 'pluck', extra: 'boing' },
    space: { root: 587.33, scale: [0, 2, 4, 6, 8, 10], bell: 'soft', extra: 'whoosh' },
    superhero: { root: 523.25, scale: [0, 4, 7], bell: 'bell', extra: 'fanfare' },
    retro: { root: 987.77, scale: [0, 2, 4, 7, 9], bell: 'coin' },
};

function lookFor(theme) {
    return LOOK_SFX[theme] || LOOK_SFX.default;
}

const MOMENTS = {
    // The gift opens: one popper, a short sparkle run, and the look's accent.
    open(t, look) {
        popper(t, { level: 0.8 });
        run(look, t + 0.05, 4, 0.07, { gain: 0.13, dur: 0.7 });
        if (look.extra === 'fireworks') fireworks(t + 0.1, { dur: 1.1, level: 0.5 });
        if (look.extra === 'sleigh') sleigh(t + 0.05, { dur: 0.7, level: 0.8 });
        if (look.extra === 'dhol') { dholHit(t, 'D', 0.9); dholHit(t + 0.2, 'D', 0.9); }
        if (look.extra === 'boing') boing(t + 0.05, 0.8);
        if (look.extra === 'whoosh') whoosh(t, 0.7);
        if (look.extra === 'fanfare') fanfare(t + 0.02, 0.8);
    },
    // Candles out: poppers, the crowd, a chime run, and the look's big accent.
    candles(t, look) {
        popper(t, { pan: -0.5 });
        popper(t + 0.11, { pan: 0.45, pitch: 1.08 });
        if (look.extra !== 'dhol') popper(t + 0.23, { pan: 0, pitch: 0.94, level: 0.9 });
        cheer(t + 0.12, { dur: 2.7, level: look.extra === 'dhol' ? 0.8 : 1, pitch: look.extra === 'space' ? 1.1 : 1 });
        run(look, t + 0.3, 6, 0.075, { gain: 0.15, dur: 0.9 });
        if (look.extra === 'fireworks') fireworks(t + 0.2, { dur: 2.2 });
        if (look.extra === 'sleigh') sleigh(t + 0.2, { dur: 1.4 });
        if (look.extra === 'dhol') dhol(t + 0.1);
        if (look.extra === 'boing') { boing(t + 0.35); boing(t + 0.7, 0.8); }
        if (look.extra === 'whoosh') whoosh(t + 0.05);
        if (look.extra === 'fanfare') { fanfare(t + 0.05); pow(t + 0.05, 0.8); }
    },
    // The secret gift is revealed: a longer sparkle run and a soft pop.
    gift(t, look) {
        softPop(t, 1.1);
        run(look, t + 0.06, 6, 0.06, { gain: 0.15, dur: 1 });
        if (look.extra === 'fireworks') fireworks(t + 0.15, { dur: 1.2, level: 0.6 });
        if (look.extra === 'sleigh') sleigh(t + 0.1, { dur: 0.8, level: 0.8 });
        if (look.extra === 'dhol') { dholHit(t + 0.1, 'D', 0.9); dholHit(t + 0.32, 'T', 0.9); dholHit(t + 0.42, 'B', 1); }
        if (look.extra === 'boing') boing(t + 0.1, 0.9);
        if (look.extra === 'whoosh') whoosh(t, 0.8);
        if (look.extra === 'fanfare') fanfare(t + 0.05, 0.7);
    },
    love(t, look) {
        softPop(t, look.bell === 'pluck' ? 1.25 : 0.9 + Math.random() * 0.3);
    },
    // Opening cues (lib/editions/moments.js): a swoosh of air, card stock, a landing.
    whoosh(t) {
        whoosh(t, 0.9);
        hiss(t + 0.08, { dur: 0.4, gain: 0.05, type: 'highpass', freq: 3000, endFreq: 1200, attack: 0.12 });
    },
    paper(t) {
        paperRustle(t);
    },
    land(t) {
        softLand(t);
    },
    // Two lub-dubs, matching the vibration pattern [40,120,70,600,40,120,70].
    heartbeat(t) {
        lubDub(t, 1);
        lubDub(t + 0.83, 0.85);
    },
};

/**
 * Play the sound for a moment. Returns true when something was scheduled.
 * Safe to call at any time: no-op before unlockSfx(), while the tab is
 * hidden, for unknown kinds, or when a louder moment is still ringing.
 */
export function playMoment(kind, theme) {
    const make = MOMENTS[kind];
    if (!make || !ctx || ctx.state === 'closed') return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    // A context that is not running yet (resume still settling) would queue
    // the sound and blast it later, so wait for it only briefly.
    if (ctx.state !== 'running') {
        Promise.race([
            Promise.resolve(ctx.resume?.()).catch(() => { }),
            new Promise((resolve) => setTimeout(resolve, 250)),
        ]).then(() => {
            if (ctx && ctx.state === 'running') playMoment(kind, theme);
        });
        return false;
    }

    const now = performance.now();
    if (lastAt[kind] != null && now - lastAt[kind] < MIN_GAP_MS[kind]) return false;
    if (now < busyUntil && PRIORITY[kind] < busyPriority) return false;
    if (kind === 'love' && active > MAX_VOICES_FOR_LOVE) return false;

    lastAt[kind] = now;
    if (PRIORITY[kind] >= busyPriority || now >= busyUntil) {
        busyPriority = PRIORITY[kind];
        busyUntil = now + BUSY_MS[kind];
    }
    try {
        make(ctx.currentTime + 0.02, lookFor(theme));
        return true;
    } catch {
        return false;
    }
}
