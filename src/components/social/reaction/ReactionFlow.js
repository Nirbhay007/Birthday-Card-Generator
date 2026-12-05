'use client';

import { useState } from 'react';
import { Play, Trash2, Video } from 'lucide-react';
import '../social.css';
import useReactionRecorder from './useReactionRecorder';
import { ReactionAsk, ReactionConsent, ReactionNote, ReactionPreviewNote } from './ReactionAsk';
import ReactionBubble from './ReactionBubble';
import ReactionReview from './ReactionReview';

const LIVE_TEXT = {
    armed: 'Your camera is on. Recording starts when you tap the gift.',
    recording: 'Recording. Tap your picture to stop.',
    ready: 'Your reaction is ready.',
    sent: 'Your reaction was sent.',
};

/**
 * ReactionFlow({ page, stage, preview = false, holdAsk = false })
 *
 * The recipient's side of "Their reaction", mounted once by SocialLayer and
 * kept mounted across the stages (the camera and the clip outlive the gate).
 *   page     the client page: id, senderName, recipientName
 *   stage    'countdown' | 'gate' | 'open'. The ask shows on the gate only
 *   preview  the owner's rehearsal: shows "Preview: {name} is asked here.
 *            Nothing records in a preview." and nothing else
 *   holdAsk  the live party has the gate's one ask: stay quiet until it is gone
 *
 * Renders nothing when this device cannot record (no camera API,
 * MediaRecorder or video type, or an app's in-app browser). Consent first:
 * the camera is only requested from the consent sheet's [Turn on camera].
 */
export default function ReactionFlow({ page, stage, preview = false, holdAsk = false }) {
    const cardId = page.id;
    const senderName = (page.senderName || '').trim();
    // Buttons and "Sent to {sender}" read better with "them" than with a role.
    const who = senderName || 'them';
    const rx = useReactionRecorder({ cardId, stage, sender: who });
    const { state } = rx;
    const phase = state.phase;
    const [sentOpen, setSentOpen] = useState(false);

    if (preview) {
        return stage === 'gate' && page.reactionAsk ? <ReactionPreviewNote name={(page.recipientName || 'They').trim() || 'They'} /> : null;
    }
    if (!rx.support?.ok && phase !== 'sent') return null;

    const camera = phase === 'armed' || phase === 'recording';
    const reviewOpen = phase === 'review' || phase === 'sending' || (phase === 'sent' && sentOpen);
    const askShown = phase === 'idle' && stage === 'gate' && !holdAsk;
    const noteShown = phase === 'done' && !!state.note && state.note !== 'declined' && state.note !== 'camera_off';

    const send = async () => {
        if (await rx.send()) setSentOpen(true);
    };
    const closeReview = () => {
        if (phase === 'sent') setSentOpen(false);
        else rx.closeReview();
    };

    return (
        <>
            <p className="sr-only" role="status" aria-live="polite">{LIVE_TEXT[phase] || ''}</p>

            {askShown ? <ReactionAsk sender={senderName || 'the person who made this card'} onAccept={rx.accept} onDecline={rx.decline} /> : null}
            {noteShown ? <ReactionNote note={state.note} onTryAgain={rx.accept} onClose={rx.dismissNote} /> : null}

            <ReactionConsent
                open={phase === 'consent' || phase === 'starting'}
                starting={phase === 'starting'}
                sender={senderName}
                onTurnOn={rx.turnOnCamera}
                onClose={rx.closeConsent}
            />

            {camera ? (
                <ReactionBubble
                    phase={phase}
                    stream={rx.stream}
                    muted={rx.muted}
                    elapsedMs={state.elapsedMs}
                    stageOpen={stage === 'open'}
                    onToggleMute={rx.toggleMute}
                    onCameraOff={rx.cameraOff}
                    onStart={rx.startNow}
                    onStop={rx.stopRecording}
                />
            ) : null}

            {phase === 'ready' ? (
                <div className="pointer-events-none fixed left-3 z-[46]" style={{ bottom: 'max(16px, env(safe-area-inset-bottom))' }}>
                    <div className="bgc-solid pointer-events-auto flex items-center gap-1 rounded-full p-1 shadow-lift">
                        <button type="button" onClick={rx.openReview} className="bgc-btn bgc-btn-accent h-11 px-4 text-sm">
                            <Play size={16} strokeWidth={1.75} aria-hidden="true" />
                            <span>Your reaction is ready · Watch it</span>
                        </button>
                        <button type="button" onClick={rx.discard} aria-label="Delete the recording" className="bgc-btn bgc-focus h-11 w-11">
                            <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                    </div>
                </div>
            ) : null}

            {phase === 'sent' && !sentOpen ? (
                <div className="pointer-events-none fixed left-3 z-[46]" style={{ bottom: 'max(16px, env(safe-area-inset-bottom))' }}>
                    <button
                        type="button"
                        onClick={() => setSentOpen(true)}
                        className="bgc-solid bgc-btn bgc-focus pointer-events-auto h-11 gap-2 px-4 text-sm shadow-lift"
                    >
                        <Video size={16} strokeWidth={1.75} aria-hidden="true" />
                        <span>Reaction sent · Delete</span>
                    </button>
                </div>
            ) : null}

            <ReactionReview
                open={reviewOpen}
                phase={phase}
                sender={who}
                clipUrl={rx.clipUrl}
                progress={state.progress}
                error={state.error}
                sentUnknown={phase === 'sent' && !state.sent?.reactionId}
                onSend={send}
                onCancel={rx.cancelSend}
                onDiscard={rx.discard}
                onDelete={rx.deleteSent}
                onClose={closeReview}
            />
        </>
    );
}
