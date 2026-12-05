'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Mic, Wind, RotateCcw, Sparkles } from 'lucide-react';
import { celebrate, haptic, prefersReducedMotion } from '@/lib/motion';
import { RAW_MIC_CONSTRAINTS, acquireAudioStream } from '@/lib/media/micBroker';

const AUDIO_DUCK_EVENT = 'bgen:audio_duck';
// The mic never stays open for good: after this long without a blow it stops
// (and the song comes back up) and the tap button is offered instead.
const LISTEN_MS = 20000;
// Browsers' voice processing treats a blow as wind noise and removes it; the
// meter needs the raw signal.
const MIC_CONSTRAINTS = RAW_MIC_CONSTRAINTS;

/**
 * Ages 1–9 get that many candles; 10 and over get number candles (styled
 * digits); anything else gets 5.
 */
export function candleSpec(age) {
    const n = typeof age === 'number' ? age : Number.parseInt(age, 10);
    if (Number.isFinite(n) && n >= 1 && n <= 9) return { digits: false, items: Array.from({ length: n }, (_, i) => i) };
    if (Number.isFinite(n) && n >= 10 && n < 1000) return { digits: true, items: String(Math.floor(n)).split('') };
    return { digits: false, items: [0, 1, 2, 3, 4] };
}

function duck(on) {
    try { window.dispatchEvent(new CustomEvent(AUDIO_DUCK_EVENT, { detail: { on } })); } catch { }
}

/**
 * The theme-aware cake. Colours come from --cake-base / --cake-frost /
 * --cake-drip / --candle-a / --candle-b on the closest [data-theme] (with
 * fallbacks, so /premium keeps working). Flames sit in two overlay rows so a
 * cake of any size costs two infinite animations.
 */
function Cake({ spec, out, cakeRef }) {
    const { digits, items } = spec;
    const flameRow = (group) => (
        <span className={`bgc-flame-row ${group ? 'bgc-flicker-b' : 'bgc-flicker-a'}`} aria-hidden="true">
            {items.map((_, i) => (
                <span key={i} className="bgc-flame-slot">
                    <span className={`bgc-flame${i % 2 === group ? '' : ' is-ghost'}`} />
                </span>
            ))}
        </span>
    );
    return (
        <div ref={cakeRef} className={`bgc-cake${digits ? ' has-digits' : ''}${out ? ' is-out' : ''}`} data-part="cake">
            <div className={`bgc-candles${digits ? ' is-digits' : ''}`}>
                {items.map((d, i) =>
                    digits ? (
                        <span key={i} className="bgc-digit">
                            {d}
                            <span className="bgc-smoke" style={{ '--d': `${i * 90}ms` }} />
                        </span>
                    ) : (
                        <span key={i} className="bgc-candle">
                            <span className="bgc-smoke" style={{ '--d': `${i * 60}ms` }} />
                        </span>
                    ),
                )}
                {flameRow(0)}
                {flameRow(1)}
            </div>
            <div className="bgc-cake-top">
                <span className="bgc-frost" />
                <span className="bgc-drip" />
            </div>
            <div className="bgc-cake-bottom">
                <span className="bgc-frost" />
                <span className="bgc-drip" />
            </div>
            <div className="bgc-plate" />
        </div>
    );
}

/**
 * CandleBlower({ onBlow, age, recipientName, sticky = false })
 *
 * Mic (blow detection) or tap. On blow: flames scale to 0 (220ms), smoke rises
 * 72px over 1.2s, haptic('candles'), celebrate('candles') from the cake.
 * The music ducks while the mic listens, and the mic always lets go: after
 * ~20s without a blow, when the page goes to the background, on Stop, on
 * unmount. Then 'Tap to blow them out instead' is the way on. `sticky` pins the controls to the
 * bottom of the screen (phones) once the candles are above the pinned panel,
 * so they never hide the flames on the way down and the flames going out
 * stay on screen. Focus follows the controls as they swap (mic → listening
 * → wish made) and a persistent status line announces the wish.
 * Labels are part of the e2e contract.
 */
