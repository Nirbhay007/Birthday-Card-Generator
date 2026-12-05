'use client';

import { useEffect, useRef, useState } from 'react';
import { BIRTHDAY_OPENED_EVENT } from '@/lib/music';
import { celebrate, haptic, prefersReducedMotion, themePalette } from '@/lib/motion';
import { getCardCopy } from '@/lib/occasionCopy';
import { GateBadge, GateHint, GiftArt, gateLine } from './GiftGateStatic';

export const AUDIO_PRIME_EVENT = 'bgen:audio_prime';

const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';

/**
 * A light burst from the gift, appended to <body> so it outlives the gate's
 * unmount: scale 0 → 3, opacity .8 → 0 over 500ms in the theme accent.
 */
export function lightBurst(fromEl, { size = 180, duration = 500 } = {}) {
    if (typeof document === 'undefined' || !fromEl) return;
    try {
        const rect = fromEl.getBoundingClientRect();
        const host = fromEl.closest('[data-theme]') || document.documentElement;
        const accent = getComputedStyle(host).getPropertyValue('--accent-color').trim() || '#FFB23E';
        const el = document.createElement('div');
        el.setAttribute('aria-hidden', 'true');
        Object.assign(el.style, {
            position: 'fixed',
            left: `${rect.left + rect.width / 2 - size / 2}px`,
            top: `${rect.top + rect.height / 2 - size / 2}px`,
            width: `${size}px`,
            height: `${size}px`,
            borderRadius: '50%',
            pointerEvents: 'none',
            zIndex: '79',
            background: `radial-gradient(closest-side, ${accent}, transparent)`,
            opacity: '0',
        });
        document.body.appendChild(el);
        const anim = el.animate(
            [
                { transform: 'scale(0)', opacity: 0.8 },
                { transform: 'scale(3)', opacity: 0 },
            ],
            { duration, easing: EASE_OUT, fill: 'forwards' },
        );
        const done = () => el.remove();
        anim.onfinish = done;
        anim.oncancel = done;
        setTimeout(done, duration + 200);
    } catch { }
}

/** The element's centre as a 0–1 viewport origin (canvas-confetti), clamped. */
function originOf(el) {
    try {
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) return null;
        const clamp = (v) => Math.min(0.95, Math.max(0.05, v));
        return { x: clamp((r.left + r.width / 2) / (window.innerWidth || 1)), y: clamp((r.top + r.height / 2) / (window.innerHeight || 1)) };
    } catch {
        return null;
    }
}

/** Load canvas-confetti ahead of the tap (module cache shared with motion.js). */
function preloadConfetti() {
    try { import('canvas-confetti').catch(() => { }); } catch { }
}

/** A tap on the server-rendered gift before hydration (GiftGateStatic). */
export const EARLY_TAP_WINDOW_MS = 12000;

/**
 * True when the static gift was tapped before hydration (recently enough to
 * mean it). Clears the marker and the 'pressed' style it left, so it answers
 * yes once. Shared with the opening gates (components/editions/EditionHost.js).
 */
export function consumeEarlyTap() {
    let tapped = 0;
    try {
        tapped = Number(window.__bgcTap) || 0;
        window.__bgcTap = 0;
        document.getElementById('bgc-early-tap')?.remove();
    } catch { }
    return !!tapped && Date.now() - tapped < EARLY_TAP_WINDOW_MS;
}

/**
 * GiftGate({ page, isOwner, onOpenStart, onOpened })
 *
 * The tap that opens the card. In order: BIRTHDAY_OPENED_EVENT (synchronous,
 * so iOS lets the music start inside the gesture) → onOpenStart (same tick,
 * e.g. to bless the voice note) → haptic → box squash .92 (90ms) → the lid
 * flies off (y -120, rotate -18, 360ms) → an accent light burst → confetti
 * in the theme palette → onOpened. Reduced motion: an instant swap.
 */
export default function GiftGate({ page, isOwner = false, onOpenStart, onOpened }) {
    const giftRef = useRef(null);
    const lidRef = useRef(null);
    const btnRef = useRef(null);
    const openingRef = useRef(false);
    const primedRef = useRef(false);
    const [opening, setOpening] = useState(false);
    const name = page?.recipientName || 'Friend';
    const copy = getCardCopy(page?.occasion, page?.cardLang);

    const prime = () => {
        if (primedRef.current) return;
        primedRef.current = true;
        try { window.dispatchEvent(new CustomEvent(AUDIO_PRIME_EVENT)); } catch { }
        preloadConfetti();
    };

    const open = () => {
        if (openingRef.current) return;
        openingRef.current = true;
        // 1. Synchronous, inside the user gesture.
        try { window.dispatchEvent(new CustomEvent(BIRTHDAY_OPENED_EVENT)); } catch { }
        try { onOpenStart?.(); } catch { }
        // 2. Haptics stay on under reduced motion.
        haptic('open');

        if (prefersReducedMotion() || typeof Element === 'undefined' || !Element.prototype.animate) {
            onOpened?.();
            return;
        }

        setOpening(true);
        const gift = giftRef.current;
        const lid = lidRef.current;
        // 3. Squash.
        gift?.animate(
            [{ transform: 'scale(1)' }, { transform: 'scale(0.92, 0.9)' }, { transform: 'scale(1.02)' }],
            { duration: 220, easing: EASE_OUT, fill: 'forwards' },
        );
        setTimeout(() => {
            // 4. The lid flies off.
            lid?.animate(
                [
                    { transform: 'translateY(0) rotate(0deg)', opacity: 1 },
                    { transform: 'translateY(-120px) rotate(-18deg)', opacity: 0 },
                ],
                { duration: 360, easing: EASE_OUT, fill: 'forwards' },
            );
            // 5. Light burst, 6. confetti in the theme palette. Origin and
            // colours are read now, while the gift is on screen: confetti
            // may still be loading, and the gate unmounts at 380ms.
            lightBurst(gift);
            celebrate('gift', { el: gift, origin: originOf(gift) || undefined, colors: themePalette(gift) });
        }, 90);
        // 7. Switch to the reveal while the light is still blooming.
        setTimeout(() => onOpened?.(), 380);
    };

    // A tap that landed on the static gift before hydration opens it now.
    // Consumed inside the frame callback, so a StrictMode effect re-run
    // still opens it exactly once.
    const openRef = useRef(open);
    useEffect(() => {
        openRef.current = open;
    });
    useEffect(() => {
        const raf = window.requestAnimationFrame(() => {
            if (consumeEarlyTap()) openRef.current();
        });
        return () => window.cancelAnimationFrame(raf);
    }, []);

    return (
        <section className={`bgc-gate${isOwner ? ' is-owner' : ''}`} aria-label={copy.gateSection(name)}>
            <div className="flex flex-col items-center gap-5" style={{ transition: 'opacity 200ms ease', opacity: opening ? 0.9 : 1 }}>
                <GateBadge page={page} />
                <h1 className="bgc-gate-name">{name}</h1>
                <p className="bgc-gate-from">{gateLine(page)}</p>
                <button
                    ref={btnRef}
                    type="button"
                    className="bgc-gift-btn mt-3"
                    aria-label={copy.gateLabel(name)}
                    aria-disabled={opening || undefined}
                    onPointerDown={prime}
                    onClick={open}
                >
                    <span className="bgc-gift-box">
                        <GiftArt giftRef={giftRef} lidRef={lidRef} breathe={!opening} />
                    </span>
                    <GateHint />
                </button>
            </div>
        </section>
    );
}
