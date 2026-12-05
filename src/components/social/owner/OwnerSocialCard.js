'use client';

import { useEffect, useRef, useState } from 'react';
import { PartyPopper, Video } from 'lucide-react';
import { toast } from '@/components/ui/toast';
import { copyText } from '@/components/hubs/clipboard';
import { PARTY_LIVE, REACTIONS_LIVE } from '@/lib/features';
import { PLAN_RANK } from '@/lib/planRank';
import { track } from '@/lib/track';
import { TRACK_PATH, failureText, listReactions, partyRowView, whenLabel } from './ownerApi';
import { nextBoundary, windowPhase } from '../party/partyUtils';
import ReactionViewer from './ReactionViewer';

// Coming back to the tab refreshes the list, at most this often.
const REFRESH_GAP_MS = 5000;

function wantsViewerFromUrl() {
    try {
        return new URLSearchParams(window.location.search).get('reaction') === '1';
    } catch {
        return false;
    }
}

/**
 * OwnerSocialCard({ page, plan })
 *
 * The creator's two social rows, first in OwnerDock's stack of cards. It shows
 * only what applies and renders nothing otherwise (so the dock stays as it was):
 *
 *   Reaction (Premiere and up, REACTIONS_LIVE)  once their recipient has sent
 *     one: "{Name}'s reaction · Watch", with a New badge until it is watched.
 *     The list is fetched on mount and when the tab is shown again. Watch opens
 *     ReactionViewer (play, Download, Delete, expiry); so does opening the card
 *     with ?reaction=1 from the "reaction is ready" email, and that param is
 *     then removed from the address bar.
 *   Party (Group, PARTY_LIVE, page.party)  "Live party · opens 10:00 PM, 14 Dec"
 *     with [Copy party link] (/b/{id}?party=1) and, while the room is open,
 *     [Join as host]. It dispatches window 'bgen:party_host_join' (PartyLayer,
 *     mounted by SocialLayer for ownerView, answers) and follows the host's
 *     status through 'bgen:party_status' { status, count }. Gone once the party
 *     window has closed.
 *
 * `page` needs { id, recipientName, party }, `plan` is 'free'|'vip'|'premiere'|'group'.
 * Tracks party_link_copy and party_host_join (owner side only).
 */
