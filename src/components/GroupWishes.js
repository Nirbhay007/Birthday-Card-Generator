'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, Eye, EyeOff, PenLine, Users } from 'lucide-react';
import { track } from '@/lib/track';
import { toast } from '@/components/ui/toast';
import { useInView } from '@/hooks/useInView';
import { DUR, EASE, MAX_STAGGER, STAGGER, prefersReducedMotion } from '@/lib/motion';

/**
 * GroupWishes({ pageId, isOwner = false, hideCta = false })
 *   (also accepts the legacy `recipientName`, `isGroup` and an optional `headingLevel`)
 *
 * The wishes wall of a group card: a masonry of tilted sticky notes themed by
 * the card's [data-theme] variables (--card-bg, --card-border, --text-primary…),
 * so it belongs to whichever look the card wears.
 *
 * Owners (isOwner + bgen_edit_token_<id> in localStorage) get a 44px
 * 'Hide wish' on every note: optimistic removal, an Undo toast, and
 * PATCH /api/group-wishes { pageId, wishId, hidden } with x-edit-token.
 * They load the newest wishes first and fetch older ones on demand, and when
 * one name has signed several times (a spam wave) a 'Hide all from <name>'
 * button hides them in one request. Owners also get 'Copy contributor link'
 * and a WhatsApp invite.
 * Wishes are plain text rendered by React (escaped). Listens for
 * 'bgen:group-wish-added' (detail.wish, when present, is shown at once).
 */

const EASE_OUT = `cubic-bezier(${EASE.out.join(',')})`;

function readToken(pageId) {
    try {
        return window.localStorage.getItem(`bgen_edit_token_${pageId}`) || '';
    } catch {
        return '';
    }
}

