'use client';

/* eslint-disable @next/next/no-img-element -- card photos are R2/blob URLs rendered as-is */
import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { createPortal } from 'react-dom';
import { Clapperboard, Play } from 'lucide-react';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { track } from '@/lib/track';
import { AMBIENCE_PAUSE_EVENT } from '@/components/ambience/Ambience';

function FilmLoading() {
    return (
        <div className="fixed inset-0 z-50 grid place-items-center bg-[#04020a] text-white" role="status">
            <div className="flex flex-col items-center gap-3">
                <FlameSpinner size={28} tone="gold" />
                <p className="m-0 text-sm text-white/80">Rolling your film&hellip;</p>
            </div>
        </div>
    );
}

const InstantCinemaPlayer = dynamic(() => import('@/components/premium/InstantCinemaPlayer'), {
    ssr: false,
    loading: FilmLoading,
});

function signal(name, on) {
    try { window.dispatchEvent(new CustomEvent(name, { detail: { on } })); } catch { }
}

/**
 * FilmLauncher({ page, photoUrl, quiet, deck })
 * Premiere: "Watch your birthday film" opens the InstantCinemaPlayer, fed
 * with this card's names, first photo, message and age. `deck` is the film's
 * occasion deck (premium/occasions.js): 'birthday' by default; an occasion card
 * passes its own (anniversary, valentine, friendship) and the words drop
 * "birthday". The ambience canvas pauses while it plays. The card music is NOT
 * ducked: the film has no sound of its own, the card's song is its soundtrack
 * (on iOS a duck is a pause, which made the film silent). Its mute button
 * follows the music player, and the mic in the last scene still ducks the song
 * while it listens.
 */
export default function FilmLauncher({ page, photoUrl = null, quiet = false, deck = 'birthday' }) {
    const [open, setOpen] = useState(false);
    const noun = deck === 'birthday' ? 'birthday film' : 'film';

    const close = useCallback(() => setOpen(false), []);

    useEffect(() => {
        if (!open) return undefined;
        signal(AMBIENCE_PAUSE_EVENT, true);
        return () => signal(AMBIENCE_PAUSE_EVENT, false);
    }, [open]);

    const launch = () => {
        if (!quiet) track('film_open', { path: '/b/[id]#premiere' });
        setOpen(true);
    };

    const to = page?.recipientName || 'You';
    const from = page?.senderName || 'Someone who loves you';

    return (
        <section aria-label={`Your ${noun}`} className="bgc-panel overflow-hidden rounded-3xl">
            <div className="p-4 sm:p-5">
                <div className="flex items-center gap-4">
                    <div
                        className="relative grid h-24 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl"
                        style={{ background: '#120E0C' }}
                        aria-hidden="true"
                    >
                        {photoUrl ? (
                            <img src={photoUrl} alt="" className="absolute inset-0 h-full w-full object-cover opacity-80" loading="lazy" decoding="async" />
                        ) : null}
                        <span className="relative grid h-9 w-9 place-items-center rounded-full bg-white/90 text-[#1C1917]">
                            <Play size={16} strokeWidth={2} className="ml-0.5" />
                        </span>
                    </div>
                    <div className="min-w-0 flex-1 text-left">
                        <p className="bgc-ink m-0 flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em]">
                            <Clapperboard size={14} strokeWidth={1.75} aria-hidden="true" /> A film for you
                        </p>
                        <p className="bgc-heading m-0 mt-1 text-lg font-bold leading-snug">
                            {page?.senderName ? `${from} made you a ${noun}` : `A ${noun}, made from your photos and words`}
                        </p>
                        <p className="bgc-muted m-0 mt-1 text-sm">Under a minute. Sound on.</p>
                    </div>
                </div>
                <button type="button" onClick={launch} className="bgc-btn bgc-btn-accent mt-4 h-14 w-full px-5 text-base">
                    <Play size={18} strokeWidth={2} aria-hidden="true" />
                    Watch your {noun}
                </button>
            </div>

            {open && typeof document !== 'undefined'
                ? createPortal(
                    <InstantCinemaPlayer
                        giftMode
                        unlocked
                        to={to}
                        from={from}
                        photoUrl={photoUrl}
                        letter={page?.message || ''}
                        age={page?.age ?? null}
                        occasion={deck}
                        onClose={close}
                        onCloseToScroll={close}
                    />,
                    document.body,
                )
                : null}
        </section>
    );
}