export default function OwnerSocialCard({ page, plan }) {
    const cardId = page?.id;
    const name = (page?.recipientName || '').trim() || 'They';
    const possessive = page?.recipientName ? `${name}’s` : 'Their';
    const rank = PLAN_RANK[plan] ?? 0;
    const reactionsOn = REACTIONS_LIVE && rank >= PLAN_RANK.premiere && !!cardId;
    const partyWindow = PARTY_LIVE && plan === 'group' ? page?.party || null : null;

    const [reactions, setReactions] = useState(null);
    const [viewerOpen, setViewerOpen] = useState(wantsViewerFromUrl);
    const [room, setRoom] = useState({ status: 'idle', count: 0 });
    const [now, setNow] = useState(() => Date.now());
    const lastRefreshRef = useRef(0);
    const viewerOpenRef = useRef(viewerOpen);
    useEffect(() => {
        viewerOpenRef.current = viewerOpen;
    });

    // The "reaction is ready" email links here with ?reaction=1; it opens the viewer once, then is gone.
    useEffect(() => {
        if (!wantsViewerFromUrl()) return;
        try {
            const url = new URL(window.location.href);
            url.searchParams.delete('reaction');
            window.history.replaceState(window.history.state, '', url);
        } catch {
            // an address bar we cannot rewrite: harmless
        }
    }, []);

    useEffect(() => {
        if (!reactionsOn) return undefined;
        let alive = true;
        const refresh = async () => {
            lastRefreshRef.current = Date.now();
            const result = await listReactions(cardId);
            if (!alive) return;
            if (result.ok) {
                setReactions(result.reactions);
                return;
            }
            // Opened from the email but the list would not load: say so instead of showing nothing.
            if (viewerOpenRef.current) {
                toast({ title: 'We could not load the reaction', description: failureText(result), tone: 'error' });
                setViewerOpen(false);
            }
        };
        const refreshIfStale = () => {
            if (Date.now() - lastRefreshRef.current >= REFRESH_GAP_MS) refresh();
        };
        const onVisible = () => {
            if (document.visibilityState === 'visible') refreshIfStale();
        };
        refresh();
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', refreshIfStale);
        return () => {
            alive = false;
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', refreshIfStale);
        };
    }, [reactionsOn, cardId]);

    useEffect(() => {
        if (!partyWindow) return undefined;
        const onStatus = (event) => setRoom({ status: event.detail?.status || 'idle', count: Number(event.detail?.count) || 0 });
        window.addEventListener('bgen:party_status', onStatus);
        return () => window.removeEventListener('bgen:party_status', onStatus);
    }, [partyWindow]);

    // The row follows the party window: it opens, then closes, while the card is on screen.
    useEffect(() => {
        if (!partyWindow) return undefined;
        const next = nextBoundary(partyWindow, Date.now());
        if (next === null) return undefined;
        const timer = window.setTimeout(() => setNow(Date.now()), Math.min(next - Date.now() + 100, 6 * 3600 * 1000));
        return () => window.clearTimeout(timer);
    }, [partyWindow, now]);

    const copyPartyLink = async () => {
        const url = `${window.location.origin}/b/${cardId}?party=1`;
        track('party_link_copy', { path: TRACK_PATH, cardId });
        if (await copyText(url)) toast({ title: 'Party link copied', description: 'Friends who open it join the live party.', tone: 'success' });
        else toast({ title: 'Copy this link', description: url });
    };

    const joinAsHost = () => {
        track('party_host_join', { path: TRACK_PATH, cardId });
        try {
            window.dispatchEvent(new CustomEvent('bgen:party_host_join'));
        } catch {
            // no window events: nothing can answer
        }
    };

    const list = reactions || [];
    const unwatched = list.some((reaction) => !reaction.watchedAt);
    const party = partyWindow
        ? partyRowView({ phase: windowPhase(partyWindow, now), status: room.status, count: room.count, opensAt: partyWindow.opensAt })
        : { show: false };
    const showReaction = reactionsOn && list.length > 0;

    const onWatched = (id, watchedAt) => setReactions((current) => (current || []).map((reaction) => (reaction.id === id ? { ...reaction, watchedAt: watchedAt || new Date().toISOString() } : reaction)));
    const onDeleted = (id) => {
        const rest = list.filter((reaction) => reaction.id !== id);
        setReactions(rest);
        if (rest.length === 0) setViewerOpen(false);
    };

    return (
        <>
            {showReaction || party.show ? (
                <section aria-label="Reaction and live party" className="bgc-solid pointer-events-auto w-full max-w-[460px] rounded-2xl px-3.5 py-1.5 shadow-lift">
                    {showReaction ? (
                        <div className="flex min-h-[56px] items-center gap-3 py-1.5">
                            <Video size={20} strokeWidth={1.75} className="bgc-ink shrink-0" aria-hidden="true" />
                            <div className="min-w-0 flex-1">
                                <p className="m-0 flex items-center gap-2 text-sm font-semibold">
                                    <span className="truncate">{list.length > 1 ? `${list.length} reactions` : `${possessive} reaction`}</span>
                                    {unwatched ? <span className="bgc-btn-accent shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold leading-none">New</span> : null}
                                </p>
                                <p className="bgc-muted m-0 text-xs">{whenLabel(list[0].createdAt)}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setViewerOpen(true)}
                                aria-label={list.length > 1 ? 'Watch the reactions' : `Watch ${possessive} reaction`}
                                className="bgc-btn bgc-btn-accent h-11 shrink-0 px-4 text-sm"
                            >
                                Watch
                            </button>
                        </div>
                    ) : null}

                    {party.show ? (
                        <div className={showReaction ? 'bgc-hairline border-t py-2' : 'py-2'}>
                            <div className="flex min-h-[44px] items-center gap-3">
                                <PartyPopper size={20} strokeWidth={1.75} className="bgc-ink shrink-0" aria-hidden="true" />
                                <div className="min-w-0 flex-1">
                                    <p className="m-0 truncate text-sm font-semibold">{party.title}</p>
                                    <p className="bgc-muted m-0 text-xs" role="status">{party.sub}</p>
                                </div>
                            </div>
                            <div className="mt-1.5 flex gap-2">
                                <button type="button" onClick={copyPartyLink} className="bgc-btn bgc-btn-ghost h-11 min-w-0 flex-1 px-3 text-sm">
                                    Copy party link
                                </button>
                                {party.join !== 'none' ? (
                                    <button
                                        type="button"
                                        onClick={joinAsHost}
                                        disabled={party.join === 'busy'}
                                        className="bgc-btn bgc-btn-accent h-11 min-w-0 flex-1 px-3 text-sm disabled:opacity-60"
                                    >
                                        {party.join === 'retry' ? 'Try again' : 'Join as host'}
                                    </button>
                                ) : null}
                            </div>
                        </div>
                    ) : null}
                </section>
            ) : null}

            {reactionsOn ? (
                <ReactionViewer
                    open={viewerOpen && reactions !== null}
                    onClose={() => setViewerOpen(false)}
                    page={page}
                    reactions={list}
                    onWatched={onWatched}
                    onDeleted={onDeleted}
                />
            ) : null}
        </>
    );
}
