'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { VolumeX } from 'lucide-react';
import {
    resolveTrackId,
    getTrackName,
    getTrackSrc,
    BIRTHDAY_OPENED_EVENT,
} from '@/lib/music';

export const AUDIO_PRIME_EVENT = 'bgen:audio_prime';
export const AUDIO_DUCK_EVENT = 'bgen:audio_duck';
export const AUDIO_STATE_EVENT = 'bgen:audio_state';

const DUCK_VOLUME = 0.15;
const FADE_MS = 300;

// iOS Safari ignores HTMLMediaElement.volume. Detect it once per element so
// ducking can fall back to pause/resume there.
function canSetVolume(a) {
    try {
        const prev = a.volume;
        a.volume = prev > 0.5 ? 0.4 : 0.9;
        const ok = Math.abs(a.volume - prev) > 0.01;
        a.volume = prev;
        return ok;
    } catch {
        return false;
    }
}

/**
 * Tells the rest of the page whether the card has a music player and whether
 * it is playing (the film's mute button mirrors it). The latest state is also
 * kept on window.__bgenAudio, so a surface that opens later can read it.
 * `media` is the playing <audio> element (null for the synth), so "Their song"'s
 * lyrics follow it instead of starting a second copy.
 */
function publishAudioState(state) {
    try {
        window.__bgenAudio = state;
        window.dispatchEvent(new CustomEvent(AUDIO_STATE_EVENT, { detail: state }));
    } catch { }
}

/**
 * Background music for the card (and /premium).
 *
 * - <audio preload="none">: nothing downloads until the gift is pressed
 *   ('bgen:audio_prime' on pointerdown starts loading; the synchronous
 *   'birthday:opened' inside the tap starts playback).
 * - A compact 36px chip (44px target) with eq bars. `placement="top-right"`
 *   on the card; the legacy bottom-right placement (default) still lifts for
 *   the /premium sticky paywall ('bgen:paywall_sticky').
 * - 'bgen:audio_duck' {on} fades to 15% over 300ms (ref-counted: voice note,
 *   film and mic can overlap), then restores. Where volume is read-only
 *   (iOS) it pauses and resumes instead.
 * - 'bgen:audio_state' {present, playing, media} is broadcast on every change (and
 *   kept on window.__bgenAudio); the film's mute button follows it and drives
 *   the player with 'bgen:audio_toggle'. `media` is the <audio> element (null
 *   for the synth); the song's lyric view reads it to follow the playing track.
 * - The song pauses when the page goes to the background (the recipient
 *   switches to WhatsApp) and resumes when it comes back, only if it was
 *   playing; if the browser refuses play() without a gesture, the next tap
 *   anywhere resumes it.
 * - The Web Audio synth (lib/synth.js) is imported only for a track with no
 *   MP3, never for the catalogue tracks.
 * - Keeps 'bgen:audio_toggle', 'bgen:preview_started/stopped',
 *   'bgen:vip_activated' and the data-audio-toggle attribute.
 * - `startOpen`: the card is already open when this player mounts (the owner
 *   switched "no music" back to a song, so the player was re-created after
 *   the open event). Playback starts right away instead of waiting for an
 *   event that has already happened.
 * - `tryNonce` (owner's "Try it on your card"): a number that goes up each
 *   time the owner taps a song chip. The `track` prop already carries the
 *   song; a positive nonce also starts it, even when the song was muted or
 *   never started (the owner asked to hear it), and 0 again puts the
 *   player back as it was (playing or not). Recipients never pass it.
 */
