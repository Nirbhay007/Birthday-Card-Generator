'use client';

import { useEffect, useRef } from 'react';
import './popup.css';
import { emitMoment, useMoment } from '@/lib/editions/moments';
import { CSS_EASE, springEasing, tween } from '@/lib/editions/toolkit';
import { EditionPoster } from '../posters';
import { LAYERS } from './layers';

// Gate timeline, ms from the tap: the cover swings open while the layers
// stand up behind it one after another, then a beat to take it in.
const SWING_MS = 900;
const COVER_DEG = -165;
const RISE_AT = 330;
const STAGGER = 120;
const PERSPECTIVE = 700;
export const POPUP_OPEN_MS = 1750;

/**
 * The pop-up card: the poster is the cover (components/editions/posters.js, so the
 * server-rendered gate and the live card are the same picture), a kraft inside
 * page lit from the top left, and five paper layers that fold up from the floor.
 *
 * state 'closed': cover shut, layers folded away. state 'open': the layers stand
 * (the hero; `cover` false, there is no cover to draw). The gate drives the
 * transition with WAAPI on `.pu-cover`, `.pu-shade` and each `.pu-rise`; those
 * hold their end frame, so a finished opening needs no state change.
 * Decorative (aria-hidden): the heading carries the words.
 */
export function PopupCard({ page, size = 'lg', quality = 'full', state = 'closed', cover = true, cardRef }) {
    const name = page?.recipientName || 'Friend';
    return (
        <span ref={cardRef} className={`pu-card pu-card--${size}`} data-pu={state} data-quality={quality} aria-hidden="true">
            <span className="pu-inside">
                <span className="pu-wall" />
                <span className="pu-floor" />
                {LAYERS.map(({ id, Art, pz, sd, oy, stand }) => (
                    <span key={id} className={`pu-layer pu-l-${id}${stand ? ' pu-stand' : ''}`} style={{ '--pz': pz, '--sd': sd, '--oy': oy }}>
                        <span className="pu-rise">
                            <Art name={name} />
                        </span>
                    </span>
                ))}
                <span className="pu-shade" />
            </span>
            {cover ? (
                <span className="pu-cover">
                    <span className="pu-face pu-front">
                        <EditionPoster id="popup" page={page} />
                    </span>
                    <span className="pu-face pu-back" />
                </span>
            ) : null}
        </span>
    );
}

/**
 * Gate: tap → the cover swings open (0.9 s, a paper rustle) → the layers
 * stand up with a 120 ms stagger and a small spring → a soft landing →
 * onDone at 1.75 s. Without preserve-3d the cover fades instead of turning.
 */
export function PopupGate({ page, quality, phase, onDone }) {
    const cardRef = useRef(null);
    const doneRef = useRef(onDone);

    useEffect(() => {
        doneRef.current = onDone;
    });

    useEffect(() => {
        if (phase !== 'opening') return undefined;
        const card = cardRef.current;
        let dead = false;
        const timers = [];
        const handles = [];
        const at = (ms, fn) => timers.push(window.setTimeout(() => { if (!dead) fn(); }, ms));

        if (card) {
            const flat = typeof CSS === 'undefined' || !CSS.supports('transform-style', 'preserve-3d');
            const cover = card.querySelector('.pu-cover');
            if (cover) {
                handles.push(flat
                    ? tween(cover, [{ opacity: 1 }, { opacity: 0 }], { duration: SWING_MS * 0.6, easing: CSS_EASE.out })
                    : tween(cover, [{ transform: 'rotateY(0deg)' }, { transform: `rotateY(${COVER_DEG}deg)` }], { duration: SWING_MS, easing: 'cubic-bezier(0.45, 0, 0.2, 1)' }));
            }
            const shade = card.querySelector('.pu-shade');
            if (shade) handles.push(tween(shade, [{ opacity: 1 }, { opacity: 0 }], { duration: SWING_MS + 120, easing: CSS_EASE.out }));

            const spring = springEasing({ duration: 0.5, bounce: 0.2 });
            const rises = card.querySelectorAll('.pu-rise');
            LAYERS.forEach((layer, i) => {
                const el = rises[i];
                if (!el) return;
                const frames = layer.pop
                    ? [{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, offset: 0.3 }, { opacity: 1, transform: 'scale(1)' }]
                    : [
                        { opacity: 0, transform: `perspective(${PERSPECTIVE}px) rotateX(${layer.from}deg)` },
                        { opacity: 1, offset: 0.16 },
                        { opacity: 1, transform: `perspective(${PERSPECTIVE}px) rotateX(0deg)` },
                    ];
                handles.push(tween(el, frames, { duration: spring.duration, easing: spring.easing, delay: RISE_AT + i * STAGGER, fill: 'both' }));
            });

            emitMoment('paper');
            at(RISE_AT + 150, () => emitMoment('paper'));
            at(RISE_AT + (LAYERS.length - 1) * STAGGER + 450, () => emitMoment('land'));
        }
        at(POPUP_OPEN_MS, () => doneRef.current?.());

        return () => {
            dead = true;
            timers.forEach((id) => window.clearTimeout(id));
            handles.forEach((h) => h.cancel());
        };
    }, [phase]);

    return <PopupCard page={page} quality={quality} cardRef={cardRef} />;
}

/**
 * The frame the opening ends on: the diorama standing, its layers sliding
 * a few px against each other as the phone tilts (CSS only, the host writes
 * --ed-tx / --ed-ty). On the sign-off the balloons bob once.
 */
export function PopupHero({ page, quality }) {
    const cardRef = useRef(null);

    useMoment('signoff', () => {
        const balloons = cardRef.current?.querySelector('.pu-l-balloons .pu-rise');
        if (quality === 'still' || !balloons) return;
        tween(balloons, [{ translate: '0 0' }, { translate: '0 -5px', offset: 0.4 }, { translate: '0 0' }], { duration: 900, easing: CSS_EASE.inOut, fill: 'none' });
    });

    return <PopupCard page={page} size="sm" quality={quality} state="open" cover={false} cardRef={cardRef} />;
}
