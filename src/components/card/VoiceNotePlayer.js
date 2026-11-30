'use client';

import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Mic, ExternalLink } from 'lucide-react';
import { track } from '@/lib/track';

export const AUDIO_DUCK_EVENT = 'bgen:audio_duck';

function duck(on) {
    try { window.dispatchEvent(new CustomEvent(AUDIO_DUCK_EVENT, { detail: { on } })); } catch { }
}

function fmt(seconds) {
    if (!Number.isFinite(seconds) || seconds <= 0) return '';
    const s = Math.round(seconds);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * VoiceNotePlayer({ url, sender, audio })
 *
 * Premiere: "A voice note from {sender} · m:ss" with a big play button and eq
 * bars. `audio` is an optional HTMLAudioElement already blessed inside the
 * gift tap (iOS only lets a gesture-started element play later); without it
 * the component makes its own. Playing ducks the card music
 * (bgen:audio_duck {on:true}); pause/ended restore it.
 */
export default function VoiceNotePlayer({ url, sender, audio = null, quiet = false }) {
    const ownRef = useRef(null);
    const [playing, setPlaying] = useState(false);
    const [duration, setDuration] = useState(0);
    const [progress, setProgress] = useState(0);
    const [failed, setFailed] = useState(false);
    const trackedRef = useRef(false);
    const duckedRef = useRef(false);
    const barRef = useRef(null);

    const el = () => audio || ownRef.current;

    useEffect(() => {
        const a = audio || ownRef.current;
        if (!a) return undefined;
        const setDuck = (on) => {
            if (duckedRef.current === on) return;
            duckedRef.current = on;
            duck(on);
        };
        const onPlay = () => {
            if (a.muted) return;
            setPlaying(true);
            setDuck(true);
            if (!trackedRef.current) {
                trackedRef.current = true;
                if (!quiet) track('voice_note_play', { path: '/b/[id]#premiere' });
            }
        };
        const onUnmute = () => { if (!a.muted && !a.paused) onPlay(); };
        const onStop = () => { setPlaying(false); setDuck(false); };
        const onEnded = () => { onStop(); setProgress(0); if (barRef.current) barRef.current.style.transform = 'scaleX(0)'; };
        const onMeta = () => { if (Number.isFinite(a.duration)) setDuration(a.duration); };
        const onTime = () => {
            if (!a.duration || !Number.isFinite(a.duration)) return;
            const p = a.currentTime / a.duration;
            if (barRef.current) barRef.current.style.transform = `scaleX(${Math.min(1, p)})`;
            setProgress((prev) => (Math.abs(prev - a.currentTime) >= 1 ? a.currentTime : prev));
        };
        const onError = () => { setFailed(true); onStop(); };
        a.addEventListener('playing', onPlay);
        a.addEventListener('volumechange', onUnmute);
        a.addEventListener('pause', onStop);
        a.addEventListener('ended', onEnded);
        a.addEventListener('loadedmetadata', onMeta);
        a.addEventListener('durationchange', onMeta);
        a.addEventListener('timeupdate', onTime);
        a.addEventListener('error', onError);
        if (a.readyState >= 1) onMeta();
        // The element blessed inside the gift tap may have failed before this
        // chunk loaded; its 'error' event is already gone.
        if (a.error) onError();
        else if (!a.paused && !a.muted) onPlay();
        return () => {
            a.removeEventListener('playing', onPlay);
            a.removeEventListener('volumechange', onUnmute);
            a.removeEventListener('pause', onStop);
            a.removeEventListener('ended', onEnded);
            a.removeEventListener('loadedmetadata', onMeta);
            a.removeEventListener('durationchange', onMeta);
            a.removeEventListener('timeupdate', onTime);
            a.removeEventListener('error', onError);
            if (duckedRef.current) {
                duckedRef.current = false;
                duck(false);
            }
        };
    }, [audio, quiet]);

    // Stop the voice when the card unmounts.
    useEffect(() => () => {
        try { (audio || ownRef.current)?.pause(); } catch { }
    }, [audio]);

    const toggle = () => {
        const a = el();
        if (!a) return;
        if (a.muted) a.muted = false;
        if (a.paused) {
            const p = a.play();
            if (p && typeof p.catch === 'function') {
                p.catch((err) => {
                    // A blocked or interrupted play() is not a format problem.
                    if (err?.name !== 'AbortError' && err?.name !== 'NotAllowedError') setFailed(true);
                });
            }
        } else {
            a.pause();
        }
    };

    const from = typeof sender === 'string' && sender.trim() ? sender.trim() : 'someone who loves you';
    const length = fmt(duration);

    return (
        <section aria-label="Voice note" className="bgc-panel rounded-3xl p-4 sm:p-5">
            {!audio ? <audio ref={ownRef} src={url} preload="metadata" playsInline /> : null}
            <div className="flex items-center gap-4">
                <button
                    type="button"
                    onClick={toggle}
                    className="bgc-btn bgc-btn-accent h-16 w-16 shrink-0 rounded-full p-0"
                    aria-label={playing ? `Pause the voice note from ${from}` : `Play the voice note from ${from}`}
                    disabled={failed}
                >
                    {playing ? <Pause size={26} strokeWidth={1.75} aria-hidden="true" /> : <Play size={26} strokeWidth={1.75} className="ml-1" aria-hidden="true" />}
                </button>
                <div className="min-w-0 flex-1">
                    <p className="m-0 flex items-start gap-1.5 text-[15px] font-semibold leading-snug">
                        <Mic size={16} strokeWidth={1.75} className="bgc-ink mt-0.5 shrink-0" aria-hidden="true" />
                        <span>
                            A voice note from {from}
                            {length ? <span className="bgc-muted whitespace-nowrap font-normal tabular-nums"> · {length}</span> : null}
                        </span>
                    </p>
                    <div className="mt-3 flex items-center gap-3">
                        <span className="flex h-5 items-end gap-[3px]" aria-hidden="true">
                            {[0.55, 1, 0.75].map((h, i) => (
                                <span
                                    key={i}
                                    className={playing ? 'eq-bar w-[3px] rounded-full' : 'w-[3px] rounded-full'}
                                    style={{
                                        height: `${h * 100}%`,
                                        background: 'var(--accent-color)',
                                        animationDelay: `${i * -0.27}s`,
                                        transform: playing ? undefined : 'scaleY(0.35)',
                                        transformOrigin: 'bottom',
                                    }}
                                />
                            ))}
                        </span>
                        <span className="relative h-1 flex-1 overflow-hidden rounded-full" style={{ background: 'var(--hairline)' }}>
                            <span
                                ref={barRef}
                                className="absolute inset-0 rounded-full"
                                style={{ background: 'var(--accent-color)', transform: 'scaleX(0)', transformOrigin: '0 50%' }}
                            />
                        </span>
                        <span className="bgc-muted shrink-0 text-xs tabular-nums">{fmt(progress) || '0:00'}</span>
                    </div>
                </div>
            </div>
            {failed ? (
                <p className="bgc-muted m-0 mt-3 text-sm" role="status">
                    This voice note can&rsquo;t play in this browser.{' '}
                    <a href={url} target="_blank" rel="noopener noreferrer" className="bgc-ink inline-flex items-center gap-1 font-semibold underline underline-offset-4">
                        Open audio <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
                    </a>
                </p>
            ) : null}
        </section>
    );
}
