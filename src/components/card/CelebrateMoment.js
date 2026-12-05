'use client';

import { useEffect, useRef, useState } from 'react';
import { PartyPopper, Sparkles } from 'lucide-react';
import { celebrate, haptic } from '@/lib/motion';

/**
 * CelebrateMoment({ cta, glyph, heading, recipientName, onCelebrate })
 *
 * The recipient's moment on an occasion card that has no candles (Christmas,
 * Diwali, graduation...): one 56 px glyph button ("Tap to light the diya").
 * The tap does what blowing the candles does: the same confetti, haptic and
 * celebration sound (window 'bgen:moment' kind 'candles'), then `onCelebrate`,
 * which BirthdayExperience gives the handler CandleBlower's onBlow gets, so the
 * gift, film, reply and keepsake that wait for it are untouched.
 *
 * Reduced motion: no confetti, and the glyph's glow is a static one; the
 * line that replaces the button ("Happy Diwali!") is announced and focused.
 * Copy comes from src/lib/occasionCopy.js (momentCta, glyph, heading).
 */
export default function CelebrateMoment({ cta, glyph, heading, recipientName = '', onCelebrate }) {
    const [done, setDone] = useState(false);
    const buttonRef = useRef(null);
    const doneRef = useRef(null);
    const firedRef = useRef(false);

    // The button is replaced by the line, so focus follows it (a keyboard or screen-reader user is not dropped).
    useEffect(() => {
        if (!done) return;
        try { doneRef.current?.focus({ preventScroll: true }); } catch { }
    }, [done]);

    const fire = (el) => {
        haptic('candles');
        celebrate('candles', { el });
        try { window.dispatchEvent(new CustomEvent('bgen:moment', { detail: { kind: 'candles' } })); } catch { }
    };

    const celebrateNow = () => {
        fire(buttonRef.current);
        setDone(true);
        if (!firedRef.current) {
            firedRef.current = true;
            onCelebrate?.();
        }
    };

    return (
        <section className="flex flex-col items-center" aria-label="Celebrate">
            <p className="bgc-chip m-0 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold">
                <Sparkles size={16} strokeWidth={1.75} className="bgc-ink" aria-hidden="true" />
                <span>This one is for {recipientName || 'you'}</span>
            </p>

            <div className="flex min-h-[148px] w-full max-w-sm flex-col items-center justify-center gap-3 px-3 py-4 text-center">
                {done ? (
                    <>
                        <p ref={doneRef} tabIndex={-1} role="status" className="bgc-heading m-0 text-[1.75rem] font-bold leading-tight focus:outline-none">
                            {heading}!
                        </p>
                        <button type="button" onClick={() => fire(null)} className="bgc-btn bgc-btn-ghost h-11 px-4 text-sm">
                            <PartyPopper size={16} strokeWidth={1.75} aria-hidden="true" /> Celebrate again
                        </button>
                    </>
                ) : (
                    <button
                        ref={buttonRef}
                        type="button"
                        onClick={celebrateNow}
                        className="bgc-focus flex min-h-[44px] flex-col items-center gap-3 rounded-3xl px-4 py-2"
                    >
                        <span
                            aria-hidden="true"
                            className="bgc-breathe grid h-14 w-14 place-items-center rounded-full text-[1.75rem] leading-none"
                            style={{
                                background: 'var(--card-solid, var(--card-bg))',
                                border: '1px solid var(--hairline, rgba(0, 0, 0, 0.1))',
                                boxShadow: '0 0 28px 6px color-mix(in srgb, var(--accent-color, #f2c14e) 45%, transparent)',
                            }}
                        >
                            {glyph}
                        </span>
                        <span className="text-base font-semibold">{cta}</span>
                    </button>
                )}
            </div>
        </section>
    );
}
