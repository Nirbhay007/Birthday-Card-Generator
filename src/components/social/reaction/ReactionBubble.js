'use client';

import { useEffect, useRef } from 'react';
import { Mic, MicOff, VideoOff } from 'lucide-react';
import { REACTION_MAX_MS, clock } from './reactionSupport';

const RING_R = 51;
const RING_LENGTH = 2 * Math.PI * RING_R;
// A tap on the bubble this soon after recording began is the gift tap's echo, not a "stop".
const STOP_GUARD_MS = 1000;

/**
 * The recipient's own camera, 112 px, bottom-left. The recipient can always see
 * themselves while the camera is on:
 *
 *   armed      "Recording starts when you tap the gift" with Mute mic and
 *              Camera off. (If the gift is already open, a tap on the bubble
 *              starts it.)
 *   recording  the 15 s ring fills, "REC 0:07"; a tap on the bubble stops it.
 *
 * The ring moves once a second (a stepped fill under reduced motion, a
 * smooth one otherwise) and the counter is text, so nothing here depends on
 * motion.
 */
export default function ReactionBubble({ phase, stream, muted, elapsedMs, stageOpen, onToggleMute, onCameraOff, onStart, onStop }) {
    const videoRef = useRef(null);
    const recording = phase === 'recording';

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return undefined;
        video.srcObject = stream || null;
        if (stream) video.play?.().catch(() => {});
        return () => {
            video.srcObject = null;
        };
    }, [stream]);

    const tapBubble = () => {
        if (recording) {
            if (elapsedMs >= STOP_GUARD_MS) onStop();
        } else if (stageOpen) {
            onStart();
        }
    };
    const tappable = recording || stageOpen;
    const progress = Math.min(1, elapsedMs / REACTION_MAX_MS);

    return (
        <div className="pointer-events-none fixed left-3 z-[46]" style={{ bottom: 'max(18px, calc(env(safe-area-inset-bottom) + 6px))' }}>
            <div className="pointer-events-auto flex items-end gap-2.5">
                <button
                    type="button"
                    onClick={tapBubble}
                    disabled={!tappable}
                    aria-label={recording ? 'Stop recording' : stageOpen ? 'Start recording' : 'Your camera preview. Recording starts when you tap the gift'}
                    className="bgen-rx-bubble bgc-focus rounded-full disabled:cursor-default"
                >
                    <video ref={videoRef} className="bgen-rx-video" muted playsInline autoPlay aria-hidden="true" />
                    <svg className="bgen-rx-ring" viewBox="0 0 112 112" aria-hidden="true" focusable="false">
                        <circle className="bgen-rx-ring-track" cx="56" cy="56" r={RING_R} fill="none" strokeWidth="5" />
                        {recording ? (
                            <circle
                                className="bgen-rx-ring-arc"
                                cx="56"
                                cy="56"
                                r={RING_R}
                                fill="none"
                                strokeWidth="5"
                                strokeDasharray={RING_LENGTH}
                                strokeDashoffset={RING_LENGTH * progress}
                            />
                        ) : null}
                    </svg>
                    {recording ? (
                        <span className="bgen-rx-rec" aria-hidden="true">
                            <span className="bgen-rx-dot" />
                            REC {clock(elapsedMs)}
                        </span>
                    ) : null}
                </button>

                {!recording ? (
                    <div className="bgc-solid mb-1 flex w-[190px] flex-col gap-2 rounded-2xl p-2.5 shadow-lift">
                        <p className="m-0 text-[13px] font-semibold leading-snug">
                            {stageOpen ? 'Tap your picture to start recording' : 'Recording starts when you tap the gift'}
                        </p>
                        <div className="flex gap-1.5">
                            <button
                                type="button"
                                onClick={onToggleMute}
                                aria-pressed={muted}
                                className="bgc-btn bgc-btn-ghost h-11 min-w-0 flex-1 px-1.5 text-xs"
                            >
                                {muted ? <MicOff size={16} strokeWidth={1.75} aria-hidden="true" /> : <Mic size={16} strokeWidth={1.75} aria-hidden="true" />}
                                <span>{muted ? 'Unmute mic' : 'Mute mic'}</span>
                            </button>
                            <button type="button" onClick={onCameraOff} className="bgc-btn bgc-btn-ghost h-11 min-w-0 flex-1 px-1.5 text-xs">
                                <VideoOff size={16} strokeWidth={1.75} aria-hidden="true" />
                                <span>Camera off</span>
                            </button>
                        </div>
                    </div>
                ) : null}
            </div>
        </div>
    );
}
