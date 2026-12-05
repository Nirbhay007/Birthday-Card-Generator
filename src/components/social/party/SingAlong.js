'use client';

import { useEffect, useRef, useState } from 'react';
import { Music2, X } from 'lucide-react';

const AUDIO_DUCK_EVENT = 'bgen:audio_duck';
// Notes 0-5, 6-11, 12-18 and 19-24 of POLYPHONIC_BIRTHDAY are the four lines.
const LINE_NOTES = [[0, 6], [6, 12], [12, 19], [19, 25]];
const FALLBACK_BEAT_SEC = 60 / 110;
// The melody is scheduled this far ahead of the downbeat (schedulePolyphonicMelody starts 60 ms in).
const SCHEDULE_AHEAD_MS = 60;

let singContext = null;

/**
 * The AudioContext the sing-along plays through, made (and resumed) inside a
 * gesture: PartyLayer calls this when someone joins or taps. Returns it, or
 * null where Web Audio does not exist.
 */
export function unlockSingAudio() {
    try {
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return null;
        if (!singContext || singContext.state === 'closed') singContext = new Context();
        if (singContext.state === 'suspended') singContext.resume().catch(() => {});
    } catch {
        return singContext;
    }
    return singContext;
}

function duck(on) {
    try {
        window.dispatchEvent(new CustomEvent(AUDIO_DUCK_EVENT, { detail: { on } }));
    } catch {
        // no window events: nothing to duck
    }
}

/** { beatSec, starts: [ms offset of each line], totalMs } from the synth's own score and tempo. */
function timeline(synth, preset) {
    const tempo = synth?.SYNTH_PRESETS?.[preset]?.tempo;
    const beatSec = tempo ? 60 / tempo : FALLBACK_BEAT_SEC;
    const score = synth?.POLYPHONIC_BIRTHDAY;
    if (!score) return { beatSec, starts: [0, 3300, 6600, 9900], totalMs: 13800 };
    let beats = 0;
    const starts = [];
    for (const [from, to] of LINE_NOTES) {
        starts.push(Math.round(beats * beatSec * 1000));
        for (let i = from; i < to; i += 1) beats += score[i][1];
    }
    return { beatSec, starts, totalMs: Math.round(beats * beatSec * 1000) + 700 };
}

/**
 * SingAlong({ at, serverNow, name, music, onDone })
 *
 * "Happy Birthday" together, started by the host. `at` is the room's start
 * time (server ms), `serverNow()` the synced clock. Everyone's phone counts
 * 3-2-1, then plays the card's own synth preset (else the music box) from
 * synth.js at `at` on its own clock, with the lyrics lit line by line. The card's
 * music is ducked meanwhile (bgen:audio_duck); AudioPlayer is untouched.
 * Where Web Audio is not running yet (no gesture so far), the words still go,
 * without sound. Lyrics are text in a polite live region and every motion is
 * a plain swap under reduced motion. `name` is the birthday person, in the
 * third line.
 */
