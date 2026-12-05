'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { getDeviceTier, prefersReducedMotion } from '@/lib/motion';
import { birthInstant } from '@/lib/birthData';
import { computeSky } from '@/lib/astronomy/sky';
import { describeSky } from '@/lib/astronomy/describe';
import { loadStars } from '@/lib/astronomy/stars';
import { layoutName, firstWord, nameScript } from './sky/nameStars';
import { createSkyPlayer } from './sky/player';
import { posterBlob, posterFileName, saveImage } from './sky/exportPng';

// The card's ambient canvas listens for this (see components/ambience).
const AMBIENCE_PAUSE_EVENT = 'bgen:ambience_pause';

function signalAmbience(on) {
    try {
        window.dispatchEvent(new CustomEvent(AMBIENCE_PAUSE_EVENT, { detail: { on } }));
    } catch { }
}

function buildSky(born, displayName) {
    try {
        const instant = birthInstant(born);
        if (!instant) return null;
        const sky = computeSky({ instant, lat: born.place?.lat, lon: born.place?.lon });
        return sky ? { sky, text: describeSky(sky, born, displayName) } : null;
    } catch {
        return null;
    }
}

const SAVE_NOTES = {
    downloaded: 'Image saved to your device.',
    shared: 'Image shared.',
    failed: 'Could not make the image. Please try again.',
};

/**
 * NightSkyScene({ born, name, reducedMotion?, lowTier?, onReady?, onDone? })
 *
 * "The sky the night {name} was born": the real moon phase, planets and stars
 * for the birth moment (Canvas 2D, astronomy-engine), then the first word of
 * the name lights up star by star in gold. Props only: no fetch, no tracking,
 * no writes. Lazy: mount it with dynamic(() => import(...), { ssr: false }).
 *
 *   born          { on: 'YYYY-MM-DD', time: 'HH:MM' | null, tz, place: { name, lat, lon } | null }
 *   reducedMotion force the calm version (default: the user's setting): the
 *                 finished sky at once, no replay
 *   lowTier       force the low tier (default: html[data-tier]): 1x canvas, no shimmer
 *   onReady()     the first frame is drawn
 *   onDone()      the name is complete (under reduced motion: right after the first frame)
 *
 * data-state on the root: 'ready' (drawn, waiting to scroll into view),
 * 'playing', 'done'. Plays when 40% of the canvas is on screen, and pauses the
 * card's ambience canvas (paired bgen:ambience_pause events) while it is.
 */
