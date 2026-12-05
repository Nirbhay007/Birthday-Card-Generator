'use client';

import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { BIRTHDAY_OPENED_EVENT } from '@/lib/music';
import { getDeviceTier } from '@/lib/motion';
import { RAW_MIC_CONSTRAINTS, registerStream } from '@/lib/media/micBroker';
import {
    AUDIO_BITS_PER_SECOND,
    REACTION_HARD_MAX_MS,
    REACTION_MAX_BYTES,
    REACTION_MAX_MS,
    REACTION_MIN_MS,
    VIDEO_BITS_PER_SECOND,
    captureConstraints,
    clearSent,
    readSent,
    reactionSupport,
    saveDeclined,
    saveSent,
    wantsAudio,
    wasDeclined,
} from './reactionSupport';
import { deleteSentReaction, requestTicket, sendErrorCopy, uploadClip } from './reactionApi';
import { initialReactionState, reactionReducer } from './reactionState';

const TICKET_REUSE_MS = 40 * 60 * 1000;
const IOS_AUDIO = process.env.NEXT_PUBLIC_REACTION_AUDIO_IOS !== '0';

const noopSubscribe = () => () => {};
let supportCache = null;

/** What this device can record. Decided once per page load; null on the server. */
function readSupport() {
    if (!supportCache) {
        supportCache = reactionSupport({
            userAgent: navigator.userAgent,
            mediaDevices: navigator.mediaDevices,
            Recorder: window.MediaRecorder,
        });
    }
    return supportCache;
}

/**
 * useReactionRecorder({ cardId, stage, sender })
 *
 * The recipient's reaction, from the camera prompt to the delete button. All
 * the browser work lives here; ReactionFlow only draws it. The flow is
 * reactionState.js, in order:
 *
 *   accept → consent sheet → turnOnCamera() (the only getUserMedia call) →
 *   armed (mirrored bubble) → recording starts on 'birthday:opened', which the
 *   gift tap fires synchronously → stops at 15 s (hard 20 s), 7.5 MB, a tap on
 *   the bubble, the page going to the background or the phone turning →
 *   camera and mic released → ready → review → send().
 *
 * Nothing is uploaded before send(). The camera is only on while starting,
 * armed or recording, and is released on every other path including unmount.
 * The mic is shared with the candle blower through micBroker.
 *
 * Returns { state, support, stream, muted, clipUrl, clipMs, accept,
 * closeConsent, decline, turnOnCamera, cameraOff, toggleMute, startNow,
 * stopRecording, openReview, closeReview, send, cancelSend, discard,
 * deleteSent, dismissNote }. `support` is null before the client decides,
 * then { ok, mimeType } or { ok: false, reason }.
 */
