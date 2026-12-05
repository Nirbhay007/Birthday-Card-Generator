'use client';

import { useEffect, useId, useRef } from 'react';
import { Eye, Lock, Video, X } from 'lucide-react';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import { REACTION_MAX_MS, REACTION_RETENTION_DAYS } from './reactionSupport';

/** "the person who made this card" → "The person who made this card". */
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The gate's one reaction line, a card pinned to the bottom of the screen:
 * "🎥 {sender} would love to see your reaction" [Record my reaction] [No thanks].
 * Ignoring it records nothing and asks for nothing. `sender` is a display name.
 */
export function ReactionAsk({ sender, onAccept, onDecline }) {
    return (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[46] flex justify-center px-3" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
            <section aria-label="Record your reaction" className="bgc-solid pointer-events-auto w-full max-w-[420px] rounded-2xl p-3.5 shadow-lift">
                <p className="m-0 text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">
                    <span aria-hidden="true" className="mr-1.5">🎥</span>
                    {sentence(sender)} would love to see your reaction
                </p>
                <div className="mt-2.5 flex gap-2">
                    <button type="button" onClick={onAccept} className="bgc-btn bgc-btn-accent h-11 min-w-0 flex-1 px-3 text-sm">
                        Record my reaction
                    </button>
                    <button type="button" onClick={onDecline} className="bgc-btn bgc-btn-ghost h-11 px-4 text-sm">
                        No thanks
                    </button>
                </div>
            </section>
        </div>
    );
}

/** The rehearsal's version of the ask (the owner's own preview): nothing records. */
export function ReactionPreviewNote({ name }) {
    return (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[46] flex justify-center px-3" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
            <p role="note" className="bgc-solid pointer-events-auto m-0 w-full max-w-[420px] rounded-2xl px-3.5 py-3 text-sm font-semibold leading-snug shadow-lift [overflow-wrap:anywhere]">
                <span aria-hidden="true" className="mr-1.5">🎥</span>
                Preview: {name} is asked here. Nothing records in a preview.
            </p>
        </div>
    );
}

const NOTES = {
    denied: "Your camera is off, so nothing is recorded. Tap the gift whenever you're ready.",
    unavailable: "We couldn't use your camera, so nothing is recorded. Tap the gift whenever you're ready.",
    camera_lost: 'Your camera turned off when you left the page. Nothing was recorded.',
    too_short: 'That was too short to keep. Nothing was sent.',
    discarded: 'Deleted. Nothing was sent.',
    deleted: 'Your reaction was deleted.',
};

const NOTE_MS = 9000;

/**
 * A one-line result in the same spot as the ask (camera refused, recording too
 * short, deleted ...). Goes away by itself; `onTryAgain` is offered after a
 * refused or lost camera.
 */
export function ReactionNote({ note, onTryAgain, onClose }) {
    const text = NOTES[note];
    const closeRef = useRef(onClose);
    useEffect(() => {
        closeRef.current = onClose;
    });
    useEffect(() => {
        if (!text) return undefined;
        const timer = window.setTimeout(() => closeRef.current?.(), NOTE_MS);
        return () => window.clearTimeout(timer);
    }, [text]);
    if (!text) return null;
    const retry = note === 'denied' || note === 'unavailable' || note === 'camera_lost';
    return (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[46] flex justify-center px-3" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
            <section role="status" className="bgc-solid pointer-events-auto relative w-full max-w-[420px] rounded-2xl py-3 pl-3.5 pr-12 shadow-lift">
                <p className="m-0 text-sm font-semibold leading-snug">{text}</p>
                {retry && onTryAgain ? (
                    <button type="button" onClick={onTryAgain} className="bgc-btn bgc-btn-ghost mt-2 h-11 px-4 text-sm">
                        Try again
                    </button>
                ) : null}
                <button type="button" onClick={onClose} aria-label="Dismiss" className="bgc-focus bgc-muted absolute right-1 top-1 grid h-11 w-11 place-items-center rounded-full">
                    <X size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
            </section>
        </div>
    );
}

/**
 * The consent sheet. Wording is fixed by the privacy and terms pages: change it
 * here only together with them (and with REACTION_CONSENT_VERSION on the server).
 * Title "Record your reaction for {sender}?"; "the person who made this card"
 * when the card has no sender name. [Turn on camera] is the only control that
 * asks the browser for the camera.
 */
export function ReactionConsent({ open, starting, sender, onTurnOn, onClose }) {
    const titleId = useId();
    const turnOnRef = useRef(null);
    const who = sender || 'the person who made this card';
    return (
        <Sheet open={open} onClose={onClose} labelledBy={titleId} size="sm" closeLabel="Close" initialFocusRef={turnOnRef} dismissible={!starting}>
            <div className="pb-2 pt-1">
                <h2 id={titleId} className="m-0 pr-10 font-display text-display-m text-ink [overflow-wrap:anywhere]">
                    Record your reaction for {who}?
                </h2>
                <ul className="m-0 mt-4 flex list-none flex-col gap-3.5 p-0 text-[15px] leading-snug text-ink">
                    <li className="flex gap-3">
                        <Video size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
                        <span>Your front camera and microphone record for {REACTION_MAX_MS / 1000} seconds, starting when you tap the gift. You&apos;ll see yourself the whole time.</span>
                    </li>
                    <li className="flex gap-3">
                        <Eye size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
                        <span>You watch it first. Nothing is sent unless you tap Send.</span>
                    </li>
                    <li className="flex gap-3">
                        <Lock size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-muted" aria-hidden="true" />
                        <span>Only {who} can see it. It&apos;s deleted after {REACTION_RETENTION_DAYS} days, and you can delete it any time.</span>
                    </li>
                </ul>
                <p className="m-0 mt-4 text-sm text-muted">
                    For people 18 and over. How we handle it:{' '}
                    <a href="/privacy#reactions" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center font-semibold text-ink underline underline-offset-4">
                        Privacy
                    </a>
                </p>
                <div className="mt-2 flex flex-col gap-2">
                    <Button ref={turnOnRef} variant="primary" size="lg" fullWidth loading={starting} onClick={onTurnOn}>
                        Turn on camera
                    </Button>
                    <Button variant="secondary" fullWidth onClick={onClose} disabled={starting}>
                        Not now
                    </Button>
                </div>
            </div>
        </Sheet>
    );
}