export default function NightSkyScene({ born, name = '', reducedMotion, lowTier, onReady, onDone }) {
    const reduced = reducedMotion ?? prefersReducedMotion();
    const low = lowTier ?? getDeviceTier() === 'low';
    const displayName = String(name || '').trim() || 'Friend';
    // Keyed by value: a parent that passes a fresh object each render must not restart the animation.
    const bornKey = JSON.stringify(born ?? null);
    const data = useMemo(() => buildSky(JSON.parse(bornKey), displayName), [bornKey, displayName]);

    const headingId = useId();
    const wrapRef = useRef(null);
    const canvasRef = useRef(null);
    const playerRef = useRef(null);
    const sceneRef = useRef(null);
    const callbacks = useRef({});
    useEffect(() => {
        callbacks.current = { onReady, onDone };
    });
    const [state, setState] = useState('ready');
    const [saving, setSaving] = useState(false);
    const [note, setNote] = useState('');

    useEffect(() => {
        if (!data) return undefined;
        const canvas = canvasRef.current;
        const wrap = wrapRef.current;
        if (!canvas || !wrap) return undefined;

        const catalogue = loadStars();
        let layout = null;
        try {
            layout = layoutName(displayName);
        } catch {
            layout = null;
        }
        sceneRef.current = { sky: data.sky, catalogue, layout, text: data.text };
        const player = createSkyPlayer({
            canvas,
            sky: data.sky,
            catalogue,
            layout,
            twinkle: !reduced && !low,
            dprCap: low ? 1 : 1.5,
            onDone: () => {
                setState('done');
                if (callbacks.current.onDone) callbacks.current.onDone();
            },
        });
        playerRef.current = player;
        setState('ready');

        let sized = false;
        let started = false;
        let onScreen = false;
        let tabVisible = !document.hidden;
        let ambience = false;
        const refresh = () => player.setActive(onScreen && tabVisible);
        const begin = () => {
            if (started || !sized) return;
            started = true;
            if (reduced) {
                player.finish();
            } else {
                setState('playing');
                player.play();
            }
        };

        const resizer = new ResizeObserver(([entry]) => {
            const width = entry.contentRect.width;
            if (width < 40) return;
            try {
                player.resize(width);
            } catch {
                // No canvas to draw on: the facts below still tell the story.
                player.finish();
                return;
            }
            if (!sized) {
                sized = true;
                if (callbacks.current.onReady) callbacks.current.onReady();
                // Without IntersectionObserver there is nothing to wait for.
                if (reduced || typeof IntersectionObserver === 'undefined') begin();
            }
        });
        resizer.observe(wrap);

        let watcher = null;
        if (typeof IntersectionObserver !== 'undefined') {
            watcher = new IntersectionObserver(
                (entries) => {
                    const entry = entries[entries.length - 1];
                    onScreen = entry.isIntersecting;
                    const focused = entry.intersectionRatio >= 0.4;
                    if (focused !== ambience) {
                        ambience = focused;
                        signalAmbience(focused);
                    }
                    if (focused) begin();
                    refresh();
                },
                { threshold: [0, 0.4] },
            );
            watcher.observe(canvas);
        } else {
            onScreen = true;
            refresh();
        }

        const onVisibility = () => {
            tabVisible = !document.hidden;
            refresh();
        };
        document.addEventListener('visibilitychange', onVisibility);

        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            resizer.disconnect();
            if (watcher) watcher.disconnect();
            player.destroy();
            if (ambience) signalAmbience(false);
            playerRef.current = null;
            sceneRef.current = null;
        };
    }, [data, displayName, reduced, low]);

    if (!data) return null;
    const { text } = data;
    const nameKind = nameScript(firstWord(displayName));
    const horizon = data.sky.mode === 'horizon';

    const watchAgain = () => {
        setState('playing');
        playerRef.current?.play();
    };

    const save = async () => {
        const scene = sceneRef.current;
        if (!scene || saving) return;
        setSaving(true);
        setNote('');
        try {
            const blob = await posterBlob({ sky: scene.sky, catalogue: scene.catalogue, layout: scene.layout, text: scene.text });
            const result = await saveImage(blob, posterFileName(displayName), { title: text.title });
            setNote(SAVE_NOTES[result] || '');
        } catch {
            setNote(SAVE_NOTES.failed);
        } finally {
            setSaving(false);
        }
    };

    return (
        <section
            data-scene="night-sky"
            data-state={state}
            aria-labelledby={headingId}
            className="mx-auto w-full max-w-md overflow-hidden rounded-3xl border border-white/10 bg-[#0b0b18] text-[#EDE9F7] [color-scheme:dark]"
        >
            <div className="px-5 pb-1 pt-6 text-center">
                <h2 id={headingId} className="font-display text-[1.5rem] font-bold leading-tight tracking-[-0.02em] [text-wrap:balance]">
                    {text.title}
                </h2>
                {text.subtitle ? <p className="mt-1.5 text-[15px] leading-6 text-[#B8B2D4]">{text.subtitle}</p> : null}
            </div>

            <div className="mt-3 px-3">
                <div ref={wrapRef} className="mx-auto aspect-square w-full max-w-[440px]">
                    <canvas ref={canvasRef} role="img" aria-label={text.aria} className="block h-full w-full" />
                </div>
            </div>

            <ul data-facts className="mx-5 mt-3 space-y-1 text-center text-[15px] leading-6 text-[#D9D4EE]">
                {text.lines.map((line) => (
                    <li key={line}>{line}</li>
                ))}
            </ul>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-3 px-5">
                <button
                    type="button"
                    onClick={save}
                    disabled={saving}
                    className="press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full bg-[#F2C14E] px-6 text-[15px] font-semibold text-[#1C1917] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F7DC9A] disabled:opacity-60 fine:hover:bg-[#F7DC9A]"
                >
                    <Download size={18} strokeWidth={1.75} aria-hidden="true" />
                    Save image
                </button>
                {state === 'done' && !reduced ? (
                    <button
                        type="button"
                        onClick={watchAgain}
                        className="press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-[#B8B2D4]/50 px-6 text-[15px] font-semibold text-[#EDE9F7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F7DC9A] fine:hover:bg-white/10"
                    >
                        <RotateCcw size={18} strokeWidth={1.75} aria-hidden="true" />
                        Watch again
                    </button>
                ) : null}
            </div>
            <p role="status" className="mx-5 mt-2 min-h-[20px] text-center text-sm leading-5 text-[#B8B2D4]">
                {note}
            </p>

            <details className="mt-2 border-t border-white/10">
                <summary className="flex min-h-[48px] cursor-pointer items-center px-5 text-[15px] font-semibold text-[#EDE9F7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#F7DC9A]">
                    About this sky
                </summary>
                <div className="space-y-3 px-5 pb-6 text-sm leading-6 text-[#B8B2D4]">
                    <p>
                        This is the sky as it really was, worked out from the date{born.time ? ', time' : ''} and place with astronomy-engine, good to
                        about an arcminute. It is astronomy, not astrology.
                    </p>
                    <p>
                        {horizon
                            ? 'You are looking straight up: north is at the top, east on the left, and the edge of the circle is the horizon. '
                            : 'No birthplace was added, so the view is centred on the moon. '}
                        {born.time ? '' : 'No time of birth was added, so the sky is drawn for 10 pm. '}
                        The moon is drawn much larger than life so you can see its phase.
                    </p>
                    <p>
                        The white and tinted stars are real (every star brighter than magnitude 5).
                        {nameKind === 'none' ? '' : ' The gold stars spelling the name are ours: they are not real stars.'}
                    </p>
                    <p>
                        Star data: the HYG database by Astronexus,{' '}
                        <a
                            href="https://creativecommons.org/licenses/by-sa/4.0/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#EDE9F7] underline underline-offset-2"
                        >
                            CC BY-SA 4.0
                        </a>
                        . Cities: GeoNames (CC BY 4.0). Positions: astronomy-engine (MIT).
                    </p>
                </div>
            </details>
        </section>
    );
}
