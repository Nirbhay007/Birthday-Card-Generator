'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Download, Play, Trash2 } from 'lucide-react';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { toast } from '@/components/ui/toast';
import { track } from '@/lib/track';
import { TRACK_PATH, deleteReaction, dayLabel, durationLabel, failureText, fetchReactionBlob, markWatched, reactionFileName, whenLabel } from './ownerApi';

function ReactionItem({ cardId, name, reaction, index, total, autoLoad, onWatched, onDeleted }) {
    const [phase, setPhase] = useState(autoLoad ? 'loading' : 'idle'); // idle | loading | ready | error
    const [wanted, setWanted] = useState(autoLoad);
    const [attempt, setAttempt] = useState(0);
    const [url, setUrl] = useState('');
    const [problem, setProblem] = useState('');
    const [confirming, setConfirming] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const watchedRef = useRef(!!reaction.watchedAt);
    const label = total > 1 ? `Reaction ${index + 1} of ${total}` : `${name}’s reaction`;

    // The clip is fetched once it is wanted (the first at once, the others on a tap; when the one above
    // is deleted the next becomes the first) and again on "Try again".
    const fetching = wanted || autoLoad;
    const shown = phase === 'idle' && autoLoad ? 'loading' : phase;
    useEffect(() => {
        if (!fetching) return undefined;
        let alive = true;
        let made = '';
        (async () => {
            const result = await fetchReactionBlob(cardId, reaction.id);
            if (!alive) return;
            if (!result.ok) {
                setProblem(failureText(result, 'We could not load the video. Try again in a moment.'));
                setPhase('error');
                return;
            }
            // The route sets the type and a Blob keeps it, so the browser picks the right decoder.
            made = URL.createObjectURL(result.blob);
            setUrl(made);
            setPhase('ready');
        })();
        return () => {
            alive = false;
            if (made) URL.revokeObjectURL(made);
        };
    }, [fetching, attempt, cardId, reaction.id]);

    const load = () => {
        setProblem('');
        setPhase('loading');
        setWanted(true);
        setAttempt((n) => n + 1);
    };

    const onPlay = async () => {
        if (watchedRef.current) return;
        watchedRef.current = true;
        track('reaction_watch', { path: TRACK_PATH, cardId });
        const result = await markWatched(cardId, reaction.id);
        if (result.ok) onWatched(reaction.id, result.watchedAt);
        else watchedRef.current = false;
    };

    const remove = async () => {
        setDeleting(true);
        const result = await deleteReaction(cardId, reaction.id);
        if (!result.ok) {
            setDeleting(false);
            setProblem(failureText(result, 'We could not delete it. Try again in a moment.'));
            return;
        }
        track('reaction_delete', { path: TRACK_PATH, cardId });
        toast({ title: 'Reaction deleted', description: 'It is gone from our servers.', tone: 'success' });
        onDeleted(reaction.id);
    };

    const ends = dayLabel(reaction.expiresAt);

    return (
        <li className="rounded-2xl border border-velvet-line bg-velvet-3 p-3">
            <div className="flex items-baseline justify-between gap-3">
                <p className="m-0 text-[15px] font-semibold text-velvet-ink">{label}</p>
                <p className="m-0 shrink-0 text-xs text-velvet-muted">{whenLabel(reaction.createdAt)} · {durationLabel(reaction.durationMs)}</p>
            </div>

            <div className="mt-2.5">
                {shown === 'ready' ? (
                    <video
                        src={url}
                        controls
                        playsInline
                        preload="metadata"
                        onPlay={onPlay}
                        aria-label={`${label}, ${durationLabel(reaction.durationMs)}`}
                        className="max-h-[56dvh] w-full rounded-xl bg-black object-contain"
                    />
                ) : (
                    <div className="grid aspect-[4/3] w-full place-items-center rounded-xl bg-velvet">
                        {shown === 'loading' ? <FlameSpinner size={28} tone="gold" label="Loading the reaction" /> : null}
                        {shown === 'idle' ? (
                            <Button variant="velvet" onClick={load} leading={<Play size={18} strokeWidth={1.75} aria-hidden="true" />}>
                                Load video
                            </Button>
                        ) : null}
                        {shown === 'error' ? (
                            <div className="px-4 text-center">
                                <p role="alert" className="m-0 text-sm text-velvet-ink">{problem}</p>
                                <Button variant="velvet" className="mt-3" onClick={load}>Try again</Button>
                            </div>
                        ) : null}
                    </div>
                )}
            </div>

            {confirming ? (
                <div className="mt-3 rounded-2xl border border-velvet-ink/30 p-3" role="group" aria-label="Delete this reaction">
                    <p className="m-0 text-sm font-semibold text-velvet-ink">Delete this reaction for good? It can’t be brought back.</p>
                    <div className="mt-2.5 flex gap-2">
                        <Button variant="velvet" className="flex-1" disabled={deleting} onClick={() => setConfirming(false)}>Keep it</Button>
                        <Button variant="velvet" className="flex-1 !border-velvet-ink !bg-velvet-ink !text-velvet" disabled={deleting} onClick={remove}>{deleting ? 'Deleting…' : 'Delete it'}</Button>
                    </div>
                </div>
            ) : (
                <div className="mt-3 flex gap-2">
                    {shown === 'ready' ? (
                        <Button
                            as="a"
                            href={url}
                            download={reactionFileName(name, reaction.mime)}
                            variant="velvet"
                            className="flex-1"
                            onClick={() => track('reaction_download', { path: TRACK_PATH, cardId })}
                            leading={<Download size={18} strokeWidth={1.75} aria-hidden="true" />}
                        >
                            Download
                        </Button>
                    ) : null}
                    <Button variant="velvet" className="flex-1" onClick={() => setConfirming(true)} leading={<Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />}>
                        Delete
                    </Button>
                </div>
            )}
            {shown !== 'error' && problem ? <p role="alert" className="m-0 mt-2 text-sm text-velvet-ink">{problem}</p> : null}
            {ends ? <p className="m-0 mt-2 text-xs text-velvet-muted">Deleted automatically on {ends}. Download it to keep it.</p> : null}
        </li>
    );
}

