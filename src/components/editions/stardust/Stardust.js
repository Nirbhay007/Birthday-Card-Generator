'use client';

/* eslint-disable @next/next/no-img-element -- the hero shows the card's own photo through the same-origin image route, sized by CSS */

import { useEffect, useRef, useState } from 'react';
import './stardust.css';
import { emitMoment, useMoment } from '@/lib/editions/moments';
import { hashSeed, mulberry32, sameOriginImage, tween } from '@/lib/editions/toolkit';
import { EditionPoster, firstPhotoUrl } from '../posters';
import { GRID, loadImage, readName, readPalette, readPhoto } from './sample';
import { BURST_MS, createStage, getStage } from './stage';

/** The gate ends (the message begins) as the burst does; the dust gathers while the message appears. */
export const STARDUST_OPEN_MS = BURST_MS + 50;
const PHOTO_TIMEOUT_MS = 4000;
/** A tap before the picture is read waits this long for it, then the name bursts instead. */
const TAP_WAIT_MS = 450;
const FONT_WAIT_MS = 500;
const NO_STAGE_FADE_MS = 550;

const longestWord = (name) => Math.max(1, ...name.split(/[\s-]+/).map((word) => Array.from(word).length));

function headingFont(root) {
    try {
        return getComputedStyle(root.querySelector('.ed-poster-name') || root).fontFamily || 'serif';
    } catch {
        return 'serif';
    }
}

/** Particles for the gate: the photo, or (none, a failed read, 4 s) the name. */
async function prepare({ root, photoUrl, name, lite }) {
    const palette = readPalette(root);
    const rng = mulberry32(hashSeed(`${name}|${photoUrl}`));
    if (photoUrl) {
        try {
            const img = await loadImage(sameOriginImage(photoUrl, 384), PHOTO_TIMEOUT_MS);
            return readPhoto(img, lite ? GRID.lite : GRID.full, rng, palette);
        } catch { }
    }
    const family = headingFont(root);
    try {
        await Promise.race([
            document.fonts.load(`700 40px ${family}`, name),
            new Promise((resolve) => { window.setTimeout(resolve, FONT_WAIT_MS); }),
        ]);
    } catch { }
    return readName(name, family, lite, rng, palette);
}

/**
 * Gate: the poster (components/editions/posters.js) with its photo dimmed and the
 * stardust canvas drawing the portrait over it, 30% of the particles breathing.
 * Tap: the dust bursts out in a curl-swirl (stage.js), the poster dissolves with
 * it, and onDone fires as the burst ends; the Hero then gathers the same dust.
 * No photo, an unreadable photo, or no renderer: the name becomes the dust, or
 * (nothing can draw) the poster just fades.
 */
export function StardustGate({ page, photos, quality, phase, onDone }) {
    const name = page?.recipientName || 'Friend';
    const photoUrl = firstPhotoUrl(photos);
    const key = `${photoUrl}|${name}`;
    const rootRef = useRef(null);
    const stageRef = useRef(null);
    const readyRef = useRef(null);
    const ownStageRef = useRef(false);
    const doneRef = useRef(onDone);
    const qualityRef = useRef(quality);
    const phaseRef = useRef(phase);
    const nameRef = useRef(name);
    const keyRef = useRef(key);
    const [failedFor, setFailedFor] = useState('');
    const [liveFor, setLiveFor] = useState('');
    const [gone, setGone] = useState(false);
    const source = photoUrl && failedFor !== photoUrl ? 'photo' : 'name';

    useEffect(() => {
        doneRef.current = onDone;
        qualityRef.current = quality;
        phaseRef.current = phase;
        nameRef.current = name;
        keyRef.current = key;
        // A slow probe lowered the visit to lite: the live stage draws less.
        if (quality !== 'full' && stageRef.current?.mode === 'gl') stageRef.current.downgrade();
    });

    useEffect(() => {
        const root = rootRef.current;
        // Once the tap has happened the stage in flight is the one that counts: a late photo change must not replace it.
        if (!root || qualityRef.current === 'still' || phaseRef.current === 'opening') return undefined;
        let dead = false;
        const lite = qualityRef.current !== 'full';
        readyRef.current = prepare({ root, photoUrl, name, lite }).catch(() => null).then((particles) => {
            if (dead || stageRef.current || ownStageRef.current || !particles) return null;
            const stage = createStage({ quality: lite ? 'lite' : 'full', particles });
            if (!stage) return null;
            stage.setTarget(root.querySelector('.ed-poster-art'));
            stageRef.current = stage;
            if (photoUrl && particles.source === 'name') setFailedFor(photoUrl);
            setLiveFor(key);
            return stage;
        });
        return () => {
            dead = true;
            const stage = stageRef.current;
            stageRef.current = null;
            // Gone before the tap: free it. Once it has burst, the hero owns it.
            if (stage && stage.phase === 'idle') stage.release();
        };
    }, [photoUrl, name, key]);

    useEffect(() => {
        if (phase !== 'opening') return undefined;
        let dead = false;
        const timers = [];
        const at = (ms, fn) => timers.push(window.setTimeout(() => { if (!dead) fn(); }, ms));

        const ownStage = () => {
            const root = rootRef.current;
            if (!root) return null;
            ownStageRef.current = true;
            const lite = qualityRef.current !== 'full';
            const particles = readName(nameRef.current, headingFont(root), lite, mulberry32(hashSeed(keyRef.current)), readPalette(root));
            const stage = createStage({ quality: lite ? 'lite' : 'full', particles });
            stage?.setTarget(root.querySelector('.ed-poster-art'));
            stageRef.current = stage;
            return stage;
        };

        (async () => {
            emitMoment('whoosh');
            let stage = stageRef.current;
            if (!stage && readyRef.current) {
                stage = await Promise.race([
                    readyRef.current,
                    new Promise((resolve) => { timers.push(window.setTimeout(() => resolve(null), TAP_WAIT_MS)); }),
                ]);
            }
            if (dead) return;
            stage = stage || ownStage();
            if (stage) {
                stage.burst();
                at(STARDUST_OPEN_MS, () => doneRef.current?.());
            } else {
                setGone(true);
                at(NO_STAGE_FADE_MS, () => doneRef.current?.());
            }
        })();

        return () => {
            dead = true;
            timers.forEach((id) => window.clearTimeout(id));
        };
    }, [phase]);

    return (
        <span
            ref={rootRef}
            className="sd-gate"
            data-quality={quality}
            data-stardust-source={source}
            data-sd={gone ? 'gone' : liveFor === key ? 'live' : 'wait'}
        >
            <EditionPoster id="stardust" page={page} photoUrl={source === 'photo' ? photoUrl : ''} />
        </span>
    );
}