export default function AudioPlayer({ track = 'classic', src = null, autoPlay = true, customName = null, placement = 'bottom-right', tryNonce = 0, startOpen = false }) {
    const [playing, setPlaying] = useState(false);
    const [ducked, setDucked] = useState(false);
    const [stickyCta, setStickyCta] = useState(false);
    const activeTrack = resolveTrackId(track);
    const resolvedSrc = src || getTrackSrc(activeTrack);
    const isSynth = !resolvedSrc && activeTrack !== 'off';

    const audioRef = useRef(null);
    const ctxRef = useRef(null);
    const cancelLoopRef = useRef(null);
    const wantSound = useRef(activeTrack !== 'off' && autoPlay);
    const trackRef = useRef(activeTrack);
    const audioToggleRef = useRef(null);
    const openedRef = useRef(false);
    const playingRef = useRef(false);
    const duckCount = useRef(0);
    const fadeRaf = useRef(0);
    const pausedByDuck = useRef(false);
    const pausedByHidden = useRef(false);
    const volumeOk = useRef(null);

    useEffect(() => {
        trackRef.current = activeTrack;
    }, [activeTrack]);

    useEffect(() => {
        playingRef.current = playing;
    }, [playing]);

    // External mute requests (cinema player's mute key/button).
    useEffect(() => {
        const onExternalToggle = () => {
            try { audioToggleRef.current?.(); } catch { }
        };
        window.addEventListener('bgen:audio_toggle', onExternalToggle);
        return () => window.removeEventListener('bgen:audio_toggle', onExternalToggle);
    }, []);

    const stopSynth = useCallback(() => {
        if (cancelLoopRef.current) cancelLoopRef.current();
        cancelLoopRef.current = null;
        if (ctxRef.current) {
            try { ctxRef.current.close(); } catch { }
            ctxRef.current = null;
        }
    }, []);

    /**
     * Resolves true once the AudioContext is actually running. The context is
     * created and resumed synchronously (inside the tap, as iOS requires);
     * only the synth code itself is awaited.
     */
    const startSynthLoop = useCallback(() => {
        const existing = ctxRef.current;
        if (existing) {
            const resumed = existing.state === 'running' ? Promise.resolve() : (existing.resume?.() || Promise.resolve());
            return Promise.resolve(resumed).then(() => existing.state === 'running').catch(() => false);
        }
        try {
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return Promise.resolve(false);
            const ctx = new Ctx();
            ctxRef.current = ctx;
            const resumed = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve();
            return Promise.all([resumed, import('@/lib/synth')]).then(([, synth]) => {
                if (ctxRef.current !== ctx) return false;
                const loop = () => {
                    if (!wantSound.current || ctxRef.current !== ctx) return;
                    cancelLoopRef.current = synth.schedulePolyphonicMelody(ctx, trackRef.current, () => {
                        if (wantSound.current && ctxRef.current === ctx) loop();
                    });
                };
                loop();
                return ctx.state === 'running';
            }).catch(() => {
                if (ctxRef.current === ctx) stopSynth();
                return false;
            });
        } catch {
            stopSynth();
            return Promise.resolve(false);
        }
    }, [stopSynth]);

    const applyVolume = useCallback((target, immediate = false) => {
        const a = audioRef.current;
        if (!a) return;
        if (volumeOk.current === null) volumeOk.current = canSetVolume(a);
        if (!volumeOk.current) return;
        window.cancelAnimationFrame(fadeRaf.current);
        const clamp01 = (v) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 1));
        if (immediate) {
            a.volume = clamp01(target);
            return;
        }
        const from = clamp01(a.volume);
        const to = clamp01(target);
        const t0 = performance.now();
        const step = (now) => {
            // The rAF timestamp can be earlier than t0 (it is the frame
            // start), so k is clamped at both ends: volume outside 0..1
            // throws IndexSizeError.
            const k = Math.min(1, Math.max(0, (now - t0) / FADE_MS));
            a.volume = clamp01(from + (to - from) * k);
            if (k < 1) fadeRaf.current = window.requestAnimationFrame(step);
        };
        fadeRaf.current = window.requestAnimationFrame(step);
    }, []);

    const startPlayback = useCallback(() => {
        if (!wantSound.current || trackRef.current === 'off') return;
        if (isSynth) {
            startSynthLoop().then((ok) => {
                if (ok && wantSound.current) {
                    setPlaying(true);
                    if (duckCount.current > 0) ctxRef.current?.suspend?.().catch(() => { });
                }
            });
            return;
        }
        const a = audioRef.current;
        if (!a) return;
        if (duckCount.current > 0) {
            if (volumeOk.current === null) volumeOk.current = canSetVolume(a);
            if (!volumeOk.current) {
                // Volume is read-only here: start once the duck lifts.
                pausedByDuck.current = true;
                setPlaying(true);
                return;
            }
            applyVolume(DUCK_VOLUME, true);
        }
        if (a.preload !== 'auto') a.preload = 'auto';
        const p = a.play();
        if (p && typeof p.then === 'function') p.then(() => setPlaying(true)).catch(() => { });
        else setPlaying(true);
    }, [isSynth, startSynthLoop, applyVolume]);

    // Pressing the gift starts the download; the tap itself starts playback.
    useEffect(() => {
        const onPrime = () => {
            if (!wantSound.current) return;
            if (isSynth) {
                import('@/lib/synth').catch(() => { });
                return;
            }
            const a = audioRef.current;
            if (!a || a.preload === 'auto') return;
            a.preload = 'auto';
            try { a.load(); } catch { }
        };
        const onOpened = () => {
            openedRef.current = true;
            startPlayback();
        };
        window.addEventListener(AUDIO_PRIME_EVENT, onPrime);
        window.addEventListener(BIRTHDAY_OPENED_EVENT, onOpened);
        return () => {
            window.removeEventListener(AUDIO_PRIME_EVENT, onPrime);
            window.removeEventListener(BIRTHDAY_OPENED_EVENT, onOpened);
        };
    }, [startPlayback, isSynth]);

    // If the open gesture could not start audio (strict WebViews), the next
    // tap anywhere does. Only armed after the card has been opened, so no
    // audio is requested before the gift.
    useEffect(() => {
        if (playing) return undefined;
        const unlockAudio = (e) => {
            if (!openedRef.current || !wantSound.current) return;
            if (e?.target && e.target.closest?.('[data-audio-toggle]')) return;
            startPlayback();
        };
        window.addEventListener('pointerdown', unlockAudio, { passive: true });
        return () => window.removeEventListener('pointerdown', unlockAudio);
    }, [playing, startPlayback]);

    // Ducking for the voice note, the film and the mic.
    useEffect(() => {
        const onDuck = (e) => {
            const on = !!e?.detail?.on;
            const before = duckCount.current;
            duckCount.current = Math.max(0, before + (on ? 1 : -1));
            const now = duckCount.current;
            if ((before > 0) === (now > 0)) return;
            setDucked(now > 0);
            // A duck that lifts while the page is in the background (the mic
            // stops when the page hides) must not restart the song there: it
            // resumes with the page instead.
            const inBackground = now === 0 && (pausedByHidden.current || document.visibilityState === 'hidden');
            if (isSynth) {
                const ctx = ctxRef.current;
                if (!ctx) return;
                if (now > 0) ctx.suspend?.().catch(() => { });
                else if (inBackground) pausedByHidden.current = pausedByHidden.current || (wantSound.current && playingRef.current);
                else if (wantSound.current) ctx.resume?.().catch(() => { });
                return;
            }
            const a = audioRef.current;
            if (!a) return;
            if (volumeOk.current === null) volumeOk.current = canSetVolume(a);
            if (volumeOk.current) {
                applyVolume(now > 0 ? DUCK_VOLUME : 1);
                return;
            }
            if (now > 0) {
                if (!a.paused) {
                    pausedByDuck.current = true;
                    a.pause();
                }
            } else if (pausedByDuck.current) {
                pausedByDuck.current = false;
                if (inBackground) pausedByHidden.current = wantSound.current;
                else if (wantSound.current) a.play().catch(() => { });
            }
        };
        window.addEventListener(AUDIO_DUCK_EVENT, onDuck);
        return () => window.removeEventListener(AUDIO_DUCK_EVENT, onDuck);
    }, [isSynth, applyVolume]);

    // The page going to the background (the recipient switches to WhatsApp)
    // silences the song; coming back resumes it only if it was playing. If the
    // browser refuses play() without a gesture, `playing` drops to false, which
    // arms the next-tap unlock above.
    useEffect(() => {
        const pauseForHidden = () => {
            if (pausedByHidden.current || !wantSound.current || !playingRef.current) return;
            pausedByHidden.current = true;
            if (isSynth) ctxRef.current?.suspend?.().catch(() => { });
            else audioRef.current?.pause();
        };
        const resumeFromHidden = () => {
            if (!pausedByHidden.current) return;
            pausedByHidden.current = false;
            if (!wantSound.current) return;
            if (isSynth) {
                const ctx = ctxRef.current;
                // Still ducked (the mic): the duck lifting resumes it.
                if (!ctx || duckCount.current > 0) return;
                Promise.resolve(ctx.resume?.())
                    .then(() => { if (ctx.state !== 'running') setPlaying(false); })
                    .catch(() => setPlaying(false));
                return;
            }
            const a = audioRef.current;
            if (!a) return;
            if (duckCount.current > 0) {
                if (volumeOk.current === null) volumeOk.current = canSetVolume(a);
                if (!volumeOk.current) {
                    // Paused-as-a-duck here: the duck lifting plays it.
                    pausedByDuck.current = true;
                    return;
                }
            }
            const p = a.play();
            if (p && typeof p.catch === 'function') p.catch(() => setPlaying(false));
        };
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') pauseForHidden();
            else resumeFromHidden();
        };
        const onPageShow = (e) => {
            if (e.persisted) resumeFromHidden();
        };
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('pagehide', pauseForHidden);
        window.addEventListener('pageshow', onPageShow);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', pauseForHidden);
            window.removeEventListener('pageshow', onPageShow);
        };
    }, [isSynth]);

    // Tell the film (and anything else) whether there is music and whether it plays.
    useEffect(() => {
        const present = activeTrack !== 'off';
        publishAudioState({ present, playing: present && playing, media: present && !isSynth ? audioRef.current : null });
    }, [activeTrack, playing, isSynth]);

    useEffect(() => () => publishAudioState({ present: false, playing: false, media: null }), []);

    useEffect(() => {
        const onPreviewStarted = () => {
            if (playingRef.current || wantSound.current) {
                try { audioRef.current?.pause(); } catch { }
                stopSynth();
                setPlaying(false);
            }
        };
        const onPreviewStopped = () => {
            if (wantSound.current && openedRef.current) startPlayback();
        };
        window.addEventListener('bgen:preview_started', onPreviewStarted);
        window.addEventListener('bgen:preview_stopped', onPreviewStopped);
        return () => {
            window.removeEventListener('bgen:preview_started', onPreviewStarted);
            window.removeEventListener('bgen:preview_stopped', onPreviewStopped);
        };
    }, [startPlayback, stopSynth]);

    // Hot-switch playback to the paid track immediately upon payment activation.
    useEffect(() => {
        const onVipActivated = (e) => {
            const newTrack = e?.detail?.track;
            if (!newTrack || newTrack === 'off') return;
            // "Their song" is not a plan's track: paying never swaps it out.
            if (trackRef.current === 'custom') return;
            const target = resolveTrackId(newTrack);
            trackRef.current = target;
            const newSrc = getTrackSrc(target);
            const was = playingRef.current;
            if (audioRef.current && newSrc) {
                try { audioRef.current.pause(); } catch { }
                stopSynth();
                audioRef.current.src = newSrc;
                if (was && wantSound.current) {
                    audioRef.current.preload = 'auto';
                    audioRef.current.load();
                    audioRef.current.play().then(() => setPlaying(true)).catch(() => { });
                }
            } else if (!newSrc) {
                try { audioRef.current?.pause(); } catch { }
                stopSynth();
                if (was && wantSound.current) {
                    startSynthLoop().then((ok) => ok && setPlaying(true));
                }
            }
        };
        window.addEventListener('bgen:vip_activated', onVipActivated);
        return () => window.removeEventListener('bgen:vip_activated', onVipActivated);
    }, [stopSynth, startSynthLoop]);

    useEffect(() => () => {
        stopSynth();
        window.cancelAnimationFrame(fadeRaf.current);
    }, [stopSynth]);

    // Track / src switching (e.g. Customize saved a new song).
    const prevTrack = useRef(activeTrack);
    useEffect(() => {
        if (prevTrack.current === activeTrack) return;
        const before = prevTrack.current;
        prevTrack.current = activeTrack;
        // "No music" → a song: the owner just chose to hear music, and the tap
        // that saved it is the gesture. Nothing was playing, so the check
        // below would skip it and the new song would stay silent.
        if (before === 'off' && activeTrack !== 'off' && autoPlay) {
            wantSound.current = true;
            pausedByDuck.current = false;
            if (!playingRef.current) startPlayback();
            return;
        }
        if (!wantSound.current || !playingRef.current) return;
        try { audioRef.current?.pause(); } catch { }
        stopSynth();
        if (activeTrack === 'off') {
            // The chip is gone for 'off': playing must not stay true behind it,
            // or a later switch to a song would start on its own.
            playingRef.current = false;
            queueMicrotask(() => setPlaying(false));
        } else if (isSynth) {
            startSynthLoop();
        } else {
            try {
                audioRef.current?.load();
                audioRef.current?.play().catch(() => { });
            } catch { }
        }
    }, [activeTrack, isSynth, autoPlay, stopSynth, startSynthLoop, startPlayback]);

    // Re-created while the card is already open: start now (see `startOpen`).
    const startOpenRef = useRef(startOpen);
    useEffect(() => {
        if (!startOpenRef.current) return;
        startOpenRef.current = false;
        openedRef.current = true;
        startPlayback();
    }, [startPlayback]);

    // The owner's try-on: a song chip was tapped (nonce > 0) → play it, even
    // if the song was muted or never started. The tap that raised the nonce
    // is the gesture. Dropping back to 0 restores what was there before.
    const tryBeforeRef = useRef(null);
    useEffect(() => {
        if (tryNonce > 0) {
            if (!tryBeforeRef.current) tryBeforeRef.current = { want: wantSound.current, playing: playingRef.current };
            openedRef.current = true;
            if (activeTrack === 'off') {
                wantSound.current = false;
                try { audioRef.current?.pause(); } catch { }
                stopSynth();
                playingRef.current = false;
                queueMicrotask(() => setPlaying(false));
                return;
            }
            wantSound.current = true;
            pausedByDuck.current = false;
            // Already playing this song (the switch above handled a change).
            if (playingRef.current) return;
            try { audioRef.current?.pause(); } catch { }
            stopSynth();
            startPlayback();
            return;
        }
        const before = tryBeforeRef.current;
        if (!before) return;
        tryBeforeRef.current = null;
        wantSound.current = before.want;
        if (!before.playing && playingRef.current) {
            try { audioRef.current?.pause(); } catch { }
            stopSynth();
            playingRef.current = false;
            queueMicrotask(() => setPlaying(false));
        }
    }, [tryNonce, activeTrack, startPlayback, stopSynth]);

    const togglePlay = useCallback(() => {
        if (playingRef.current) {
            wantSound.current = false;
            pausedByDuck.current = false;
            if (!isSynth) audioRef.current?.pause();
            stopSynth();
            setPlaying(false);
        } else {
            wantSound.current = true;
            openedRef.current = true;
            startPlayback();
        }
    }, [isSynth, startPlayback, stopSynth]);

    // Listen for the /premium sticky CTA so the bottom chip never clashes.
    useEffect(() => {
        const onSticky = (e) => setStickyCta(Boolean(e.detail?.visible));
        window.addEventListener('bgen:paywall_sticky', onSticky);
        return () => window.removeEventListener('bgen:paywall_sticky', onSticky);
    }, []);

    // Cinema (or any overlay) can ask for a mute toggle without owning the audio.
    useEffect(() => {
        audioToggleRef.current = togglePlay;
    }, [togglePlay]);

    if (activeTrack === 'off') return null;

    const displayName = getTrackName(activeTrack, customName);
    const top = placement === 'top-right';
    const position = top
        // --ribbon-h: the owner's preview ribbon (BirthdayExperience sets it
        // while it shows), so the chip sits under it instead of behind it.
        ? { top: 'calc(max(8px, env(safe-area-inset-top)) + var(--ribbon-h, 0px))', right: 'max(8px, env(safe-area-inset-right))' }
        : { bottom: stickyCta ? 'calc(88px + env(safe-area-inset-bottom))' : 'max(16px, env(safe-area-inset-bottom))', right: 16 };
    const animateBars = playing && !ducked;

    return (
        <div className="fixed z-[45]" style={position}>
            {!isSynth && resolvedSrc && (
                <audio ref={audioRef} src={resolvedSrc} loop preload="none" playsInline />
            )}
            <button
                type="button"
                data-audio-toggle="true"
                onClick={togglePlay}
                className="bgc-focus grid h-11 w-11 cursor-pointer place-items-center rounded-full"
                aria-label={playing ? `Mute background music (${displayName})` : `Play background music (${displayName})`}
                title={playing ? `Mute ${displayName}` : `Play ${displayName}`}
            >
                <span
                    className="grid h-9 w-9 place-items-center rounded-full shadow-lift"
                    style={{
                        background: 'var(--card-solid, rgba(28, 25, 23, 0.88))',
                        border: '1px solid var(--hairline, rgba(255, 255, 255, 0.14))',
                        color: 'var(--text-primary, #F6EFE6)',
                    }}
                >
                    {playing ? (
                        <span className="flex h-3.5 items-end gap-[3px]" aria-hidden="true">
                            {[0.6, 1, 0.75].map((h, i) => (
                                <span
                                    key={i}
                                    className={animateBars ? 'eq-bar w-[3px] rounded-full' : 'w-[3px] rounded-full'}
                                    style={{
                                        height: `${h * 100}%`,
                                        background: 'var(--accent-color, #F2C14E)',
                                        animationDelay: `${i * -0.33}s`,
                                        transform: animateBars ? undefined : 'scaleY(0.45)',
                                        transformOrigin: 'bottom',
                                    }}
                                />
                            ))}
                        </span>
                    ) : (
                        <VolumeX size={16} strokeWidth={1.75} aria-hidden="true" />
                    )}
                </span>
            </button>
            <span className="sr-only" aria-live="polite">
                {playing ? 'Background music is currently playing' : 'Background music is muted'}
            </span>
        </div>
    );
}