/**
 * ReactionViewer({ open, onClose, page, reactions, onWatched, onDeleted })
 *
 * The creator's player for the reaction videos their recipient chose to send
 * (OwnerSocialCard opens it from "Watch", or on ?reaction=1 from the email).
 * `reactions` is the list from ownerApi.listReactions(), newest first, up to 3.
 * Each clip loads into a Blob on its own (the first at once, the rest on a tap)
 * and is marked watched on its first play, which cancels the reminder email.
 * `onWatched(id, watchedAt)` and `onDeleted(id)` let the owner of the list
 * keep it current. Download saves the file; Delete asks once.
 */
export default function ReactionViewer({ open, onClose, page, reactions, onWatched, onDeleted }) {
    const titleId = useId();
    const headingRef = useRef(null);
    const name = (page?.recipientName || '').trim() || 'Their';
    const possessive = page?.recipientName ? `${name}’s` : 'Their';

    const deleted = (id) => {
        onDeleted(id);
        // The delete button that had focus is gone: keep the reader inside the sheet.
        headingRef.current?.focus();
    };

    return (
        <Sheet open={open} onClose={onClose} labelledBy={titleId} tone="velvet" size="sm" closeLabel="Close reaction">
            <div className="px-5 pb-3 pt-6 sm:px-7">
                <p className="eyebrow-velvet m-0">Their reaction</p>
                <h2 id={titleId} ref={headingRef} tabIndex={-1} className="m-0 mt-1 font-display text-display-m text-velvet-ink outline-none">
                    {reactions.length > 1 ? `${possessive} ${reactions.length} reactions` : `${possessive} reaction`}
                </h2>
                <p className="m-0 mt-2 text-[15px] text-velvet-muted">Only you can see this. It is stored privately and deleted after 30 days.</p>

                {reactions.length === 0 ? (
                    <div className="mt-5">
                        <p className="m-0 text-[15px] text-velvet-ink">There is no reaction here now.</p>
                        <Button variant="velvet" className="mt-3" onClick={onClose}>Close</Button>
                    </div>
                ) : (
                    <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
                        {reactions.map((reaction, index) => (
                            <ReactionItem
                                key={reaction.id}
                                cardId={page.id}
                                name={page?.recipientName || ''}
                                reaction={reaction}
                                index={index}
                                total={reactions.length}
                                autoLoad={index === 0}
                                onWatched={onWatched}
                                onDeleted={deleted}
                            />
                        ))}
                    </ul>
                )}
            </div>
        </Sheet>
    );
}