export default function useReactionRecorder({ cardId, stage, sender = 'them' }) {
    const support = useSyncExternalStore(noopSubscribe, readSupport, () => null);
    const [state, dispatch] = useReducer(reactionReducer, undefined, () => initialReactionState({
        sent: readSent(cardId),
        declined: wasDeclined(cardId),
    }));
    const [stream, setStream] = useState(null);
    const [muted, setMuted] = useState(false);
    const [clipUrl, setClipUrl] = useState('');
    const [clipMs, setClipMs] = useState(0);

    const aliveRef = useRef(true);
    const phaseRef = useRef(state.phase);
    const stageRef = useRef(stage);
    const senderRef = useRef(sender);
    const supportRef = useRef(support);
    const streamRef = useRef(null);
    const unregisterRef = useRef(null);
    const recorderRef = useRef(null);
    const chunksRef = useRef([]);
    const bytesRef = useRef(0);
    const startedRef = useRef(0);
    const timersRef = useRef({ tick: 0, limit: 0, hard: 0 });
    const clipRef = useRef(null);
    const urlRef = useRef('');
    const ticketRef = useRef(null);
    const uploadRef = useRef(null);
    // The latest closures, for listeners that outlive a render.
    const beginRef = useRef(null);
    const stopRef = useRef(null);
    const lostRef = useRef(null);
    const disposeRef = useRef(null);

    useEffect(() => {
        phaseRef.current = state.phase;
        stageRef.current = stage;
        senderRef.current = sender;
        supportRef.current = support;
    });

    // ── Camera, recorder, clip ──────────────────────────────────────────────

    const releaseCamera = () => {
        unregisterRef.current?.();
        unregisterRef.current = null;
        const live = streamRef.current;
        streamRef.current = null;
        try {
            live?.getTracks().forEach((track) => track.stop());
        } catch {
            // already stopped
        }
        setStream(null);
        setMuted(false);
    };

    const clearTimers = () => {
        const timers = timersRef.current;
        window.clearInterval(timers.tick);
        window.clearTimeout(timers.limit);
        window.clearTimeout(timers.hard);
        timers.tick = 0;
        timers.limit = 0;
        timers.hard = 0;
    };

    const revokeClip = () => {
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = '';
        clipRef.current = null;
        setClipUrl('');
        setClipMs(0);
    };

    /** The recorder has produced its last byte (or was cut off): make the clip, let go of the camera. */
    const finalize = () => {
        const recorder = recorderRef.current;
        if (!recorder) return;
        recorderRef.current = null;
        clearTimers();
        const elapsed = performance.now() - startedRef.current;
        const type = recorder.mimeType || supportRef.current?.mimeType || 'video/mp4';
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        bytesRef.current = 0;
        releaseCamera();
        if (elapsed < REACTION_MIN_MS || blob.size === 0) {
            dispatch({ type: 'too_short' });
            return;
        }
        const durationMs = Math.min(Math.round(elapsed), REACTION_HARD_MAX_MS);
        clipRef.current = { blob, durationMs };
        setClipMs(durationMs);
        dispatch({ type: 'stopped', durationMs });
    };

    const stopRecording = () => {
        const recorder = recorderRef.current;
        if (!recorder) return;
        if (recorder.state === 'inactive') {
            finalize();
            return;
        }
        try {
            recorder.stop();
        } catch {
            finalize();
        }
    };

    const beginRecording = () => {
        const live = streamRef.current;
        if (!live || recorderRef.current || phaseRef.current !== 'armed') return;
        const options = {
            videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
            audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
            ...(supportRef.current?.mimeType ? { mimeType: supportRef.current.mimeType } : null),
        };
        let recorder;
        try {
            recorder = new MediaRecorder(live, options);
        } catch {
            try {
                recorder = new MediaRecorder(live);
            } catch {
                releaseCamera();
                dispatch({ type: 'denied', unavailable: true });
                return;
            }
        }
        chunksRef.current = [];
        bytesRef.current = 0;
        recorder.ondataavailable = (event) => {
            if (!event.data || event.data.size === 0) return;
            chunksRef.current.push(event.data);
            bytesRef.current += event.data.size;
            if (bytesRef.current >= REACTION_MAX_BYTES) stopRef.current?.();
        };
        recorder.onstop = finalize;
        recorder.onerror = () => stopRef.current?.();
        try {
            recorder.start(1000);
        } catch {
            releaseCamera();
            dispatch({ type: 'denied', unavailable: true });
            return;
        }
        recorderRef.current = recorder;
        startedRef.current = performance.now();
        dispatch({ type: 'recording' });
        const timers = timersRef.current;
        timers.tick = window.setInterval(() => {
            dispatch({ type: 'tick', elapsedMs: performance.now() - startedRef.current });
        }, 1000);
        timers.limit = window.setTimeout(() => stopRef.current?.(), REACTION_MAX_MS);
        // If stop() never answers, the clip is cut here.
        timers.hard = window.setTimeout(finalize, REACTION_HARD_MAX_MS);
    };

    /** Everything this hook holds open, released. No state updates: used on unmount. */
    const dispose = () => {
        aliveRef.current = false;
        clearTimers();
        const recorder = recorderRef.current;
        recorderRef.current = null;
        if (recorder) {
            recorder.ondataavailable = null;
            recorder.onstop = null;
            recorder.onerror = null;
            try {
                if (recorder.state !== 'inactive') recorder.stop();
            } catch {
                // already stopped
            }
        }
        unregisterRef.current?.();
        unregisterRef.current = null;
        try {
            streamRef.current?.getTracks().forEach((track) => track.stop());
        } catch {
            // already stopped
        }
        streamRef.current = null;
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = '';
        uploadRef.current?.abort();
    };

    useEffect(() => {
        beginRef.current = beginRecording;
        stopRef.current = stopRecording;
        lostRef.current = () => {
            releaseCamera();
            dispatch({ type: 'camera_lost' });
        };
        disposeRef.current = dispose;
    });

    useEffect(() => {
        aliveRef.current = true;
        return () => disposeRef.current?.();
    }, []);

    // The gift tap fires this event synchronously: recording starts inside it.
    const armed = state.phase === 'armed';
    useEffect(() => {
        if (!armed) return undefined;
        const onOpened = () => beginRef.current?.();
        window.addEventListener(BIRTHDAY_OPENED_EVENT, onOpened);
        return () => window.removeEventListener(BIRTHDAY_OPENED_EVENT, onOpened);
    }, [armed]);

    // Leaving the page ends a recording (keeping what it has) and turns an idle camera off.
    // A phone turning mid-file breaks H.264 recordings, so that ends it too.
    useEffect(() => {
        const onHide = () => {
            if (document.visibilityState !== 'hidden') return;
            const phase = phaseRef.current;
            if (phase === 'recording') stopRef.current?.();
            else if (phase === 'armed' || phase === 'starting') lostRef.current?.();
        };
        const onTurn = () => {
            if (phaseRef.current === 'recording') stopRef.current?.();
        };
        document.addEventListener('visibilitychange', onHide);
        window.addEventListener('pagehide', onHide);
        window.addEventListener('orientationchange', onTurn);
        const orientation = typeof screen !== 'undefined' ? screen.orientation : null;
        orientation?.addEventListener?.('change', onTurn);
        return () => {
            document.removeEventListener('visibilitychange', onHide);
            window.removeEventListener('pagehide', onHide);
            window.removeEventListener('orientationchange', onTurn);
            orientation?.removeEventListener?.('change', onTurn);
        };
    }, []);

    // ── Actions ─────────────────────────────────────────────────────────────

    const accept = () => dispatch({ type: 'accept' });
    const closeConsent = () => dispatch({ type: 'consent_closed' });
    const dismissNote = () => dispatch({ type: 'dismiss_note' });

    const decline = () => {
        saveDeclined(cardId);
        dispatch({ type: 'decline' });
    };

    /** The consent sheet's "Turn on camera": the one place the camera and mic are requested. */
    const turnOnCamera = async () => {
        if (!supportRef.current?.ok || phaseRef.current !== 'consent') return;
        dispatch({ type: 'starting' });
        let media;
        try {
            const audio = wantsAudio({ userAgent: navigator.userAgent, iosAudio: IOS_AUDIO });
            media = await navigator.mediaDevices.getUserMedia(captureConstraints({
                lowTier: getDeviceTier() === 'low',
                audio,
                audioConstraints: RAW_MIC_CONSTRAINTS,
            }));
        } catch (err) {
            const name = err?.name || '';
            const unavailable = name === 'NotFoundError' || name === 'NotReadableError' || name === 'OverconstrainedError' || name === 'AbortError';
            if (aliveRef.current) dispatch({ type: 'denied', unavailable });
            return;
        }
        // They backed out (left the page, turned the camera off) while the prompt was up.
        if (!aliveRef.current || phaseRef.current !== 'starting') {
            media.getTracks().forEach((track) => track.stop());
            return;
        }
        streamRef.current = media;
        unregisterRef.current = registerStream(media, RAW_MIC_CONSTRAINTS);
        setStream(media);
        dispatch({ type: 'armed' });
        // The gift was tapped while the prompt was open: no event is coming, so start now.
        if (stageRef.current === 'open') {
            phaseRef.current = 'armed';
            beginRef.current?.();
        }
    };

    const cameraOff = () => {
        releaseCamera();
        dispatch({ type: 'camera_off' });
    };

    const toggleMute = () => {
        const track = streamRef.current?.getAudioTracks?.()[0];
        if (!track) return;
        track.enabled = !track.enabled;
        setMuted(!track.enabled);
    };

    const openReview = () => {
        const clip = clipRef.current;
        if (!clip) return;
        if (!urlRef.current) {
            urlRef.current = URL.createObjectURL(clip.blob);
            setClipUrl(urlRef.current);
        }
        dispatch({ type: 'review_open' });
    };

    const closeReview = () => dispatch({ type: 'review_close' });

    /** "Delete it" before sending: the clip never leaves this phone. */
    const discard = () => {
        revokeClip();
        dispatch({ type: 'discard' });
    };

    /** → true once the clip is sent. */
    const send = async () => {
        const clip = clipRef.current;
        if (!clip || phaseRef.current !== 'review') return false;
        phaseRef.current = 'sending';
        dispatch({ type: 'send_start' });
        const who = senderRef.current;
        const fail = (code) => {
            if (aliveRef.current) dispatch({ type: 'send_failed', error: sendErrorCopy(code, who) });
            return false;
        };

        const freshTicket = async () => {
            const result = await requestTicket(cardId);
            if (!result.ok) return result;
            ticketRef.current = { token: result.ticket, at: Date.now() };
            return result;
        };
        if (!ticketRef.current || Date.now() - ticketRef.current.at > TICKET_REUSE_MS) {
            const result = await freshTicket();
            if (!result.ok) return fail(result.code);
        }

        const attemptUpload = () => {
            const attempt = uploadClip({
                cardId,
                ticket: ticketRef.current.token,
                blob: clip.blob,
                durationMs: clip.durationMs,
                onProgress: (progress) => {
                    if (aliveRef.current) dispatch({ type: 'progress', progress });
                },
            });
            uploadRef.current = attempt;
            return attempt.promise;
        };
        let result = await attemptUpload();
        if (!result.ok && result.code === 'invalid_ticket' && aliveRef.current) {
            // The ticket outlived its 45 minutes (a long review): ask for a new one, once.
            const renewed = await freshTicket();
            if (renewed.ok) result = await attemptUpload();
        }
        uploadRef.current = null;
        if (!aliveRef.current) return false;

        if (result.ok) {
            const record = { reactionId: result.reactionId, deleteToken: result.deleteToken, expiresAt: result.expiresAt };
            saveSent(cardId, record);
            revokeClip();
            dispatch({ type: 'sent', record });
            return true;
        } else if (result.code === 'ticket_used') {
            // An earlier try got through and only its answer was lost: it is sent, but its delete token is gone.
            revokeClip();
            dispatch({ type: 'sent', record: { reactionId: '', deleteToken: '', expiresAt: null } });
            return true;
        }
        return fail(result.code);
    };

    const cancelSend = () => uploadRef.current?.abort();

    /** "Delete my reaction" after it was sent. */
    const deleteSent = async () => {
        const record = state.sent;
        if (!record) return;
        if (record.reactionId) {
            const result = await deleteSentReaction(cardId, record);
            if (!aliveRef.current) return;
            if (!result.ok) {
                dispatch({ type: 'delete_failed', error: sendErrorCopy(result.code === 'network' ? 'network' : 'server_error', sender) });
                return;
            }
        }
        clearSent(cardId);
        dispatch({ type: 'deleted' });
    };

    return {
        state,
        support,
        stream,
        muted,
        clipUrl,
        clipMs,
        accept,
        closeConsent,
        decline,
        turnOnCamera,
        cameraOff,
        toggleMute,
        startNow: beginRecording,
        stopRecording,
        openReview,
        closeReview,
        send,
        cancelSend,
        discard,
        deleteSent,
        dismissNote,
    };
}