/** A stable tilt in [-2deg, 2deg] from the wish id, so notes never jiggle between renders. */
function tiltFor(id) {
    let h = 0;
    const s = String(id || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return (((Math.abs(h) % 41) - 20) / 10).toFixed(1);
}

// Owners page through wishes newest first; this is one page.
const OWNER_PAGE = 60;
// A name with at least this many visible wishes gets a 'Hide all' button.
const BULK_NAME_MIN = 3;

function byCreated(a, b) {
    return new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime();
}

function initialOf(name) {
    const ch = Array.from(String(name || '').trim())[0];
    return ch ? ch.toUpperCase() : '?';
}

// Theme-variable surfaces (DESIGN.md §3: card chrome reads the theme).
const NOTE_STYLE = {
    background: 'var(--card-bg, rgba(255,255,255,0.9))',
    border: 'var(--card-border, 1px solid rgba(0,0,0,0.08))',
    color: 'var(--text-primary, #1c1917)',
};
const MUTED = { color: 'var(--text-secondary, #57534e)' };
const INVERSE = { background: 'var(--text-primary, #1c1917)', color: 'var(--bg-primary, #fff)' };

export default function GroupWishes({
    pageId,
    isOwner = false,
    hideCta = false,
    recipientName: recipientNameProp = '',
    isGroup = true,
    headingLevel = 2,
}) {
    const [wishes, setWishes] = useState([]);
    const [hiddenWishes, setHiddenWishes] = useState([]);
    const [recipientName, setRecipientName] = useState(recipientNameProp);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [reload, setReload] = useState(0);
    const [copied, setCopied] = useState(false);
    const [origin, setOrigin] = useState('');
    const [token, setToken] = useState('');
    // Owner view: server totals (the loaded list may be only the newest page)
    // and the cursor for the next, older page.
    const [total, setTotal] = useState(null);
    const [cursor, setCursor] = useState(null);
    const [loadingMore, setLoadingMore] = useState(false);

    const wallRef = useRef(null);
    const nodes = useRef(new Map());
    const seen = useRef(new Set());
    const copyTimer = useRef(null);
    // threshold 0 (any pixel, once the wall's top clears the bottom 10% of the
    // viewport): a ratio threshold can never be reached by a wall taller than
    // viewport ÷ ratio (≈40 notes on a phone), which would leave every note
    // at opacity 0 forever.
    const inView = useInView(wallRef, { threshold: 0, rootMargin: '0px 0px -10% 0px' });
    const canMove = typeof window !== 'undefined' && !prefersReducedMotion();
    const owner = !!(isOwner && token);
    const name = recipientName || recipientNameProp || '';
    const Heading = `h${Math.min(6, Math.max(2, Number(headingLevel) || 3))}`;

    useEffect(() => {
        try {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setOrigin(window.location.origin);
        } catch { }
        if (isOwner && pageId) setToken(readToken(pageId));
        return () => clearTimeout(copyTimer.current);
    }, [isOwner, pageId]);

    useEffect(() => {
        const onAdded = (event) => {
            const wish = event?.detail?.wish;
            if (wish && wish.id) {
                setWishes((list) => (list.some((w) => w.id === wish.id) ? list : [...list, wish]));
            }
            setReload((n) => n + 1);
        };
        window.addEventListener('bgen:group-wish-added', onAdded);
        return () => window.removeEventListener('bgen:group-wish-added', onAdded);
    }, []);

    useEffect(() => {
        if (!isGroup || !pageId) return undefined;
        let alive = true;
        const headers = {};
        if (isOwner && token) headers['x-edit-token'] = token;
        const limit = isOwner && token ? `&limit=${OWNER_PAGE}` : '';
        fetch(`/api/group-wishes?pageId=${encodeURIComponent(pageId)}${limit}`, { headers, cache: 'no-store' })
            .then((r) => r.json())
            .then((data) => {
                if (!alive) return;
                if (!data?.success) {
                    setFailed(true);
                    return;
                }
                const all = Array.isArray(data.wishes) ? data.wishes : [];
                setWishes(all.filter((w) => !w.hidden).sort(byCreated));
                setHiddenWishes(all.filter((w) => w.hidden).sort(byCreated));
                setTotal(typeof data.count === 'number' ? data.count : null);
                setCursor(data.nextCursor || null);
                if (data.recipientName) setRecipientName((current) => current || data.recipientName);
                setFailed(false);
            })
            .catch(() => { if (alive) setFailed(true); })
            .finally(() => { if (alive) setLoading(false); });
        return () => { alive = false; };
    }, [isGroup, isOwner, pageId, token, reload]);

    // Staggered entrance: 60ms per note, at most 6 staggered, transform +
    // opacity only (WAAPI). Runs before paint so a note never flashes.
    // Reduced motion: notes are simply there.
    useLayoutEffect(() => {
        if (!inView || loading) return;
        let k = 0;
        for (const w of wishes) {
            if (seen.current.has(w.id)) continue;
            seen.current.add(w.id);
            const el = nodes.current.get(w.id);
            if (!canMove || !el || typeof el.animate !== 'function') continue;
            el.animate(
                [
                    { opacity: 0, transform: 'translateY(18px) scale(0.97)' },
                    { opacity: 1, transform: 'translateY(0) scale(1)' },
                ],
                { duration: DUR.reveal * 1000, delay: Math.min(k, MAX_STAGGER) * STAGGER * 1000, easing: EASE_OUT, fill: 'backwards' },
            );
            k += 1;
        }
    }, [inView, loading, wishes, canMove]);

    // → the parsed response on success, null on failure. `target` is
    // { wishId } | { wishIds } | { name }.
    const patchHidden = useCallback(async (target, hidden) => {
        try {
            const res = await fetch('/api/group-wishes', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'x-edit-token': token },
                body: JSON.stringify({ pageId, ...target, hidden }),
            });
            const data = await res.json().catch(() => ({}));
            return res.ok && data?.success !== false ? data : null;
        } catch {
            return null;
        }
    }, [pageId, token]);

    const showWish = useCallback(async (wish) => {
        setHiddenWishes((list) => list.filter((w) => w.id !== wish.id));
        setWishes((list) => [...list.filter((w) => w.id !== wish.id), { ...wish, hidden: false }].sort(byCreated));
        setTotal((n) => (n === null ? n : n + 1));
        const ok = await patchHidden({ wishId: wish.id }, false);
        if (!ok) {
            setWishes((list) => list.filter((w) => w.id !== wish.id));
            setHiddenWishes((list) => [...list, wish].sort(byCreated));
            setTotal((n) => (n === null ? n : Math.max(0, n - 1)));
            toast({ title: 'Could not show that wish', description: 'Check your connection and try again.', tone: 'error' });
        }
    }, [patchHidden]);

    const hideWish = useCallback(async (wish) => {
        setWishes((list) => list.filter((w) => w.id !== wish.id));
        setHiddenWishes((list) => [...list.filter((w) => w.id !== wish.id), { ...wish, hidden: true }].sort(byCreated));
        setTotal((n) => (n === null ? n : Math.max(0, n - 1)));
        toast({
            title: 'Wish hidden',
            description: `${wish.name || 'This'}’s wish is off the card. Only you can see it.`,
            action: { label: 'Undo', onClick: () => showWish({ ...wish, hidden: true }) },
        });
        const ok = await patchHidden({ wishId: wish.id }, true);
        if (!ok) {
            setHiddenWishes((list) => list.filter((w) => w.id !== wish.id));
            setWishes((list) => [...list.filter((w) => w.id !== wish.id), wish].sort(byCreated));
            setTotal((n) => (n === null ? n : n + 1));
            toast({ title: 'Could not hide that wish', description: 'It is still on the card. Try again in a moment.', tone: 'error' });
        }
    }, [patchHidden, showWish]);

    // Every wish from one name in one request (a spam wave). The server also
    // hides the ones not loaded yet, so refetch afterwards to resync counts.
    const hideAllFrom = useCallback(async (wishName) => {
        const data = await patchHidden({ name: wishName }, true);
        if (!data) {
            toast({ title: 'Could not hide those wishes', description: 'They are still on the card. Try again in a moment.', tone: 'error' });
            return;
        }
        setReload((n) => n + 1);
        const ids = Array.isArray(data.wishIds) ? data.wishIds : [];
        toast({
            title: `${data.updated || 0} wishes hidden`,
            description: `Everything from ${wishName} is off the card. Only you can see it.`,
            action: ids.length
                ? {
                    label: 'Undo',
                    onClick: async () => {
                        const undone = await patchHidden({ wishIds: ids }, false);
                        if (undone) setReload((n) => n + 1);
                        else toast({ title: 'Could not undo', description: 'Open Hidden wishes and show them one by one.', tone: 'error' });
                    },
                }
                : undefined,
        });
    }, [patchHidden]);

    const loadOlder = useCallback(async () => {
        if (!cursor || loadingMore) return;
        setLoadingMore(true);
        try {
            const res = await fetch(
                `/api/group-wishes?pageId=${encodeURIComponent(pageId)}&limit=${OWNER_PAGE}&cursor=${encodeURIComponent(cursor)}`,
                { headers: { 'x-edit-token': token }, cache: 'no-store' },
            );
            const data = await res.json();
            if (!data?.success) throw new Error('load failed');
            const older = Array.isArray(data.wishes) ? data.wishes : [];
            const merge = (list, add) => [...list, ...add.filter((w) => !list.some((x) => x.id === w.id))].sort(byCreated);
            setWishes((list) => merge(list, older.filter((w) => !w.hidden)));
            setHiddenWishes((list) => merge(list, older.filter((w) => w.hidden)));
            setCursor(data.nextCursor || null);
        } catch {
            toast({ title: 'Could not load older wishes', description: 'Check your connection and try again.', tone: 'error' });
        } finally {
            setLoadingMore(false);
        }
    }, [cursor, loadingMore, pageId, token]);

    if (!isGroup) return null;

    const addPath = `/b/${pageId}/add`;
    const addUrl = origin ? `${origin}${addPath}` : addPath;
    const inviteText = name ? `Sign ${name}’s birthday card: ${addUrl}` : `Sign the birthday card: ${addUrl}`;

    const copyLink = async () => {
        let ok = false;
        try {
            await navigator.clipboard.writeText(addUrl);
            ok = true;
        } catch { }
        if (!ok) {
            // In-app browsers (older WhatsApp / Instagram WebViews) lack the async clipboard.
            try {
                const ta = document.createElement('textarea');
                ta.value = addUrl;
                ta.setAttribute('readonly', '');
                ta.style.position = 'fixed';
                ta.style.top = '0';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                ok = document.execCommand('copy');
                document.body.removeChild(ta);
            } catch { }
        }
        if (!ok) {
            toast({ title: 'Could not copy', description: addUrl, tone: 'error', durationMs: 8000 });
            return;
        }
        setCopied(true);
        clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setCopied(false), 2200);
        toast({ title: 'Contributor link copied', description: 'Paste it in the group chat. Anyone with it can sign.' });
    };

    // The owner's list can be a partial page, so count from the server total.
    const count = owner && total !== null ? Math.max(total, wishes.length) : wishes.length;
    const repeatNames = owner
        ? Object.entries(
            wishes.reduce((acc, w) => {
                const n = String(w.name || '').trim();
                if (n) acc[n] = (acc[n] || 0) + 1;
                return acc;
            }, {}),
        )
            .filter(([, n]) => n >= BULK_NAME_MIN)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
        : [];
    const subline = loading
        ? 'Loading wishes…'
        : count > 0
            ? `${count} ${count === 1 ? 'person has' : 'people have'} signed ${name ? `${name}’s` : 'this'} card.`
            : `No one has signed ${name ? `${name}’s` : 'this'} card yet.`;

    return (
        <section
            ref={wallRef}
            className="mx-auto mb-14 w-full max-w-3xl"
            aria-label={`Wishes for ${name || 'the birthday person'}`}
            style={{ color: 'var(--text-primary, #1c1917)' }}
        >
            <div className="text-center">
                <p
                    className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em]"
                    style={{ border: 'var(--card-border, 1px solid rgba(0,0,0,0.1))', ...MUTED }}
                >
                    <Users size={14} strokeWidth={1.75} aria-hidden="true" /> Group card
                </p>
                <Heading
                    className="mt-3 text-[1.75rem] font-bold leading-tight tracking-[-0.01em] sm:text-[2rem]"
                    style={{ fontFamily: 'var(--font-heading, inherit)' }}
                >
                    Wishes from everyone
                </Heading>
                <p className="mt-1.5 text-[15px]" style={MUTED} aria-live="polite">{subline}</p>
            </div>

            {owner && !loading && (cursor || repeatNames.length > 0) ? (
                <div className="mx-auto mt-6 flex max-w-xl flex-col items-center gap-2 text-center">
                    {repeatNames.length > 0 ? (
                        <div className="flex flex-wrap items-center justify-center gap-2">
                            <span className="text-sm" style={MUTED}>Same name, many wishes?</span>
                            {repeatNames.map(([repeat, n]) => (
                                <button
                                    key={repeat}
                                    type="button"
                                    onClick={() => hideAllFrom(repeat)}
                                    className="press inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-sm font-semibold"
                                    style={{ border: 'var(--card-border, 1px solid rgba(0,0,0,0.14))' }}
                                >
                                    <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
                                    Hide all from {repeat}{cursor ? '' : ` (${n})`}
                                </button>
                            ))}
                        </div>
                    ) : null}
                    {cursor ? (
                        <button
                            type="button"
                            onClick={loadOlder}
                            disabled={loadingMore}
                            className="press inline-flex min-h-[44px] items-center rounded-full px-5 text-sm font-semibold disabled:opacity-60"
                            style={{ border: 'var(--card-border, 1px solid rgba(0,0,0,0.14))' }}
                        >
                            {loadingMore ? 'Loading…' : 'Load older wishes'}
                        </button>
                    ) : null}
                </div>
            ) : null}

            {loading ? (
                <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2" aria-hidden="true">
                    {[0, 1, 2].map((i) => (
                        <div key={i} className="h-36 rounded-[18px] opacity-60" style={{ ...NOTE_STYLE, rotate: `${[-1.5, 1.2, -0.6][i]}deg` }} />
                    ))}
                </div>
            ) : failed && wishes.length === 0 ? (
                <div className="mt-8 rounded-[18px] px-5 py-8 text-center" style={NOTE_STYLE}>
                    <p className="text-[15px] font-semibold">We could not load the wishes just now.</p>
                    <button
                        type="button"
                        onClick={() => { setLoading(true); setReload((n) => n + 1); }}
                        className="press mt-4 inline-flex min-h-[44px] items-center rounded-full px-5 text-sm font-semibold"
                        style={INVERSE}
                    >
                        Try again
                    </button>
                </div>
            ) : wishes.length > 0 ? (
                <ul className="mt-8 columns-1 gap-4 sm:columns-2 [&>li]:mb-5">
                    {wishes.map((wish) => (
                        <li
                            key={wish.id}
                            ref={(el) => {
                                if (el) nodes.current.set(wish.id, el);
                                else nodes.current.delete(wish.id);
                            }}
                            className="break-inside-avoid px-1 pt-3"
                            style={canMove && !inView ? { opacity: 0 } : undefined}
                        >
                            <article
                                className="relative rounded-[18px] px-4 pb-4 pt-6 shadow-[0_14px_28px_-18px_rgba(0,0,0,0.45)] sm:px-5"
                                style={{ ...NOTE_STYLE, rotate: `${tiltFor(wish.id)}deg` }}
                            >
                                <span
                                    aria-hidden="true"
                                    className="absolute -top-2.5 left-1/2 h-5 w-16 -translate-x-1/2 -rotate-3 rounded-[3px] opacity-40"
                                    style={{ background: 'var(--accent-color, #c5401a)' }}
                                />
                                <div className="flex items-center gap-2.5">
                                    <span
                                        aria-hidden="true"
                                        className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold"
                                        style={{
                                            background: 'var(--bg-secondary, #f3efe9)',
                                            color: 'var(--text-primary, #1c1917)',
                                            boxShadow: '0 0 0 2px var(--accent-color, #c5401a)',
                                        }}
                                    >
                                        {initialOf(wish.name)}
                                    </span>
                                    <p className="min-w-0 flex-1 truncate text-[15px] font-semibold" style={{ fontFamily: 'var(--font-heading, inherit)' }}>
                                        {wish.name}
                                    </p>
                                    {wish.emoji ? <span className="text-xl leading-none">{wish.emoji}</span> : null}
                                </div>
                                <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed" style={{ fontFamily: 'var(--font-body, inherit)' }}>
                                    {wish.message}
                                </p>
                                {owner ? (
                                    <div className="mt-2 flex justify-end">
                                        <button
                                            type="button"
                                            onClick={() => hideWish(wish)}
                                            aria-label={`Hide wish from ${wish.name || 'this person'}`}
                                            className="press -mb-2 -mr-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-sm font-medium opacity-80 hover:opacity-100"
                                            style={MUTED}
                                        >
                                            <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
                                            Hide
                                        </button>
                                    </div>
                                ) : null}
                            </article>
                        </li>
                    ))}
                </ul>
            ) : (
                <div
                    className="mx-auto mt-8 max-w-sm rounded-[18px] px-6 py-8 text-center"
                    style={{ ...NOTE_STYLE, borderStyle: 'dashed', rotate: '-1deg' }}
                >
                    <PenLine size={24} strokeWidth={1.75} aria-hidden="true" className="mx-auto" style={{ color: 'var(--accent-color, #c5401a)' }} />
                    <p className="mt-3 text-lg font-semibold" style={{ fontFamily: 'var(--font-heading, inherit)' }}>Be the first to sign</p>
                    <p className="mt-1 text-sm" style={MUTED}>Share the link and the wall fills up.</p>
                </div>
            )}

            {!hideCta || owner ? (
                <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
                    {!hideCta ? (
                        <Link
                            href={addPath}
                            onClick={() => track('group_wish_cta_click', { path: '/b/[id]' })}
                            className="press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold"
                            style={INVERSE}
                        >
                            <PenLine size={18} strokeWidth={1.75} aria-hidden="true" /> Add your wish
                        </Link>
                    ) : null}
                    {owner ? (
                        <>
                            <button
                                type="button"
                                onClick={copyLink}
                                className="press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold"
                                style={{ border: 'var(--card-border, 1px solid rgba(0,0,0,0.14))', background: 'var(--card-bg, transparent)' }}
                            >
                                {copied ? <Check size={18} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={18} strokeWidth={1.75} aria-hidden="true" />}
                                {copied ? 'Contributor link copied' : 'Copy contributor link'}
                            </button>
                            <a
                                href={`https://wa.me/?text=${encodeURIComponent(inviteText)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-whatsapp px-5 text-[15px] font-semibold text-ink hover:bg-[#1FBF5B]"
                            >
                                Invite the group on WhatsApp
                            </a>
                        </>
                    ) : null}
                </div>
            ) : null}
            {owner ? (
                <p className="mt-3 text-center text-sm" style={MUTED}>
                    Only you see these buttons and the Hide option.
                </p>
            ) : null}

            {owner && hiddenWishes.length > 0 ? (
                <details className="group/hidden mx-auto mt-6 max-w-xl rounded-[18px] px-4 py-1" style={{ border: 'var(--card-border, 1px solid rgba(0,0,0,0.1))' }}>
                    <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                        <span>Hidden wishes ({hiddenWishes.length}) · only you can see these</span>
                        <EyeOff size={16} strokeWidth={1.75} aria-hidden="true" />
                    </summary>
                    <ul className="pb-3">
                        {hiddenWishes.map((wish) => (
                            <li key={wish.id} className="flex items-center gap-3 border-t py-2" style={{ borderColor: 'rgba(127,127,127,0.2)' }}>
                                <p className="min-w-0 flex-1 truncate text-sm" style={MUTED}>
                                    <span className="font-semibold" style={{ color: 'var(--text-primary, #1c1917)' }}>{wish.name}</span>: {wish.message}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => showWish(wish)}
                                    aria-label={`Show wish from ${wish.name || 'this person'} again`}
                                    className="press inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium"
                                >
                                    <Eye size={16} strokeWidth={1.75} aria-hidden="true" /> Show again
                                </button>
                            </li>
                        ))}
                    </ul>
                </details>
            ) : null}
        </section>
    );
}
