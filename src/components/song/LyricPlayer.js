'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import SongSheet from './SongSheet';
import { formatClock, groupSections } from './karaoke';
import { getPlayerCopy } from './playerCopy';
import { useLyricClock, useTimeline } from './useLyricClock';
import './song-player.css';

const USER_SCROLL_HOLD_MS = 4000;

// Outside the component: the media element belongs to the page, not to this render.
function seekMedia(el, ms) {
    el.currentTime = ms / 1000;
}

function togglePlayback(el) {
    if (el.paused) el.play().catch(() => { });
    else el.pause();
}

function prefersReducedMotion() {
    try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
        return false;
    }
}

/**
 * LyricPlayer({ song, media, onClose, onToggle })
 *
 * The sing-along: a full-screen dialog whose lyrics follow the song.
 *   song     { url, lyricsUrl, title, timing, language? }  (the card's clientPage.song,
 *            or the studio's take: audioUrl → url, lyricsUrl, the song's title)
 *   media    the HTMLAudioElement that is playing the song (the card's background
 *            player exposes it as window.__bgenAudio.media). The lyrics follow
 *            THAT element, so nothing plays twice. With null, the player makes
 *            its own element from song.url and has its own Play button.
 *   onClose  called by the X, Escape, the scrim and the back gesture
 *   onToggle optional: what the Play button does when `media` is somebody
 *            else's element (the card passes a toggle of its music chip). Default
 *            is media.play() / media.pause().
 *
 * A dialog (focus trap, Escape, back gesture) that never announces the moving
 * line (aria-live is off); a "Plain lyrics" switch shows the words as static
 * text. Reduced motion: no colour sweep or smooth scrolling; the active line is
 * bold and underlined. The lines are `[data-song-line]`, the current one has
 * `data-active="true"` and aria-current.
 */