export default function SingAlong({ at, serverNow, name, music, onDone }) {
    // 3 | 2 | 1 | 'line0'..'line3' | 'end' | null (a beat before the count)
    const [step, setStep] = useState(() => {
        const left = at - serverNow();
        return left > 2000 ? 3 : left > 1000 ? 2 : left > 0 ? 1 : null;
    });
    const [quiet, setQuiet] = useState(false);
    const doneRef = useRef(onDone);
    const clockRef = useRef(serverNow);
    useEffect(() => {
        doneRef.current = onDone;
        clockRef.current = serverNow;
    });

    useEffect(() => {
        let alive = true;
        const timers = [];
        let stopMelody = null;
        let ducked = false;
        const later = (fn, ms) => timers.push(window.setTimeout(() => alive && fn(), Math.max(0, ms)));

        const startAt = Date.now() + (at - clockRef.current());
        const untilStart = startAt - Date.now();
        if (untilStart < -1500) {
            // The song is already well under way (a late join): there is nothing to sing along to.
            later(() => doneRef.current?.(), 0);
            return () => { alive = false; timers.forEach(window.clearTimeout); };
        }

        duck(true);
        ducked = true;
        const preset = music && music !== 'off' ? music : 'musicbox';
        const synthReady = import('@/lib/synth').catch(() => null);

        later(() => setStep(3), untilStart - 3000);
        later(() => setStep(2), untilStart - 2000);
        later(() => setStep(1), untilStart - 1000);

        const finish = () => {
            if (ducked) duck(false);
            ducked = false;
            setStep('end');
            later(() => doneRef.current?.(), 1200);
        };

        synthReady.then((synth) => {
            if (!alive) return;
            const key = synth?.SYNTH_PRESETS?.[preset] ? preset : 'musicbox';
            const plan = timeline(synth, key);
            const wait = startAt - Date.now();
            plan.starts.forEach((offset, line) => later(() => setStep(`line${line}`), wait + offset));
            later(finish, wait + plan.totalMs);

            const ctx = singContext;
            if (synth && ctx && ctx.state === 'running') {
                later(() => {
                    try {
                        stopMelody = synth.schedulePolyphonicMelody(ctx, key, () => {});
                    } catch {
                        stopMelody = null;
                    }
                }, wait - SCHEDULE_AHEAD_MS);
            } else {
                setQuiet(true);
            }
        });

        return () => {
            alive = false;
            timers.forEach(window.clearTimeout);
            try { stopMelody?.(); } catch { /* already stopped */ }
            if (ducked) duck(false);
        };
    }, [at, music]);

    const who = (name || 'you').slice(0, 24);
    const lines = ['Happy birthday to you', 'Happy birthday to you', `Happy birthday dear ${who}`, 'Happy birthday to you'];
    const line = typeof step === 'string' && step.startsWith('line') ? Number(step.slice(4)) : -1;
    const counting = typeof step === 'number';

    return (
        <div
            className="pointer-events-none fixed inset-x-0 z-[47] flex justify-center px-3"
            style={{ top: 'calc(max(64px, env(safe-area-inset-top) + 56px) + var(--ribbon-h, 0px))' }}
        >
            <section aria-label="Sing together" className="bgc-solid pointer-events-auto relative w-full max-w-[420px] rounded-3xl px-5 py-4 text-center shadow-lift">
                <button
                    type="button"
                    onClick={() => doneRef.current?.()}
                    aria-label="Stop singing"
                    className="bgc-focus bgc-muted absolute right-1 top-1 grid h-11 w-11 place-items-center rounded-full"
                >
                    <X size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <p className="bgc-muted m-0 flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em]">
                    <Music2 size={14} strokeWidth={1.75} aria-hidden="true" />
                    Sing together
                </p>
                {counting ? (
                    <p key={step} className="bgen-sing-count bgc-heading m-0 mt-1 text-6xl font-bold leading-none" role="status" aria-live="polite">
                        {step}
                    </p>
                ) : step === null ? (
                    <p className="bgc-muted m-0 mt-3 text-base" role="status">Get ready</p>
                ) : (
                    <p className="bgc-heading m-0 mt-2 text-xl font-bold leading-snug [overflow-wrap:anywhere]" role="status" aria-live="polite">
                        {step === 'end' ? 'Happy birthday!' : lines[line]}
                    </p>
                )}
                {!counting && step !== null && step !== 'end' ? (
                    <ol className="m-0 mt-3 flex list-none flex-col gap-0.5 p-0 text-sm" aria-hidden="true">
                        {lines.map((text, index) => (
                            <li key={index} className="bgen-sing-line bgc-muted" style={{ opacity: index === line ? 1 : 0.45, fontWeight: index === line ? 700 : 500 }}>
                                {text}
                            </li>
                        ))}
                    </ol>
                ) : null}
                {quiet && !counting ? (
                    <p className="bgc-muted m-0 mt-3 text-xs">Your sound was off when it started, so you get the words only.</p>
                ) : null}
            </section>
        </div>
    );
}
