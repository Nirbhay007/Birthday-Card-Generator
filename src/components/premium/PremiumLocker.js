'use client';

import { useRef, useState } from 'react';
import { ArrowDown, Lock } from 'lucide-react';
import Reveal from './Reveal';

/**
 * The velvet rope (giver's preview only; recipients never see a lock).
 *
 * Shows the giver's REAL first words: the first six words of their letter,
 * then a redaction sweep over the rest, and their reasons as blurred lines.
 * Tapping the sealed letter visibly fails (a short shake and a wink), which
 * makes the seal feel real. The CTA only scrolls to the paywall; it is
 * deliberately NOT named like the purchase button.
 */

const WINKS = [
    'Sealed with wax. It does not budge.',
    'Nice try. The seal holds until you unlock.',
    'Almost. This opens the moment you unlock.',
];

function firstWords(text, n = 6) {
    const words = String(text || '')
        .replace(/\s+/g, ' ')
        .trim()
        .split(' ')
        .filter(Boolean);
    return { lead: words.slice(0, n).join(' '), more: words.length > n };
}

export default function PremiumLocker({
    to = 'them',
    letter = '',
    reasons = [],
    vowsCount = 3,
    photosCount = 0,
    onUnlock,
    // Kept for backward compatibility; prices live only in the paywall now,
    // and recipients never see the locker.
    priceLabel,
    giftMode = false,
}) {
    const [tries, setTries] = useState(0);
    const cardRef = useRef(null);
    const { lead } = firstWords(letter, 6);
    const reasonTitles = (reasons || [])
        .map((r) => String(r?.t || '').trim())
        .filter(Boolean)
        .slice(0, 6);

    const tryOpen = () => {
        setTries((t) => t + 1);
        const el = cardRef.current;
        if (!el || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        el.classList.remove('prm-shake');
        // Restart the one-shot CSS animation.
        void el.offsetWidth;
        el.classList.add('prm-shake');
    };

    const sealed = [
        'Your letter',
        `${reasonTitles.length || 6} reasons`,
        `${vowsCount} promises`,
        photosCount ? `${photosCount} ${photosCount === 1 ? 'photo' : 'photos'}` : 'The album',
        'The full film',
    ];

    return (
        <section className="prm-act relative overflow-hidden px-5 py-20 sm:px-8 sm:py-28" aria-labelledby="prm-locker-title">
            <div className="mx-auto grid max-w-5xl items-center gap-10 lg:grid-cols-[1.05fr_0.95fr] lg:gap-16">
                <Reveal className="text-center lg:text-left">
                    <p className="prm-eyebrow mb-5 justify-center lg:justify-start">Sealed until you unlock</p>
                    <h2 id="prm-locker-title" className="prm-serif prm-h-act">
                        {to} deserves more than a text that gets buried by morning.
                    </h2>
                    <p className="prm-lead mx-auto mt-4 max-w-lg lg:mx-0">
                        You remembered. That already says something. The sealed part is where you tell them exactly how much they mean, in words they will keep.
                    </p>
                    <ul className="mt-6 flex flex-wrap justify-center gap-2 lg:justify-start" aria-label="Sealed chapters">
                        {sealed.map((s) => (
                            <li key={s} className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--prm-line-strong)] px-3 py-1.5 text-sm text-[color:var(--prm-muted)]">
                                <Lock size={13} strokeWidth={1.75} aria-hidden="true" className="text-gold-400" />
                                {s}
                            </li>
                        ))}
                    </ul>
                </Reveal>

                <div className="relative mx-auto w-full max-w-md">
                    <button
                        type="button"
                        onClick={tryOpen}
                        className="block w-full cursor-not-allowed text-left"
                        aria-label={`Your letter to ${to} is sealed until you unlock. Tap to try opening.`}
                    >
                        <div ref={cardRef} className="prm-paper relative overflow-hidden rounded-[1.5rem] p-6 sm:p-8" aria-hidden="true">
                            <p className="prm-serif text-lg italic">Dear {to},</p>
                            <p className="prm-serif mt-3 text-[17px] leading-relaxed">
                                {lead ? `${lead}…` : '…'}
                            </p>
                            <div className="mt-4 space-y-2.5">
                                <span className="prm-redact-line w-full" />
                                <span className="prm-redact-line w-11/12" />
                                <span className="prm-redact-line w-4/5" />
                            </div>
                            <div className="mt-6 border-t border-[#3a2a1a]/10 pt-4">
                                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#3a2a1a]/55">Why you</p>
                                <ol className="mt-2 space-y-1.5">
                                    {(reasonTitles.length ? reasonTitles : ['', '', '']).slice(0, 4).map((t, i) => (
                                        <li key={i} className="flex items-center gap-3">
                                            <span className="prm-serif w-5 shrink-0 text-sm text-[#3a2a1a]/50">{i + 1}</span>
                                            {t ? (
                                                <span className="prm-lock-blur select-none text-[15px]">{t}</span>
                                            ) : (
                                                <span className="prm-redact-line" style={{ width: `${70 - i * 12}%` }} />
                                            )}
                                        </li>
                                    ))}
                                </ol>
                            </div>
                            <span className="absolute -bottom-3 -right-3 grid h-20 w-20 place-items-center rounded-full bg-gold-400 shadow-[inset_0_-6px_14px_rgba(107,74,15,0.45)]">
                                <Lock size={22} strokeWidth={1.75} className="text-[#6b4a0f]" />
                            </span>
                        </div>
                    </button>
                    <p className="mt-3 min-h-[1.5rem] text-center text-sm font-medium text-[color:var(--prm-gold-soft)]" role="status" aria-live="polite">
                        {tries > 0 ? WINKS[(tries - 1) % WINKS.length] : ' '}
                    </p>
                    <div className="mt-2 flex justify-center">
                        <button
                            type="button"
                            onClick={onUnlock}
                            className="press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full border border-velvet-ink/50 px-7 text-base font-semibold text-velvet-ink transition-colors duration-160 hover:bg-velvet-ink/10"
                        >
                            Continue to unlock
                            <ArrowDown size={18} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
}