export default function CandleBlower({ onBlow, age, recipientName, sticky = false }) {
    const [listening, setListening] = useState(false);
    // Why the mic is not listening, when it was asked to: 'blocked' | 'timeout'.
    const [micNote, setMicNote] = useState(null);
    const [candlesBlown, setCandlesBlown] = useState(false);
    const [pinned, setPinned] = useState(false);
    const [announce, setAnnounce] = useState('');

    const audioContextRef = useRef(null);
    const analyserRef = useRef(null);
    const microphoneRef = useRef(null);
    const streamRef = useRef(null);
    const animationFrameRef = useRef(null);
    const blownRef = useRef(false);
    const duckedRef = useRef(false);
    const startingRef = useRef(false);
    // Bumped by every stop: a start still waiting on the permission prompt
    // (or on the AudioContext) sees it changed and lets go of what it got.
    const startGenRef = useRef(0);
    const listenTimerRef = useRef(0);
    const stopListeningRef = useRef(null);
    const mountedRef = useRef(true);
    const outTimerRef = useRef(0);
    const cakeRef = useRef(null);
    const controlsRef = useRef(null);
    // The meter updates the DOM directly (scaleX): no re-render per frame.
    const volumeBarRef = useRef(null);
    const wishRef = useRef(null);
    const stopRef = useRef(null);
    // Where focus goes after the next swap ('wish' | 'stop' | 'mic'), when the
    // focused control is the one being replaced.
    const focusNextRef = useRef(null);
    const micRef = useRef(null);

    const focusInControls = () => {
        try {
            const active = document.activeElement;
            return !active || active === document.body || !!controlsRef.current?.contains(active);
        } catch {
            return false;
        }
    };

    const spec = candleSpec(age);
    const showAge = (typeof age === 'number' || (typeof age === 'string' && age !== '')) && Number(age) >= 1;

    const setDuck = (on) => {
        if (duckedRef.current === on) return;
        duckedRef.current = on;
        duck(on);
    };

    /** Let go of the mic, the audio graph and the timers (no UI state). */
    const releaseMic = () => {
        window.clearTimeout(listenTimerRef.current);
        if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
        try { microphoneRef.current?.disconnect(); } catch { }
        try { audioContextRef.current?.close(); } catch { }
        try { streamRef.current?.getTracks()?.forEach((t) => t.stop()); } catch { }
        microphoneRef.current = null;
        audioContextRef.current = null;
        analyserRef.current = null;
        streamRef.current = null;
    };

    const stopListening = () => {
        startGenRef.current += 1;
        releaseMic();
        setListening(false);
        setDuck(false);
    };

    /**
     * Bring the flames on screen before they go out. On phones the sticky
     * controls cover the bottom of the viewport, so "on screen" means above
     * them (the first view after the reveal often has the candles hidden
     * right behind the blow button). Returns true when it had to scroll.
     */
    const revealFlames = (instant) => {
        const cake = cakeRef.current;
        if (!cake || typeof window === 'undefined') return false;
        const candles = cake.querySelector('.bgc-candles') || cake;
        const r = candles.getBoundingClientRect();
        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
        if (!vh) return false;
        let floor = vh;
        if (sticky && controlsRef.current) {
            const c = controlsRef.current.getBoundingClientRect();
            if (c.top > 0 && c.top < vh) floor = c.top;
        }
        // Flame tips and their glow sit ~40px above the candles; keep the
        // flames plus the top of the candles (where the smoke starts) clear.
        const top = r.top - 40;
        if (top >= 8 && r.top + 16 <= floor - 8) return false;
        const delta = Math.round(top - Math.max(16, vh * 0.16));
        try {
            window.scrollBy({ top: delta, behavior: instant ? 'auto' : 'smooth' });
        } catch {
            window.scrollBy(0, delta);
        }
        return true;
    };

    const handleBlowOut = () => {
        if (blownRef.current) return;
        blownRef.current = true;
        const moveFocus = focusInControls();
        focusNextRef.current = moveFocus ? 'wish' : null;
        // Focus moving to the wish line announces it; otherwise the status line does.
        setAnnounce(moveFocus ? '' : 'The candles are out. Your wish is made.');
        stopListening();
        const reduce = prefersReducedMotion();
        const moved = revealFlames(reduce);
        const finish = () => {
            if (!mountedRef.current) return;
            setCandlesBlown(true);
            haptic('candles');
            celebrate('candles', { el: cakeRef.current });
            // The celebration sound effects (paid cards) listen for this.
            try { window.dispatchEvent(new CustomEvent('bgen:moment', { detail: { kind: 'candles' } })); } catch { }
            if (onBlow) onBlow();
        };
        // Let a smooth scroll land first, so the flames go out in view.
        if (moved && !reduce) outTimerRef.current = window.setTimeout(finish, 420);
        else finish();
    };

    const detectBlow = () => {
        if (!analyserRef.current) return;
        const bufferLength = analyserRef.current.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        analyserRef.current.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < bufferLength; i++) sum += dataArray[i];
        const average = sum / bufferLength;
        if (volumeBarRef.current) {
            volumeBarRef.current.style.transform = `scaleX(${Math.min((average * 2.2) / 100, 1)})`;
        }
        if (average > 35 && !blownRef.current) {
            handleBlowOut();
        } else {
            animationFrameRef.current = requestAnimationFrame(detectBlow);
        }
    };

    const startListening = async () => {
        if (startingRef.current || blownRef.current) return;
        startingRef.current = true;
        const gen = ++startGenRef.current;
        const aborted = () => gen !== startGenRef.current || blownRef.current || !mountedRef.current;
        setMicNote(null);
        // Duck the music first so the speaker does not "blow" the candles,
        // and bring the flames into view while they blow.
        setDuck(true);
        revealFlames(prefersReducedMotion());
        let stream = null;
        try {
            // A reaction recording that is live already holds the mic: share it
            // (micBroker clones its track) instead of opening a second capture.
            stream = await acquireAudioStream(MIC_CONSTRAINTS);
            if (!stream) throw new Error('No microphone');
            // The tap fallback, Stop, the page hiding or leaving won while the
            // permission prompt was up: release the mic instead of listening.
            if (aborted()) {
                try { stream.getTracks().forEach((t) => t.stop()); } catch { }
                startingRef.current = false;
                if (gen === startGenRef.current) setDuck(false);
                return;
            }
            streamRef.current = stream;
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            audioContextRef.current = ctx;
            // Created after the permission prompt, so it can start suspended
            // (iOS): without a running context the meter reads silence.
            await ctx.resume();
            if (aborted()) {
                releaseMic();
                startingRef.current = false;
                if (gen === startGenRef.current) setDuck(false);
                return;
            }
            analyserRef.current = ctx.createAnalyser();
            microphoneRef.current = ctx.createMediaStreamSource(stream);
            microphoneRef.current.connect(analyserRef.current);
            analyserRef.current.fftSize = 128;
            if (focusInControls()) focusNextRef.current = 'stop';
            setListening(true);
            listenTimerRef.current = window.setTimeout(() => {
                if (!mountedRef.current || blownRef.current) return;
                if (focusInControls()) focusNextRef.current = 'mic';
                stopListening();
                setMicNote('timeout');
                setAnnounce('Could not hear a blow. Tap to blow the candles out instead.');
            }, LISTEN_MS);
            detectBlow();
        } catch {
            // Whatever was opened is closed again, whatever failed.
            if (stream) { try { stream.getTracks().forEach((t) => t.stop()); } catch { } }
            if (gen === startGenRef.current) {
                releaseMic();
                if (mountedRef.current && !blownRef.current) setMicNote('blocked');
                setDuck(false);
            }
        }
        startingRef.current = false;
    };

    // 'Stop listening': the focused button is replaced by the mic button.
    const handleStop = () => {
        if (focusInControls()) focusNextRef.current = 'mic';
        stopListening();
    };

    const handleReplay = () => {
        blownRef.current = false;
        setCandlesBlown(false);
        setAnnounce('');
        setMicNote(null);
        if (volumeBarRef.current) volumeBarRef.current.style.transform = 'scaleX(0)';
    };

    // Move focus to the control that replaced the focused one.
    useEffect(() => {
        const next = focusNextRef.current;
        if (!next) return;
        const el = next === 'wish'
            ? (candlesBlown ? wishRef.current : null)
            : next === 'mic'
                ? (!listening && !candlesBlown ? micRef.current : null)
                : (listening ? stopRef.current : null);
        if (!el) return;
        focusNextRef.current = null;
        try { el.focus({ preventScroll: true }); } catch { }
    }, [candlesBlown, listening]);

    // Pin the controls only once the candles sit above the pinned panel
    // (or have scrolled past): pinned earlier, the panel covers the lit
    // flames while the recipient scrolls down to the cake.
    useEffect(() => {
        if (!sticky || typeof IntersectionObserver === 'undefined') return undefined;
        const candles = cakeRef.current?.querySelector('.bgc-candles');
        const controls = controlsRef.current;
        if (!candles || !controls) return undefined;
        let io = null;
        let band = -1;
        // The pinned panel's offset from the bottom: the same sum as the
        // .is-pinned `bottom` in themes.css (dock + max(12px, safe area)).
        const pinnedBottom = () => {
            try {
                const dock = parseFloat(getComputedStyle(controls).getPropertyValue('--dock-h')) || 0;
                const probe = document.createElement('div');
                probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom)';
                document.body.appendChild(probe);
                const safe = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
                probe.remove();
                return dock + Math.max(12, safe);
            } catch {
                return 12;
            }
        };
        const observe = () => {
            // Where the pinned panel's top edge would be, plus room for the flame glow.
            const next = Math.round(controls.offsetHeight + pinnedBottom() + 12);
            if (next === band && io) return;
            band = next;
            io?.disconnect();
            io = new IntersectionObserver(([entry]) => {
                const above = entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0);
                setPinned(above || entry.intersectionRatio >= 0.99);
            }, { rootMargin: `0px 0px -${band}px 0px`, threshold: [0, 0.99, 1] });
            io.observe(candles);
        };
        observe();
        const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => observe());
        ro?.observe(controls);
        window.addEventListener('resize', observe);
        return () => {
            io?.disconnect();
            ro?.disconnect();
            window.removeEventListener('resize', observe);
        };
    }, [sticky]);

    useEffect(() => {
        stopListeningRef.current = stopListening;
    });

    // The page going to the background (WhatsApp, a call, a locked screen)
    // ends the listening: the mic indicator stays on and the song stays ducked
    // otherwise.
    useEffect(() => {
        const onHide = () => {
            if (document.visibilityState === 'hidden' || document.hidden) stopListeningRef.current?.();
        };
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', onHide);
        return () => {
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', onHide);
        };
    }, []);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            window.clearTimeout(outTimerRef.current);
            stopListening();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <section
            className="flex flex-col items-center"
            aria-label="Interactive virtual candle blowing section"
        >
            {showAge ? (
                <p className="bgc-chip m-0 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold">
                    <Sparkles size={16} strokeWidth={1.75} className="bgc-ink" aria-hidden="true" />
                    <span>Turning {age}! Make a wish{recipientName ? `, ${recipientName}` : ''}</span>
                </p>
            ) : (
                <p className="bgc-chip m-0 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold">
                    <Sparkles size={16} strokeWidth={1.75} className="bgc-ink" aria-hidden="true" />
                    <span>Make a wish{recipientName ? `, ${recipientName}` : ''}</span>
                </p>
            )}

            <div
                className="relative mt-2 w-full select-none"
                role="img"
                aria-label={candlesBlown ? 'Birthday cake with blown out candles' : 'Birthday cake with lit candles'}
            >
                <Cake spec={spec} out={candlesBlown} cakeRef={cakeRef} />
            </div>

            {/* Controls: same min-height before and after, so nothing shifts. */}
            <p className="sr-only" role="status" aria-live="polite">{announce}</p>

            <div ref={controlsRef} className={`${sticky ? `bgc-blow-controls${pinned ? ' is-pinned' : ''} ` : ''}mt-5 w-full max-w-sm`}>
                <div className={`flex min-h-[124px] flex-col items-center justify-center gap-2 rounded-3xl px-3 py-3 text-center${sticky ? ' bgc-solid shadow-lift' : ''}`}>
                    {!candlesBlown ? (
                        <>
                            {listening ? (
                                <div className="flex w-full flex-col items-center gap-2">
                                    <p className="m-0 flex items-center gap-2 text-lg font-semibold">
                                        <Wind size={22} strokeWidth={1.75} className="bgc-ink" aria-hidden="true" />
                                        <span>Blow into your microphone!</span>
                                    </p>
                                    <div
                                        className="h-2.5 w-52 overflow-hidden rounded-full"
                                        style={{ background: 'var(--hairline, rgba(0,0,0,.1))' }}
                                        role="presentation"
                                        aria-label="Microphone volume indicator"
                                    >
                                        <div ref={volumeBarRef} className="bgc-meter h-full w-full rounded-full" style={{ background: 'var(--accent-color)' }} />
                                    </div>
                                    <button ref={stopRef} type="button" onClick={handleStop} className="bgc-focus bgc-muted min-h-[44px] rounded-lg px-3 text-sm underline underline-offset-4">
                                        Stop listening
                                    </button>
                                </div>
                            ) : (
                                <button
                                    ref={micRef}
                                    type="button"
                                    onClick={startListening}
                                    className="bgc-btn bgc-btn-accent h-14 w-full max-w-[300px] px-6 text-base"
                                    aria-label="Enable microphone to blow out virtual birthday candles"
                                >
                                    <Mic size={20} strokeWidth={1.75} aria-hidden="true" />
                                    <span>Blow out the candles</span>
                                </button>
                            )}
                            {micNote === 'blocked' ? (
                                <p className="bgc-muted m-0 text-sm" role="status">
                                    Mic blocked. Tap below instead. Your audio never leaves your phone.
                                </p>
                            ) : null}
                            {micNote === 'timeout' ? (
                                <p className="bgc-muted m-0 text-sm">
                                    Couldn&apos;t hear a blow. Tap to blow them out instead, or try the mic again.
                                </p>
                            ) : null}
                            <button
                                type="button"
                                onClick={handleBlowOut}
                                className="bgc-focus min-h-[44px] rounded-lg px-3 text-[15px] font-medium underline decoration-1 underline-offset-4"
                            >
                                Or tap here to blow them out
                            </button>
                        </>
                    ) : (
                        <div className="flex flex-col items-center gap-2">
                            <p ref={wishRef} tabIndex={-1} className="bgc-heading m-0 text-[1.75rem] font-bold leading-tight focus:outline-none">Yay! Wish made!</p>
                            <button
                                type="button"
                                onClick={handleReplay}
                                className="bgc-btn bgc-btn-ghost h-11 px-4 text-sm"
                            >
                                <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" /> Relight the candles
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}
