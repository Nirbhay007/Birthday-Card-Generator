'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { activeLine, activeWord, buildTimeline } from './karaoke';

/**
 * useTimeline(lyricsUrl) → { status: 'idle'|'loading'|'ok'|'error', timeline, reload }
 *
 * Fetches a take's timing document (same-origin, immutable, a few KB) and
 * shapes it with karaoke.buildTimeline. `reload()` tries again after an error.
 */
export function useTimeline(lyricsUrl) {
    const [state, setState] = useState({ url: '', status: 'idle', timeline: null });
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!lyricsUrl) return undefined;
        const abort = new AbortController();
        let alive = true;
        fetch(lyricsUrl, { signal: abort.signal })
            .then((res) => (res.ok ? res.json() : Promise.reject(new Error('lyrics'))))
            .then((doc) => {
                if (!alive) return;
                const timeline = buildTimeline(doc);
                setState({ url: lyricsUrl, status: timeline ? 'ok' : 'error', timeline });
            })
            .catch(() => {
                if (alive) setState({ url: lyricsUrl, status: 'error', timeline: null });
            });
        return () => {
            alive = false;
            abort.abort();
        };
    }, [lyricsUrl, attempt]);

    const reload = useCallback(() => {
        setState({ url: '', status: 'loading', timeline: null });
        setAttempt((n) => n + 1);
    }, []);

    if (!lyricsUrl) return { status: 'idle', timeline: null, reload };
    // A different url than the one loaded is "loading" until its own answer lands.
    if (state.url !== lyricsUrl && state.status !== 'loading') return { status: 'loading', timeline: null, reload };
    return { status: state.status, timeline: state.timeline, reload };
}

/**
 * useLyricClock(timeline, media, { enabled, onFrame }) → { line, word, playing }
 *
 * Follows `media` (an HTMLAudioElement) and says which line and word are being
 * sung (-1 when there is no timeline yet; `playing` works without one). A requestAnimationFrame loop reads media.currentTime only while the
 * media plays and only touches React state when the line or word CHANGES, so a
 * 60 fps clock costs a handful of renders a minute. `onFrame(ms)` runs every
 * frame for callers that move a DOM node directly (the scrubber) without
 * rendering. Seeking while paused updates the line too. Hidden tabs pause
 * requestAnimationFrame by themselves.
 */
export function useLyricClock(timeline, media, { enabled = true, onFrame } = {}) {
    const [pos, setPos] = useState({ line: -1, word: -1 });
    const [playing, setPlaying] = useState(false);
    const frameRef = useRef(onFrame);

    useEffect(() => {
        frameRef.current = onFrame;
    });

    useEffect(() => {
        if (!enabled || !media) return undefined;
        let raf = 0;
        let alive = true;

        const read = () => {
            const ms = (Number(media.currentTime) || 0) * 1000;
            if (timeline) {
                const li = activeLine(timeline.lines, ms);
                const wi = li >= 0 && timeline.timing === 'word' ? activeWord(timeline.lines[li], ms) : -1;
                setPos((p) => (p.line === li && p.word === wi ? p : { line: li, word: wi }));
            }
            frameRef.current?.(ms);
        };
        const loop = () => {
            if (!alive) return;
            read();
            if (!media.paused && !media.ended) raf = window.requestAnimationFrame(loop);
        };
        const onPlay = () => {
            setPlaying(true);
            window.cancelAnimationFrame(raf);
            loop();
        };
        const onPause = () => {
            setPlaying(false);
            window.cancelAnimationFrame(raf);
            read();
        };
        const events = [
            ['play', onPlay], ['playing', onPlay], ['pause', onPause], ['ended', onPause],
            ['seeked', read], ['seeking', read], ['timeupdate', read], ['loadedmetadata', read],
        ];
        events.forEach(([name, fn]) => media.addEventListener(name, fn));
        // The first reading waits one frame, so no state is set inside the effect itself.
        raf = window.requestAnimationFrame(() => {
            setPlaying(!media.paused && !media.ended);
            loop();
        });
        return () => {
            alive = false;
            window.cancelAnimationFrame(raf);
            events.forEach(([name, fn]) => media.removeEventListener(name, fn));
        };
    }, [timeline, media, enabled]);

    if (!enabled || !media) return { line: -1, word: -1, playing: false };
    return { line: timeline ? pos.line : -1, word: timeline ? pos.word : -1, playing };
}
