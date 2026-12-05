'use client';

import { useEffect, useRef } from 'react';
import './foil.css';
import { emitMoment, useMoment } from '@/lib/editions/moments';
import { getGravity } from '@/lib/editions/sensors';
import { getCardCopy } from '@/lib/occasionCopy';
import { CSS_EASE, springEasing, tween } from '@/lib/editions/toolkit';
import { EditionPoster } from '../posters';
import { burst } from './HoloConfetti';

// Gate timeline, ms from the tap: flip, hold on "Happy Birthday", dissolve, done.
const FLIP_S = 0.6;
const DISSOLVE_AT = 1350;
const DISSOLVE_MS = 450;
export const FOIL_OPEN_MS = 1850;

let noiseCss = null;

/** The back's greeting on two lines ("Happy" / "Birthday"); an occasion card prints its own. */
function greetingLines(page) {
    const words = getCardCopy(page?.occasion, page?.cardLang).heading.split(' ');
    if (words.length < 2) return words;
    const cut = Math.ceil(words.length / 2);
    return [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
}

/**
 * A 128 px field of faint white specks (a few brighter), drawn once at runtime
 * and reused as the sparkle texture: no image file, no network.
 */
function sparkleTexture() {
    if (noiseCss !== null) return noiseCss;
    noiseCss = '';
    try {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const img = ctx.createImageData(size, size);
        for (let i = 0; i < img.data.length; i += 4) {
            const r = Math.random();
            img.data[i] = 255;
            img.data[i + 1] = 255;
            img.data[i + 2] = 255;
            img.data[i + 3] = r > 0.86 ? Math.round(((r - 0.86) / 0.14) * 255) : 0;
        }
        ctx.putImageData(img, 0, 0);
        noiseCss = `url(${canvas.toDataURL('image/png')})`;
    } catch { }
    return noiseCss;
}

/**
 * The collector's card: poster front (components/editions/posters.js, lit by the
 * moving holo layers) and a foil "Happy Birthday" back. `cardRef` and `flipRef`
 * belong to the caller, which drives the flip and the dissolve. Decorative
 * (aria-hidden): the heading carries the words.
 */
export function FoilCard({ page, size = 'lg', quality = 'full', cardRef, flipRef, back = true }) {
    const greeting = greetingLines(page);
    useEffect(() => {
        const el = cardRef.current;
        if (!el || quality !== 'full') return;
        const texture = sparkleTexture();
        if (texture) el.style.setProperty('--ed-noise', texture);
    }, [cardRef, quality]);

    return (
        <span ref={cardRef} className={`fl-card fl-card--${size}`} data-quality={quality} aria-hidden="true">
            <span className="fl-tilt">
                <span ref={flipRef} className="fl-flip">
                    <span className="fl-face fl-front">
                        <EditionPoster id="foil" page={page} />
                        <span className="fl-holo" />
                        <span className="fl-sparkle" />
                        <span className="fl-glare" />
                    </span>
                    {back ? (
                        <span className="fl-face fl-back">
                            <span className="fl-back-art">
                                <span className="fl-holo" />
                                <span className="fl-glare" />
                                <span className="fl-hb" style={{ '--hb-chars': Math.max(8, ...greeting.map((line) => Array.from(line).length)) }}>
                                    {greeting.map((line) => <span key={line}>{line}</span>)}
                                </span>
                            </span>
                        </span>
                    ) : null}
                </span>
            </span>
        </span>
    );
}

/**
 * Gate: tap → the card flips (a spring, about 0.7 s) to its foil "Happy Birthday" →
 * a beat to read it → it dissolves into iridescent confetti that falls toward
 * the real floor → onDone at 1.85 s, with the confetti still falling over the
 * message (it lives on <body>, not in the gate).
 */
export function FoilGate({ page, quality, phase, onDone }) {
    const cardRef = useRef(null);
    const flipRef = useRef(null);
    const doneRef = useRef(onDone);
    const qualityRef = useRef(quality);

    // Read at the dissolve, so a slow-frame downgrade mid-opening thins the confetti without restarting the flip.
    useEffect(() => {
        doneRef.current = onDone;
        qualityRef.current = quality;
    });

    useEffect(() => {
        if (phase !== 'opening') return undefined;
        const card = cardRef.current;
        const flip = flipRef.current;
        let dead = false;
        const timers = [];
        const handles = [];
        const at = (ms, fn) => timers.push(window.setTimeout(() => { if (!dead) fn(); }, ms));

        if (card && flip) {
            emitMoment('whoosh');
            const spring = springEasing({ duration: FLIP_S, bounce: 0.28 });
            handles.push(tween(flip, [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }], { duration: spring.duration, easing: spring.easing }));
            // A small lift while it turns (the independent `scale` property composes with the tilt's transform).
            handles.push(tween(card, [{ scale: 1 }, { scale: 1.07, offset: 0.4 }, { scale: 1 }], { duration: spring.duration, easing: CSS_EASE.inOut }));
            at(DISSOLVE_AT, () => {
                handles.push(tween(card, [{ opacity: 1, scale: 1 }, { opacity: 0, scale: 1.08 }], { duration: DISSOLVE_MS, easing: CSS_EASE.out }));
                const q = qualityRef.current;
                burst({ rect: card.getBoundingClientRect(), count: q === 'lite' ? 120 : 250, quality: q, gravity: getGravity });
            });
        }
        at(FOIL_OPEN_MS, () => doneRef.current?.());

        return () => {
            dead = true;
            timers.forEach((id) => window.clearTimeout(id));
            handles.forEach((h) => h.cancel());
        };
    }, [phase]);

    return <FoilCard page={page} quality={quality} cardRef={cardRef} flipRef={flipRef} />;
}

// The pulse follows the vibration pattern: lub (40 ms) dub (70 ms) ... lub dub.
const BEAT_OFFSETS = [0, 0.04, 0.11, 0.16, 0.21, 0.78, 0.82, 0.9, 0.96, 1];
const BEAT_SCALES = [1, 1.08, 1, 1, 1.06, 1, 1.08, 1, 1.06, 1];

/** The frame the opening ends on: a small foil card that beats with the sign-off. */
export function FoilHero({ page, quality }) {
    const cardRef = useRef(null);
    const flipRef = useRef(null);

    useMoment('signoff', () => {
        if (quality === 'still' || !cardRef.current) return;
        tween(
            cardRef.current,
            BEAT_SCALES.map((scale, i) => ({ scale, offset: BEAT_OFFSETS[i] })),
            { duration: 1060, easing: 'linear' },
        );
    });

    return <FoilCard page={page} size="sm" quality={quality} cardRef={cardRef} flipRef={flipRef} back={false} />;
}
