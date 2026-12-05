'use client';

import { useId, useRef, useState } from 'react';
import { Check, MessageCircle, Send, Trash2 } from 'lucide-react';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import { REACTION_RETENTION_DAYS } from './reactionSupport';

/**
 * ReactionReview({ open, phase, sender, clipUrl, progress, error, sentUnknown,
 *                  onSend, onCancel, onDiscard, onDelete, onClose })
 *
 * The recipient's own sheet, in three views of the same dialog:
 *   review   they watch the clip (their own blob: URL, nothing uploaded yet);
 *            [Send to {sender}] [Delete it]
 *   sending  a progress bar; [Cancel]
 *   sent     "Sent to {sender}. Only they can see it." with [Delete my
 *            reaction] (asks once) and [Tell {sender} on WhatsApp], a text with
 *            no link and no promo.
 * `sender` is a display name ("them" when the card has none). `error` is a
 * plain sentence for a failed send; the clip is kept so Send can be tried again.
 * `sentUnknown`: an earlier try got through but its delete token was lost.
 */
export default function ReactionReview({ open, phase, sender, clipUrl, progress, error, sentUnknown, onSend, onCancel, onDiscard, onDelete, onClose }) {
    const titleId = useId();
    const primaryRef = useRef(null);
    const [confirming, setConfirming] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const sending = phase === 'sending';
    const sent = phase === 'sent';
    const percent = Math.round((progress || 0) * 100);

    const whatsApp = `https://wa.me/?text=${encodeURIComponent('I opened your birthday card and sent you my reaction 🎥 Open the card on the phone you made it on to watch it.')}`;

    const close = () => {
        setConfirming(false);
        onClose?.();
    };

    const remove = async () => {
        setDeleting(true);
        try {
            await onDelete?.();
        } finally {
            setDeleting(false);
            setConfirming(false);
        }
    };

    return (
        <Sheet open={open} onClose={close} labelledBy={titleId} size="sm" closeLabel="Close" dismissible={!sending} hideClose={sending} initialFocusRef={primaryRef}>
            <div className="pb-2 pt-1">
                {sent ? (
                    <>
                        <div className="flex items-start gap-3 pr-10">
                            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-success text-white" aria-hidden="true">
                                <Check size={18} strokeWidth={2.25} />
                            </span>
                            <div className="min-w-0">
                                <h2 id={titleId} className="m-0 font-display text-display-m text-ink [overflow-wrap:anywhere]">
                                    Sent to {sender}
                                </h2>
                                <p className="m-0 mt-1 text-[15px] text-muted">Only they can see it. It&apos;s deleted after {REACTION_RETENTION_DAYS} days.</p>
                            </div>
                        </div>
                        {sentUnknown ? (
                            <p className="m-0 mt-3 text-sm text-muted">If you&apos;d like it removed, contact us from the Privacy page and we&apos;ll delete it.</p>
                        ) : null}
                        {error ? <p role="alert" className="m-0 mt-3 text-sm font-medium text-danger">{error}</p> : null}
                        <div className="mt-4 flex flex-col gap-2">
                            <Button ref={primaryRef} as="a" variant="whatsapp" fullWidth href={whatsApp} target="_blank" rel="noopener noreferrer" leading={<MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" />}>
                                Tell {sender} on WhatsApp
                            </Button>
                            {!sentUnknown && !confirming ? (
                                <Button variant="secondary" fullWidth onClick={() => setConfirming(true)} leading={<Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />}>
                                    Delete my reaction
                                </Button>
                            ) : null}
                            {confirming ? (
                                <div className="rounded-2xl border border-line-strong p-3" role="group" aria-label="Confirm delete">
                                    <p className="m-0 text-[15px] font-semibold text-ink">Delete your reaction?</p>
                                    <p className="m-0 mt-1 text-sm text-muted">{sender} won&apos;t be able to watch it any more.</p>
                                    <div className="mt-3 flex gap-2">
                                        <Button variant="secondary" className="flex-1" onClick={() => setConfirming(false)} disabled={deleting}>Keep it</Button>
                                        <Button variant="primary" className="flex-1" onClick={remove} loading={deleting}>Yes, delete it</Button>
                                    </div>
                                </div>
                            ) : null}
                            <Button variant="ghost" fullWidth onClick={close}>Done</Button>
                        </div>
                    </>
                ) : (
                    <>
                        <h2 id={titleId} className="m-0 pr-10 font-display text-display-m text-ink">Your reaction</h2>
                        <p className="m-0 mt-1 text-[15px] text-muted [overflow-wrap:anywhere]">
                            Only {sender} can see it. Nothing is sent unless you tap Send.
                        </p>
                        <div className="mt-3 overflow-hidden rounded-2xl bg-ink">
                            {clipUrl ? (
                                <video src={clipUrl} controls playsInline preload="metadata" className="max-h-[50dvh] w-full" aria-label="Your recorded reaction" />
                            ) : null}
                        </div>
                        {error ? <p role="alert" className="m-0 mt-3 text-sm font-medium text-danger">{error}</p> : null}
                        {sending ? (
                            <div className="mt-4">
                                <div
                                    role="progressbar"
                                    aria-label="Sending your reaction"
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={percent}
                                    className="h-2.5 overflow-hidden rounded-full bg-paper-2"
                                >
                                    <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.max(4, percent)}%`, transition: 'width 200ms linear' }} />
                                </div>
                                <p className="m-0 mt-2 text-sm text-muted" aria-live="polite">Sending to {sender}… {percent}%</p>
                                <Button variant="secondary" fullWidth className="mt-3" onClick={onCancel}>Cancel</Button>
                            </div>
                        ) : (
                            <div className="mt-4 flex flex-col gap-2">
                                <Button ref={primaryRef} variant="primary" size="lg" fullWidth onClick={onSend} leading={<Send size={18} strokeWidth={1.75} aria-hidden="true" />}>
                                    {error ? `Try sending to ${sender} again` : `Send to ${sender}`}
                                </Button>
                                <Button variant="secondary" fullWidth onClick={onDiscard} leading={<Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />}>
                                    Delete it
                                </Button>
                            </div>
                        )}
                    </>
                )}
            </div>
        </Sheet>
    );
}