// The pulse follows the sign-off vibration: lub (40 ms) dub (70 ms) ... lub dub.
const BEAT_OFFSETS = [0, 0.04, 0.11, 0.16, 0.21, 0.78, 0.82, 0.9, 0.96, 1];
const BEAT_SCALES = [1, 1.08, 1, 1, 1.06, 1, 1.08, 1, 1.06, 1];

/**
 * Hero: the gold porthole above the message. Opened from the gate, the dust
 * gathers into it (1.1 s, stage.js) and crossfades to the real photo (an <img>
 * with alt text; the name in gold when there is no photo). Seen any other way
 * (a rehearsal, reduced motion, no stage) it is simply the crisp portrait.
 */
export function StardustHero({ page, photos, quality }) {
    const name = page?.recipientName || 'Friend';
    const photoUrl = firstPhotoUrl(photos);
    const portholeRef = useRef(null);
    const [state, setState] = useState(() => {
        const stage = typeof window === 'undefined' ? null : getStage();
        return quality !== 'still' && stage && stage.phase !== 'idle' ? 'gather' : 'done';
    });
    const [broken, setBroken] = useState(() => {
        const stage = typeof window === 'undefined' ? null : getStage();
        return stage && stage.source === 'name' && photoUrl ? photoUrl : '';
    });
    const source = photoUrl && broken !== photoUrl ? 'photo' : 'name';

    useEffect(() => {
        if (state !== 'gather') return undefined;
        const stage = getStage();
        let settled = false;
        const claimed = stage && portholeRef.current
            ? stage.gather(portholeRef.current, () => {
                settled = true;
                setState('done');
            })
            : false;
        if (!claimed) {
            const id = window.setTimeout(() => setState('done'), 0);
            return () => window.clearTimeout(id);
        }
        // Unmounted mid-flight (a replay, StrictMode's remount): the stage is let go shortly, unless this effect claims it again.
        return () => { if (!settled) stage.release(); };
    }, [state]);

    useMoment('signoff', () => {
        if (quality === 'still' || !portholeRef.current) return;
        tween(
            portholeRef.current,
            BEAT_SCALES.map((scale, i) => ({ scale, offset: BEAT_OFFSETS[i] })),
            { duration: 1060, easing: 'linear' },
        );
    });

    return (
        <span className="sd-hero" data-quality={quality} data-stardust-source={source} data-sd-state={state}>
            <span ref={portholeRef} className="sd-porthole" data-sd={state}>
                {source === 'photo' ? (
                    <img
                        src={sameOriginImage(photoUrl, 384)}
                        alt={`Photo of ${name}`}
                        decoding="async"
                        draggable={false}
                        onError={() => setBroken(photoUrl)}
                    />
                ) : (
                    <span className="sd-hero-name" aria-hidden="true" style={{ '--ed-chars': longestWord(name) }}>{name}</span>
                )}
            </span>
        </span>
    );
}
