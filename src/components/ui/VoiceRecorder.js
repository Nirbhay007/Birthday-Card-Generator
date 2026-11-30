'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Mic, Pause, Play, RotateCcw, Square, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { stopAllAudioPreviews } from '@/lib/music';
import { prefersReducedMotion } from '@/lib/reducedMotion';
import FlameSpinner from './FlameSpinner';

// First supported wins: AAC/MP4 plays everywhere (iOS Safari included);
// Opus/WebM is the Chrome/Firefox fallback.
export const VOICE_MIME_TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'];
export const AUDIO_DUCK_EVENT = 'bgen:audio_duck';

const BAR_COUNT = 24;
const noopSubscribe = () => () => { };

export function pickVoiceMimeType() {
    if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') return '';
    if (typeof window.MediaRecorder.isTypeSupported !== 'function') return '';
    return VOICE_MIME_TYPES.find((type) => {
        try {
            return window.MediaRecorder.isTypeSupported(type);
        } catch {
            return false;
        }
    }) || '';
}

function recordingSupported() {
    return typeof window !== 'undefined'
        && typeof window.MediaRecorder !== 'undefined'
        && !!navigator.mediaDevices
        && typeof navigator.mediaDevices.getUserMedia === 'function';
}

function mmss(ms) {
    const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * VoiceRecorder({ maxSeconds = 60, value, onChange, onStateChange, tone = 'paper'|'velvet', className })
 *
 * value / onChange payload: { blob?, url, mimeType, durationMs, remote?: boolean } | null
 * States: idle → requesting → recording → recorded (whenever `value` is set).
 * onStateChange(phase) reports idle | requesting | recording | denied |
 * unsupported | error, so a parent can wait for a take to land.
 * A re-record keeps the previous take until the new one is ready (an empty
 * or failed take leaves it in place). Unmounting mid-recording still
 * finishes the take and hands it to onChange.
 * - recording: live level bars (AnalyserNode → refs + rAF, no React render per
 *   frame), an mm:ss timer and an auto-stop at maxSeconds.
 * - recorded: play/pause, Re-record, Remove.
 * Mic denied / unsupported / no mic: inline messages, never alert().
 * Dispatches window 'bgen:audio_duck' {on:true} while recording or playing
 * and {on:false} after; calls stopAllAudioPreviews() first. Stops tracks and
 * revokes its object URLs on unmount (use value.blob after that). No file input.
 */
export default function VoiceRecorder({ maxSeconds = 60, value = null, onChange, onStateChange, tone = 'paper', className }) {
    const supported = useSyncExternalStore(noopSubscribe, recordingSupported, () => true);
    const [phase, setPhase] = useState('idle'); // idle | requesting | recording | denied | unsupported | error
    const [message, setMessage] = useState('');
    const [playing, setPlaying] = useState(false);
    const [announce, setAnnounce] = useState('');
    // Length read from the file itself, for a saved (remote) note that came
    // without durationMs. Keyed by url so a new take never shows a stale one.
    const [meta, setMeta] = useState({ url: '', ms: 0 });

    const mountedRef = useRef(false);
    const streamRef = useRef(null);
    const recorderRef = useRef(null);
    const chunksRef = useRef([]);
    const ctxRef = useRef(null);
    const analyserRef = useRef(null);
    const rafRef = useRef(0);
    const autoStopRef = useRef(0);
    const startedAtRef = useRef(0);
    const barsRef = useRef([]);
    const timerRef = useRef(null);
    const audioRef = useRef(null);
    const progressRef = useRef(null);
    const elapsedRef = useRef(null);
    const ownedUrls = useRef(new Set());
    const duckedRef = useRef(false);
    const latest = useRef({ onChange, onStateChange, value, maxSeconds });

    useEffect(() => {
        latest.current = { onChange, onStateChange, value, maxSeconds };
    });

    useEffect(() => {
        latest.current.onStateChange?.(phase);
    }, [phase]);

    const velvet = tone === 'velvet';
    const limitMs = Math.max(1, Number(maxSeconds) || 60) * 1000;

    function duck(on) {
        if (duckedRef.current === on) return;
        duckedRef.current = on;
        try {
            window.dispatchEvent(new CustomEvent(AUDIO_DUCK_EVENT, { detail: { on } }));
        } catch { }
    }

    function stopMeter() {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
        if (autoStopRef.current) clearTimeout(autoStopRef.current);
        autoStopRef.current = 0;
        const ctx = ctxRef.current;
        ctxRef.current = null;
        analyserRef.current = null;
        if (ctx && ctx.state !== 'closed') ctx.close().catch(() => { });
    }

    function stopStream() {
        const stream = streamRef.current;
        streamRef.current = null;
        stream?.getTracks().forEach((track) => {
            try {
                track.stop();
            } catch { }
        });
    }

    function revoke(url) {
        if (url && ownedUrls.current.has(url)) {
            URL.revokeObjectURL(url);
            ownedUrls.current.delete(url);
        }
    }

    function stopPlayback() {
        const audio = audioRef.current;
        if (audio && !audio.paused) audio.pause();
    }

    function startMeter(stream) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        let data = null;
        if (Ctx) {
            try {
                const ctx = new Ctx();
                const source = ctx.createMediaStreamSource(stream);
                const analyser = ctx.createAnalyser();
                analyser.fftSize = 256;
                analyser.smoothingTimeConstant = 0.72;
                source.connect(analyser);
                ctxRef.current = ctx;
                analyserRef.current = analyser;
                data = new Uint8Array(analyser.frequencyBinCount);
            } catch { }
        }
        const animateBars = !prefersReducedMotion();
        const tick = () => {
            const elapsed = performance.now() - startedAtRef.current;
            if (timerRef.current) timerRef.current.textContent = mmss(Math.min(elapsed, limitMs));
            const analyser = analyserRef.current;
            if (animateBars && analyser && data) {
                analyser.getByteFrequencyData(data);
                // Voice energy lives in the low bins: spread bars over ~the first 40.
                for (let i = 0; i < BAR_COUNT; i++) {
                    const a = data[1 + i * 2] || 0;
                    const b = data[2 + i * 2] || 0;
                    const level = Math.min(1, ((a + b) / 2 / 255) * 1.5);
                    const bar = barsRef.current[i];
                    if (bar) bar.style.transform = `scaleY(${(0.12 + level * 0.88).toFixed(3)})`;
                }
            }
            rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
        // Backup auto-stop: rAF is throttled in background tabs.
        autoStopRef.current = setTimeout(stopRecording, limitMs);
    }

    function finalize(mimeType) {
        const durationMs = Math.min(limitMs, Math.round(performance.now() - startedAtRef.current));
        stopMeter();
        stopStream();
        duck(false);
        recorderRef.current = null;
        const chunks = chunksRef.current;
        chunksRef.current = [];
        const mounted = mountedRef.current;
        if (!chunks.length) {
            // The previous take (if any) stays.
            if (mounted) {
                setPhase('error');
                setMessage('Nothing was recorded. Please try again.');
            }
            return;
        }
        const type = mimeType || chunks[0]?.type || 'audio/webm';
        const blob = new Blob(chunks, { type });
        const url = URL.createObjectURL(blob);
        // The new take replaces the previous one only now that it exists.
        const prev = latest.current.value;
        if (prev && prev.url !== url) revoke(prev.url);
        if (mounted) {
            ownedUrls.current.add(url);
            setPhase('idle');
            setMessage('');
            setAnnounce(`Voice note recorded, ${Math.max(1, Math.round(durationMs / 1000))} seconds.`);
        }
        // Unmounted mid-recording (Back, Generate, a collapsed section): the
        // take still reaches the parent, which keeps the blob.
        latest.current.onChange?.({ blob, url, mimeType: type, durationMs, remote: false });
    }

    function stopRecording() {
        if (autoStopRef.current) clearTimeout(autoStopRef.current);
        autoStopRef.current = 0;
        const recorder = recorderRef.current;
        if (recorder && recorder.state !== 'inactive') {
            try {
                recorder.stop();
                return;
            } catch { }
        }
        finalize(recorder?.mimeType);
    }

    async function startRecording() {
        if (!recordingSupported()) {
            setPhase('unsupported');
            return;
        }
        stopAllAudioPreviews();
        stopPlayback();
        setMessage('');
        setPhase('requesting');

        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            });
        } catch (err) {
            if (!mountedRef.current) return;
            const name = err?.name || '';
            if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
                setPhase('denied');
            } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
                setPhase('error');
                setMessage('No microphone found on this device.');
            } else {
                setPhase('error');
                setMessage('Could not start the microphone. Please try again.');
            }
            return;
        }
        if (!mountedRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
        }
        streamRef.current = stream;

        const preferred = pickVoiceMimeType();
        let recorder;
        try {
            recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
        } catch {
            try {
                recorder = new MediaRecorder(stream);
            } catch {
                stopStream();
                setPhase('unsupported');
                return;
            }
        }

        chunksRef.current = [];
        recorder.ondataavailable = (event) => {
            if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
        };
        recorder.onstop = () => finalize(recorder.mimeType || preferred);
        recorderRef.current = recorder;

        // Any previous take stays in `value` until this one finalizes.
        try {
            recorder.start(250);
        } catch {
            stopStream();
            recorderRef.current = null;
            setPhase('error');
            setMessage('Could not start recording. Please try again.');
            return;
        }
        startedAtRef.current = performance.now();
        duck(true);
        setPhase('recording');
        setAnnounce('Recording started.');
        startMeter(stream);
    }

    function resolvePlaybackSrc() {
        const v = latest.current.value;
        if (!v) return '';
        if (v.remote || !v.blob) return v.url || '';
        if (v.url && ownedUrls.current.has(v.url)) return v.url;
        // Remounted after our URLs were revoked: make a fresh one from the blob.
        const url = URL.createObjectURL(v.blob);
        ownedUrls.current.add(url);
        return url;
    }

    async function togglePlay() {
        const audio = audioRef.current;
        if (!audio || !latest.current.value) return;
        if (!audio.paused) {
            audio.pause();
            return;
        }
        stopAllAudioPreviews();
        const src = resolvePlaybackSrc();
        if (!src) return;
        if (audio.dataset.src !== src) {
            audio.src = src;
            audio.dataset.src = src;
        }
        duck(true);
        try {
            await audio.play();
        } catch {
            duck(false);
            setPlaying(false);
            setMessage('Could not play this recording.');
        }
    }

    function remove() {
        stopPlayback();
        const v = latest.current.value;
        if (v) revoke(v.url);
        const audio = audioRef.current;
        if (audio) {
            audio.removeAttribute('src');
            delete audio.dataset.src;
        }
        setMessage('');
        setAnnounce('Voice note removed.');
        latest.current.onChange?.(null);
    }

    // A saved (remote) note comes without durationMs: read its length from
    // the file. MediaRecorder files carry no length in their header
    // (duration Infinity), so seek far past the end once to make the browser
    // work it out, then rewind.
    const probeSrc = value && (value.remote || !value.blob) && !Number(value.durationMs) ? value.url || '' : '';
    useEffect(() => {
        const a = audioRef.current;
        if (!a || !probeSrc) return undefined;
        const read = () => {
            const d = a.duration;
            if (Number.isFinite(d) && d > 0) {
                const ms = Math.round(d * 1000);
                setMeta((m) => (m.url === probeSrc && m.ms === ms ? m : { url: probeSrc, ms }));
                if (a.dataset.probe) {
                    delete a.dataset.probe;
                    try { a.currentTime = 0; } catch { }
                }
            } else if (d === Infinity && a.paused && !a.dataset.probe) {
                a.dataset.probe = '1';
                try { a.currentTime = 1e101; } catch { }
            }
        };
        a.addEventListener('loadedmetadata', read);
        a.addEventListener('durationchange', read);
        const raf = requestAnimationFrame(read); // metadata may already be in
        return () => {
            cancelAnimationFrame(raf);
            a.removeEventListener('loadedmetadata', read);
            a.removeEventListener('durationchange', read);
        };
    }, [probeSrc]);

    // Pause when the value is swapped from outside.
    const valueUrl = value?.url || '';
    useEffect(() => {
        const audio = audioRef.current;
        return () => {
            if (audio && !audio.paused) audio.pause();
        };
    }, [valueUrl]);

    useEffect(() => {
        mountedRef.current = true;
        const owned = ownedUrls.current;
        const audioEl = audioRef.current;
        return () => {
            mountedRef.current = false;
            if (rafRef.current) cancelAnimationFrame(rafRef.current);
            if (autoStopRef.current) clearTimeout(autoStopRef.current);
            // A live recording is stopped, not dropped: its handlers stay, so
            // finalize() still hands the take to onChange after unmount.
            const recorder = recorderRef.current;
            if (recorder && recorder.state !== 'inactive') {
                try {
                    recorder.stop();
                } catch {
                    recorderRef.current = null;
                }
            } else {
                recorderRef.current = null;
            }
            const stream = streamRef.current;
            streamRef.current = null;
            stream?.getTracks().forEach((t) => {
                try {
                    t.stop();
                } catch { }
            });
            const ctx = ctxRef.current;
            ctxRef.current = null;
            if (ctx && ctx.state !== 'closed') ctx.close().catch(() => { });
            if (audioEl) {
                try {
                    audioEl.pause();
                } catch { }
            }
            if (duckedRef.current) {
                duckedRef.current = false;
                try {
                    window.dispatchEvent(new CustomEvent(AUDIO_DUCK_EVENT, { detail: { on: false } }));
                } catch { }
            }
            owned.forEach((url) => URL.revokeObjectURL(url));
            owned.clear();
        };
    }, []);

    const recording = phase === 'recording';
    const requesting = phase === 'requesting';
    const hasValue = !!value && !recording && !requesting;
    const showUnsupported = phase === 'unsupported' || (!supported && !hasValue);

    const shell = velvet ? 'card-velvet text-velvet-ink' : 'rounded-2xl border border-line bg-surface text-ink';
    const sub = velvet ? 'text-velvet-muted' : 'text-muted';
    const roundBtn = 'press inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full';
    const primaryRound = velvet
        ? 'border border-velvet-ink/50 text-velvet-ink hover:bg-velvet-ink/10'
        : 'bg-brand-600 text-white hover:bg-brand-700';
    const smallBtn = cn(
        'press inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold',
        velvet ? 'text-velvet-ink hover:bg-velvet-ink/10' : 'text-ink hover:bg-ink/5',
    );
    const barColor = velvet ? 'bg-velvet-ink/80' : 'bg-brand-600';
    const metaMs = meta.url && meta.url === value?.url ? meta.ms : 0;
    const durationMs = Number(value?.durationMs) || metaMs;

    return (
        <div className={cn('p-4', shell, className)} data-voice-recorder={hasValue ? 'recorded' : phase}>
            <p className="sr-only" aria-live="polite">{announce}</p>

            {showUnsupported ? (
                <p className={cn('text-sm leading-relaxed', sub)}>
                    Voice notes are not supported in this browser. Open this page in Chrome or Safari on your phone to record one.
                </p>
            ) : hasValue ? (
                <div key="recorded" className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={togglePlay}
                        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
                        className={cn(roundBtn, primaryRound)}
                    >
                        {playing
                            ? <Pause size={22} strokeWidth={1.75} aria-hidden="true" />
                            : <Play size={22} strokeWidth={1.75} aria-hidden="true" className="translate-x-px" />}
                    </button>
                    <div className="min-w-0 flex-1">
                        {/* Wraps as whole pieces in narrow cards (never "Your voice / note"). */}
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                            <p className="whitespace-nowrap text-[15px] font-semibold">Your voice note</p>
                            <p className={cn('whitespace-nowrap tabular-nums text-sm', sub)}>
                                <span ref={elapsedRef}>00:00</span>
                                {durationMs > 0 ? ` / ${mmss(durationMs)}` : null}
                            </p>
                        </div>
                        <div className={cn('mt-2 h-1 overflow-hidden rounded-full', velvet ? 'bg-velvet-ink/15' : 'bg-ink/10')} aria-hidden="true">
                            <div ref={progressRef} className={cn('h-full w-full origin-left', barColor)} style={{ transform: 'scaleX(0)' }} />
                        </div>
                        <div className="-ml-3 mt-2 flex flex-wrap items-center gap-1">
                            <button type="button" onClick={startRecording} className={smallBtn}>
                                <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />
                                Re-record
                            </button>
                            <button type="button" onClick={remove} className={smallBtn} aria-label="Remove voice note">
                                <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                                Remove
                            </button>
                        </div>
                    </div>
                </div>
            ) : recording ? (
                <div key="recording" className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={stopRecording}
                        aria-label="Stop recording"
                        className={cn(roundBtn, primaryRound)}
                    >
                        <Square size={18} strokeWidth={1.75} fill="currentColor" aria-hidden="true" />
                    </button>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                            <p className="flex items-center gap-2 text-[15px] font-semibold">
                                <span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />
                                Recording
                            </p>
                            <p className={cn('tabular-nums text-sm', sub)}>
                                <span ref={timerRef}>00:00</span> / {mmss(limitMs)}
                            </p>
                        </div>
                        <div className="mt-2 flex h-8 items-center gap-[3px]" aria-hidden="true">
                            {Array.from({ length: BAR_COUNT }, (_, i) => (
                                <span
                                    key={i}
                                    ref={(el) => {
                                        barsRef.current[i] = el;
                                    }}
                                    className={cn('h-full flex-1 rounded-full', barColor)}
                                    style={{ transform: 'scaleY(0.12)' }}
                                />
                            ))}
                        </div>
                    </div>
                </div>
            ) : (
                <div key="idle" className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={startRecording}
                        disabled={requesting}
                        aria-label="Record voice note"
                        aria-busy={requesting || undefined}
                        className={cn(roundBtn, primaryRound, 'disabled:cursor-progress')}
                    >
                        {requesting
                            ? <FlameSpinner size={20} tone="velvet" />
                            : <Mic size={22} strokeWidth={1.75} aria-hidden="true" />}
                    </button>
                    <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold">
                            {requesting ? 'Allow microphone access' : 'Record a voice note'}
                        </p>
                        <p className={cn('text-sm leading-snug', sub)}>
                            {requesting
                                ? 'Your browser will ask for the microphone.'
                                : `Up to ${Math.round(limitMs / 1000)} seconds. It plays when they open the card.`}
                        </p>
                    </div>
                </div>
            )}

            {phase === 'denied' ? (
                <div className={cn('mt-3 rounded-xl px-3 py-2.5 text-sm leading-snug', velvet ? 'bg-velvet-3' : 'bg-paper-2')} role="status">
                    <p>Microphone access is blocked. Allow it for this site in your browser settings, then try again.</p>
                    <button type="button" onClick={startRecording} className={cn(smallBtn, '-ml-3.5 mt-1')}>Try again</button>
                </div>
            ) : null}
            {phase === 'error' && message ? (
                <div className={cn('mt-3 rounded-xl px-3 py-2.5 text-sm leading-snug', velvet ? 'bg-velvet-3' : 'bg-paper-2')} role="status">
                    <p>{message}</p>
                    <button type="button" onClick={startRecording} className={cn(smallBtn, '-ml-3.5 mt-1')}>Try again</button>
                </div>
            ) : null}
            {phase !== 'error' && message ? (
                <p className={cn('mt-2 text-sm', velvet ? 'text-velvet-muted' : 'text-danger')} role="status">{message}</p>
            ) : null}

            <audio
                ref={audioRef}
                // A saved note has no recorded length: read it from the file
                // (metadata only). Fresh takes stay lazy until play.
                {...(probeSrc ? { src: probeSrc, preload: 'metadata' } : { preload: 'none' })}
                className="hidden"
                onPlay={() => setPlaying(true)}
                onPause={() => {
                    setPlaying(false);
                    duck(false);
                }}
                onEnded={() => {
                    setPlaying(false);
                    duck(false);
                    if (progressRef.current) progressRef.current.style.transform = 'scaleX(0)';
                    if (elapsedRef.current) elapsedRef.current.textContent = '00:00';
                }}
                onTimeUpdate={(event) => {
                    const audio = event.currentTarget;
                    if (audio.dataset.probe) return;
                    const total = Number.isFinite(audio.duration) && audio.duration > 0
                        ? audio.duration
                        : (Number(latest.current.value?.durationMs) || 0) / 1000;
                    const p = total > 0 ? Math.min(1, audio.currentTime / total) : 0;
                    if (progressRef.current) progressRef.current.style.transform = `scaleX(${p.toFixed(4)})`;
                    if (elapsedRef.current) elapsedRef.current.textContent = mmss(audio.currentTime * 1000);
                }}
            />
        </div>
    );
}

export { VoiceRecorder };
