'use client';

/* eslint-disable @next/next/no-img-element -- poster uses the card's own R2 / blob photo as-is */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { Film, Play } from 'lucide-react';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { cn } from '@/lib/utils';
import { planPath } from './useCardCheckout';

const loadPlayer = () => import('@/components/premium/InstantCinemaPlayer');

function FilmLoading() {
    return (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#04020a] text-velvet-ink">
            <FlameSpinner size={28} tone="gold" label="Loading the film" />
            <p className="text-sm text-velvet-muted">Rolling the film…</p>
        </div>
    );
}

const InstantCinemaPlayer = dynamic(loadPlayer, { ssr: false, loading: FilmLoading });

/**
 * The film layer is portalled into the sheet panel itself (not <body>), so the
 * Sheet's Tab trap still contains it; while it plays, the panel's other
 * children are made inert. Escape closes only the film, never the sheet.
 */
function FilmLayer({ card, host, unlockLabel, onUnlock, onClose }) {
    const ref = useRef(null);

    useEffect(() => {
        const self = ref.current;
        const siblings = host && host !== document.body
            ? Array.from(host.children).filter((el) => el !== self && !el.contains(self))
            : [];
        siblings.forEach((el) => el.setAttribute('inert', ''));
        try { self?.focus({ preventScroll: true }); } catch { }
        return () => {
            siblings.forEach((el) => el.removeAttribute('inert'));
            // The film starts the card's song (it dispatches birthday:opened on
            // mount, its soundtrack). Pause it again when the teaser closes so
            // the owner is not left with music playing behind the sheet.
            try { window.dispatchEvent(new CustomEvent('bgen:preview_started')); } catch { }
        };
    }, [host]);

    return (
        <div
            ref={ref}
            tabIndex={-1}
            data-film-teaser=""
            className="outline-none"
            onKeyDown={(event) => {
                if (event.key !== 'Escape') return;
                // Claim Escape so the Sheet underneath stays open.
                event.preventDefault();
                onClose();
            }}
        >
            <InstantCinemaPlayer
                to={card.recipientName || 'You'}
                from={card.senderName || 'Someone who loves you'}
                photoUrl={card.photos?.[0] || null}
                letter={card.message || ''}
                age={card.age || null}
                theme="gold"
                occasion="birthday"
                unlocked={false}
                giftMode={false}
                unlockLabel={unlockLabel}
                trackPath={planPath('premiere')}
                onUnlock={() => {
                    onClose();
                    onUnlock?.();
                }}
                onClose={onClose}
            />
        </div>
    );
}

/**
 * FilmTeaser({ card, unlockLabel, onUnlock, className })
 *
 * A poster for the Premiere birthday film, made from THEIR photo and words.
 * The button "Watch a 14-second preview" lazy-loads InstantCinemaPlayer in
 * teaser mode (giftMode false, unlocked false), which ends on its curtain;
 * the curtain CTA calls onUnlock (the Premiere checkout).
 */
export default function FilmTeaser({ card, unlockLabel, onUnlock, className }) {
    const [host, setHost] = useState(null);
    const buttonRef = useRef(null);
    const photo = card.photos?.[0] || null;
    const name = card.recipientName || 'them';

    const openFilm = () => {
        loadPlayer();
        // film_teaser_open / film_teaser_curtain are fired by the player
        // itself in teaser mode (with `trackPath`), so they are never doubled.
        setHost(buttonRef.current?.closest('[data-sheet]') || document.body);
    };

    const close = useCallback(() => {
        setHost(null);
        requestAnimationFrame(() => {
            try { buttonRef.current?.focus({ preventScroll: true }); } catch { }
        });
    }, []);

    return (
        <div className={cn('w-full', className)}>
            <button
                ref={buttonRef}
                type="button"
                onClick={openFilm}
                onPointerEnter={loadPlayer}
                onFocus={loadPlayer}
                aria-label="Watch a 14-second preview"
                className="press group relative block aspect-[16/10] w-full overflow-hidden rounded-2xl border border-velvet-line bg-[#0c0806] text-left"
            >
                {photo ? (
                    <img
                        src={photo}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        className="absolute inset-0 h-full w-full object-cover opacity-45"
                    />
                ) : null}
                <span
                    aria-hidden="true"
                    className="absolute inset-0"
                    style={{ background: 'radial-gradient(120% 90% at 50% 40%, rgba(12,8,6,0) 0%, rgba(12,8,6,.55) 55%, rgba(12,8,6,.92) 100%)' }}
                />
                <span aria-hidden="true" className="absolute left-3.5 top-3 inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-gold-300">
                    <Film size={13} strokeWidth={1.75} />
                    Birthday film
                </span>
                <span aria-hidden="true" className="absolute right-3 top-2.5 rounded-full bg-black/55 px-2 py-1 text-[11px] font-semibold tabular-nums text-white">
                    0:14
                </span>
                <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full border border-velvet-ink/60 bg-velvet-ink/10 text-velvet-ink transition-transform duration-160 ease-expo fine:group-hover:scale-105">
                        <Play size={22} strokeWidth={1.75} className="translate-x-0.5" fill="currentColor" />
                    </span>
                </span>
                <span aria-hidden="true" className="absolute inset-x-3.5 bottom-3 flex items-end justify-between gap-3">
                    <span className="min-w-0">
                        <span className="block truncate font-display text-lg font-bold leading-tight text-velvet-ink">A film for {name}</span>
                        <span className="block text-[13px] leading-snug text-velvet-muted">Watch a 14-second preview</span>
                    </span>
                </span>
            </button>
            {host ? createPortal(
                <FilmLayer card={card} host={host} unlockLabel={unlockLabel} onUnlock={onUnlock} onClose={close} />,
                host,
            ) : null}
        </div>
    );
}

export { FilmTeaser };