export default function LyricPlayer({ song, media = null, onClose, onToggle }) {
    const copy = getPlayerCopy(song?.language);
    const titleId = useId();
    const { status, timeline, reload } = useTimeline(song?.lyricsUrl || '');
    const [plain, setPlain] = useState(false);
    const [ownAudio, setOwnAudio] = useState(null);
    const scrollRef = useRef(null);
    const lineRefs = useRef([]);
    const lastUserScroll = useRef(0);
    const rangeRef = useRef(null);
    const clockRef = useRef(null);

    // No shared element: make one, and let it go when the player closes.
    useEffect(() => {
        if (media || !song?.url) return undefined;
        const audio = new Audio();
        audio.preload = 'metadata';
        audio.src = song.url;
        const raf = window.requestAnimationFrame(() => setOwnAudio(audio));
        return () => {
            window.cancelAnimationFrame(raf);
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
        };
    }, [media, song?.url]);

    const source = media || ownAudio;
    const durationMs = timeline?.durationMs || song?.durationMs || 0;

    // The scrubber and the clock move without rendering on every frame.
    const onFrame = useCallback((ms) => {
        const range = rangeRef.current;
        if (range && document.activeElement !== range) range.value = String(Math.round(ms));
        if (clockRef.current) clockRef.current.textContent = formatClock(ms);
    }, []);
    const { line, word, playing: isPlaying } = useLyricClock(timeline, source, { onFrame });

    const sections = useMemo(() => groupSections(timeline?.lines), [timeline]);

    // Keep the active line in the middle, unless the person is scrolling.
    useEffect(() => {
        if (plain || line < 0) return;
        const scroller = scrollRef.current;
        const el = lineRefs.current[line];
        if (!scroller || !el) return;
        if (Date.now() - lastUserScroll.current < USER_SCROLL_HOLD_MS) return;
        const top = el.offsetTop - scroller.clientHeight / 2 + el.clientHeight / 2;
        scroller.scrollTo({ top: Math.max(0, top), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }, [line, plain]);

    const markUserScroll = () => {
        lastUserScroll.current = Date.now();
    };

    const toggle = () => {
        if (media && onToggle) {
            onToggle();
            return;
        }
        if (source) togglePlayback(source);
    };

    const seek = (event) => {
        if (source) seekMedia(source, Number(event.target.value));
    };

    return (
        <SongSheet open onClose={onClose} labelledBy={titleId} variant="full" closeLabel={copy.close} backToClose className="sg-lp">
            <div className="sg-lp-head">
                <h2 id={titleId} className="sg-lp-title">{song?.title || copy.lyricsTitle}</h2>
                <p className="sg-lp-credit">{copy.ai}</p>
            </div>

            <div className="sg-lp-tools">
                <button
                    type="button"
                    role="switch"
                    aria-checked={plain}
                    onClick={() => setPlain((v) => !v)}
                    className="sg-lp-switch"
                    title={copy.plainHint}
                >
                    <span className="sg-lp-switch-track" aria-hidden="true"><span className="sg-lp-switch-dot" /></span>
                    {copy.plain}
                </button>
            </div>

            <div
                ref={scrollRef}
                className="sg-lp-scroll"
                aria-live="off"
                data-song-lyrics=""
                onWheel={markUserScroll}
                onTouchMove={markUserScroll}
            >
                {status === 'loading' || status === 'idle' ? (
                    <p className="sg-lp-note" role="status">{copy.loading}</p>
                ) : null}
                {status === 'error' ? (
                    <div className="sg-lp-note" role="alert">
                        <p>{copy.loadError}</p>
                        <button type="button" onClick={reload} className="sg-btn sg-btn-quiet">{copy.retry}</button>
                    </div>
                ) : null}
                {status === 'ok' && timeline ? (
                    <div className={plain ? 'sg-lp-lines sg-lp-plain' : 'sg-lp-lines'}>
                        {sections.map((section) => (
                            <div key={section.from} className="sg-lp-section">
                                {plain ? (
                                    section.lines.map((l, i) => <p key={i} className="sg-lp-line" data-song-line="">{l.t}</p>)
                                ) : (
                                    section.lines.map((l, i) => {
                                        const index = section.from + i;
                                        const active = index === line;
                                        return (
                                            <p
                                                key={index}
                                                ref={(el) => { lineRefs.current[index] = el; }}
                                                className="sg-lp-line"
                                                data-song-line=""
                                                data-active={active ? 'true' : 'false'}
                                                data-past={line > index ? 'true' : 'false'}
                                                aria-current={active ? 'true' : undefined}
                                            >
                                                {timeline.timing === 'word' ? l.words.map((w, wi) => (
                                                    <span
                                                        key={wi}
                                                        className="sg-lp-word"
                                                        data-state={!active ? undefined : wi < word ? 'sung' : wi === word ? 'now' : 'next'}
                                                    >
                                                        {w.text}
                                                    </span>
                                                )) : l.t}
                                            </p>
                                        );
                                    })
                                )}
                            </div>
                        ))}
                    </div>
                ) : null}
            </div>

            <div className="sg-lp-controls">
                <button
                    type="button"
                    onClick={toggle}
                    className="sg-play"
                    aria-label={isPlaying ? copy.pauseBtn : copy.playBtn}
                    data-song-play=""
                >
                    {isPlaying ? <Pause size={22} strokeWidth={2} aria-hidden="true" /> : <Play size={22} strokeWidth={2} aria-hidden="true" className="sg-play-icon" />}
                </button>
                <div className="sg-lp-scrub">
                    <input
                        ref={rangeRef}
                        type="range"
                        min={0}
                        max={Math.max(1000, durationMs)}
                        step={100}
                        defaultValue={0}
                        onChange={seek}
                        aria-label={copy.position}
                        className="sg-range"
                    />
                    <div className="sg-lp-times" aria-hidden="true">
                        <span ref={clockRef}>0:00</span>
                        <span>{durationMs ? formatClock(durationMs) : ''}</span>
                    </div>
                </div>
            </div>
            {!isPlaying && status === 'ok' ? <p className="sg-lp-hint">{copy.startFirst}</p> : null}
        </SongSheet>
    );
}

export { LyricPlayer };
