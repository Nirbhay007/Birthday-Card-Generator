/**
 * Moments: the one event bus the card's sound, haptics and openings share.
 *
 *   window 'bgen:moment'  CustomEvent  detail: { kind }
 *
 * Kinds the celebration sounds (lib/sfx.js, CelebrationSounds) play:
 *   open candles gift love whoosh paper land heartbeat
 * Kinds that are only cues:
 *   message   the open stage has mounted (an opening's Effects/Hero react to it)
 *   signoff   "With all my love" is appearing (the heartbeat, the foil pulse)
 *
 * emitMoment(kind) is safe anywhere (no-op on the server); useMoment(kind, fn)
 * subscribes for the life of a component. revealTimings(page) is the one place
 * the reveal's timing lives, so BirthdayExperience's RevealHeader and the
 * sign-off cue cannot drift apart.
 */

import { useEffect, useRef } from 'react';

export const MOMENT_EVENT = 'bgen:moment';
export const MOMENT_KINDS = ['open', 'candles', 'gift', 'love', 'message', 'signoff', 'whoosh', 'paper', 'land', 'heartbeat'];

export function emitMoment(kind, extra) {
    if (typeof window === 'undefined') return;
    try { window.dispatchEvent(new CustomEvent(MOMENT_EVENT, { detail: { ...extra, kind } })); } catch { }
}

/** Call fn(detail) every time `kind` fires while the component is mounted. */
export function useMoment(kind, fn) {
    const fnRef = useRef(fn);
    useEffect(() => {
        fnRef.current = fn;
    });
    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const onMoment = (e) => {
            if (e?.detail?.kind === kind) fnRef.current?.(e.detail);
        };
        window.addEventListener(MOMENT_EVENT, onMoment);
        return () => window.removeEventListener(MOMENT_EVENT, onMoment);
    }, [kind]);
}

/**
 * Split a message into sentences, keeping every character (e2e reads the
 * whole text). Line breaks the sender typed are kept (rendered pre-line),
 * with runs of blank lines capped at one.
 */
export function sentences(text) {
    const clean = String(text || '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const parts = clean.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*)?\s*/g);
    return parts && parts.length ? parts : [clean];
}

/**
 * The name, letter by letter, grouped into words: each word is one
 * inline-block, so a line only breaks between words (a word wraps inside
 * itself only when it alone is wider than the screen). A hyphen ends a word
 * too (it stays on the first half), so 'Anne-Marie' may break after it.
 */
export function nameWords(name) {
    const words = [];
    let current = null;
    let spaced = false;
    Array.from(name).slice(0, 40).forEach((ch, i) => {
        if (/\s/.test(ch)) {
            current = null;
            spaced = true;
            return;
        }
        if (!current) {
            current = { letters: [], spaceBefore: spaced && words.length > 0 };
            words.push(current);
            spaced = false;
        }
        current.letters.push({ ch, i });
        if (ch === '-' || ch === '‐') current = null;
    });
    return words;
}

/**
 * revealTimings(page) → { parts, longest, lettersEnd, sentenceStart, step, senderDelay }
 * All times in ms from the moment the open stage mounts. `senderDelay` is
 * when the sign-off line starts to appear (the 'signoff' moment).
 * `parts` is the message's sentences, `longest` the longest name word.
 */
export function revealTimings(page) {
    const words = nameWords(page?.recipientName || 'Friend');
    const letterCount = words.reduce((n, w) => n + w.letters.length, 0);
    const longest = Math.max(1, ...words.map((w) => w.letters.length));
    const parts = page?.message ? sentences(page.message) : [];
    const lettersEnd = 160 + Math.min(letterCount, 24) * 40;
    const sentenceStart = 360;
    const step = parts.length > 1 ? Math.min(120, 1200 / parts.length) : 0;
    const senderDelay = sentenceStart + Math.min(1200, parts.length * step) + 160;
    return { parts, longest, lettersEnd, sentenceStart, step, senderDelay };
}
