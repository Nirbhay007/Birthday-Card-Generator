import { useEffect, useRef } from 'react';

/**
 * useBackToClose(open, onClose, id = 'overlay')
 *
 * Makes the phone's back gesture (Android back, iOS edge swipe, the browser
 * Back button) close a full-screen overlay instead of leaving the page. While
 * `open`, one history entry is pushed (the same URL, Next's own history state
 * kept, so the App Router and CreateForm's step entries are untouched).
 * Back pops it and calls onClose. When the overlay is closed by code (its X,
 * Escape, a swipe down) the entry is taken off again with history.back(), but
 * only if it is still on top.
 *
 * - Nested overlays are numbered (bgenOverlayDepth): a popstate closes every
 *   overlay deeper than the entry it landed on, topmost first, so a long-press
 *   Back that jumps two entries closes both.
 * - The release is deferred one tick and re-adopted by the same hook, so
 *   StrictMode's simulated unmount/remount in development does not push twice
 *   or leave a pending back() that would close the overlay again.
 * - Landing on an overlay entry that nothing owns any more (Forward, or Back
 *   from a page the overlay linked to) steps over it, so no press is wasted.
 *
 * Opt in per overlay; never call it for the create flow's own sheets unless
 * their callers expect the extra entry. `id` only names the entry.
 */

// Overlay entries carry this document's token, so entries left by an earlier
// page load (a reload while open) are never mistaken for live ones.
const DOC = Math.random().toString(36).slice(2, 8);
let seq = 0;
let listening = false;
// Overlays that currently own a history entry, oldest first.
const live = [];

function currentState() {
    try {
        const s = window.history.state;
        return s && typeof s === 'object' ? s : {};
    } catch {
        return {};
    }
}

function onPopState(event) {
    const s = event.state && typeof event.state === 'object' ? event.state : {};
    const ours = s.bgenOverlayDoc === DOC;
    const depth = ours ? Number(s.bgenOverlayDepth) || 0 : 0;

    live
        .filter((entry) => !entry.pending && entry.depth > depth)
        .sort((a, b) => b.depth - a.depth)
        .forEach((entry) => {
            try { entry.close(); } catch { }
        });

    if (ours && s.bgenOverlayKey && !live.some((entry) => entry.key === s.bgenOverlayKey)) {
        try { window.history.back(); } catch { }
    }
}

function push(id, close) {
    try {
        const cur = currentState();
        const base = cur.bgenOverlayDoc === DOC ? Number(cur.bgenOverlayDepth) || 0 : 0;
        const entry = { id, key: `${DOC}.${++seq}`, depth: base + 1, close, pending: false, timer: 0 };
        window.history.pushState(
            { ...cur, bgenOverlay: id, bgenOverlayKey: entry.key, bgenOverlayDoc: DOC, bgenOverlayDepth: entry.depth },
            '',
        );
        live.push(entry);
        if (!listening) {
            window.addEventListener('popstate', onPopState);
            listening = true;
        }
        return entry;
    } catch {
        return null;
    }
}

function release(entry) {
    const at = live.indexOf(entry);
    if (at !== -1) live.splice(at, 1);
    try {
        if (window.history.state?.bgenOverlayKey === entry.key) window.history.back();
    } catch { }
}

export function useBackToClose(open, onClose, id = 'overlay') {
    const closeRef = useRef(onClose);
    const entryRef = useRef(null);

    useEffect(() => {
        closeRef.current = onClose;
    });

    useEffect(() => {
        if (!open || typeof window === 'undefined') return undefined;
        let entry = entryRef.current;
        if (entry && entry.pending && entry.id === id) {
            window.clearTimeout(entry.timer);
            entry.pending = false;
        } else {
            if (entry) {
                window.clearTimeout(entry.timer);
                release(entry);
            }
            entry = push(id, () => closeRef.current?.());
            entryRef.current = entry;
        }
        if (!entry) return undefined;
        const mine = entry;
        return () => {
            mine.pending = true;
            mine.timer = window.setTimeout(() => {
                release(mine);
                if (entryRef.current === mine) entryRef.current = null;
            }, 0);
        };
    }, [open, id]);
}

export default useBackToClose;
