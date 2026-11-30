'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImagePlus, Lock, X } from 'lucide-react';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useScrollLock } from '@/hooks/useScrollLock';
import Reveal from './Reveal';

/**
 * MemoryAlbum: the photo chapter.
 *
 * Every other chapter is written by the giver; the album is where the
 * recipient's own life looks back at them. Locked (the giver's preview), it
 * is a deck of blurred, taped polaroids. Unlocked, cream instant-film cards
 * on a snap rail (phones) or a centred deck (desktop) that open into a
 * full-screen viewer with swipe, arrows, Escape and a focus trap.
 *
 * No animation library: cards reveal with the shared CSS reveal, hover lift
 * is fine-pointer only. A photo that 404s becomes a quiet velvet tile.
 */

const THEME_ACCENTS = {
    gold: '#f7dc9a',
    aurora: '#6ee7b7',
    rose: '#fecdd3',
    cyan: '#99f6e4',
    sunset: '#fde68a',
};

function Polaroid({ src, alt, caption, index, locked, onOpen }) {
    const [broken, setBroken] = useState(!src);
    const tilt = ((index % 3) - 1) * 2;

    const content = (
        <>
            <span className="pointer-events-none absolute -top-2.5 left-1/2 z-10 h-5 w-16 -translate-x-1/2 -rotate-3 rounded-[3px] bg-[#efe6d4]/70" aria-hidden="true" />
            <div className="relative overflow-hidden rounded-[0.5rem] bg-[#261d18]" style={{ aspectRatio: '4 / 5' }}>
                {!broken && src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={src}
                        alt={alt}
                        loading="lazy"
                        decoding="async"
                        onError={() => setBroken(true)}
                        className={`h-full w-full object-cover ${locked ? 'scale-105 blur-[6px]' : ''}`}
                    />
                ) : (
                    <div className="h-full w-full bg-[#261d18]" aria-hidden="true" />
                )}
                {locked ? (
                    <div className="pointer-events-none absolute inset-0 grid place-items-center">
                        <span className="grid h-9 w-9 place-items-center rounded-full border border-[#f7dc9a]/50 bg-[#120e0c]/80">
                            <Lock size={14} strokeWidth={1.75} className="text-gold-400" aria-hidden="true" />
                        </span>
                    </div>
                ) : null}
            </div>
            <figcaption className="prm-serif mt-2.5 min-h-[1.25rem] pb-1 text-center text-[13px] italic leading-snug text-[#4a3520]">
                {caption || ' '}
            </figcaption>
        </>
    );

    const frame = 'prm-album-card group relative shrink-0 rounded-[0.85rem] bg-[#f4eddc] p-2.5 pb-1.5 shadow-[0_22px_45px_-20px_rgba(0,0,0,0.85)]';

    if (locked) {
        return (
            <figure className={frame} style={{ transform: `rotate(${tilt}deg)` }} aria-hidden="true">
                {content}
            </figure>
        );
    }
    return (
        <figure className={`${frame} transition-transform duration-[320ms] ease-expo fine:hover:-translate-y-1.5`} style={{ transform: `rotate(${tilt}deg)` }}>
            <button type="button" onClick={onOpen} className="block w-full cursor-zoom-in text-left" aria-label={`Open photo ${index + 1}${caption ? `: ${caption}` : ''}`} style={{ touchAction: 'manipulation' }}>
                {content}
            </button>
        </figure>
    );
}

function Lightbox({ photos, captions, index, to, onClose, onStep }) {
    const ref = useRef(null);
    const swipe = useRef({ x: 0, y: 0 });
    useFocusTrap(ref, true);
    useScrollLock(true);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') onClose();
            else if (e.key === 'ArrowRight') onStep(1);
            else if (e.key === 'ArrowLeft') onStep(-1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose, onStep]);

    const many = photos.length > 1;
    const navBtn =
        'press grid h-11 w-11 place-items-center rounded-full border border-white/20 bg-[#120e0c]/70 text-[#f6efe6] transition-colors hover:bg-white/15';

    return (
        <div
            ref={ref}
            className="fixed inset-0 z-[80] flex items-center justify-center bg-[#0b0807]/95 p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Photo ${index + 1} of ${photos.length}`}
            onClick={onClose}
            onTouchStart={(e) => {
                const t = e.touches[0];
                if (t) swipe.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
                const t = e.changedTouches?.[0];
                if (!t || !many) return;
                const dx = t.clientX - swipe.current.x;
                const dy = t.clientY - swipe.current.y;
                if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) onStep(dx < 0 ? 1 : -1);
            }}
        >
            <button
                type="button"
                onClick={onClose}
                className="press absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 grid h-11 w-11 place-items-center rounded-full border border-white/20 bg-white/10 text-[#f6efe6] hover:bg-white/20"
                aria-label="Close photo viewer"
            >
                <X size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <figure className="relative w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
                <div className="mx-auto overflow-hidden rounded-2xl border border-white/10 bg-[#120e0c]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                        key={photos[index]}
                        src={photos[index]}
                        alt={`Memory ${index + 1} with ${to}`}
                        onError={(e) => {
                            e.currentTarget.style.visibility = 'hidden';
                        }}
                        className="mx-auto max-h-[72vh] w-auto object-contain"
                    />
                </div>
                <figcaption className="prm-serif mt-3 text-center text-base italic text-[#f7dc9a]">
                    {captions[index] || `A moment with ${to}`}
                </figcaption>
                {many ? (
                    <div className="mt-3 flex items-center justify-center gap-4">
                        <button type="button" onClick={() => onStep(-1)} className={navBtn} aria-label="Previous photo">
                            <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        <p className="min-w-[4rem] text-center text-sm tabular-nums text-[#f6efe6]/60" aria-live="polite">
                            {index + 1} / {photos.length}
                        </p>
                        <button type="button" onClick={() => onStep(1)} className={navBtn} aria-label="Next photo">
                            <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                    </div>
                ) : null}
            </figure>
        </div>
    );
}

export default function MemoryAlbum({ photos = [], captions = [], to = 'You', unlocked = false, onUnlock = null, theme = 'gold' }) {
    const accent = THEME_ACCENTS[theme] || THEME_ACCENTS.gold;
    const [lightbox, setLightbox] = useState(-1);
    const safePhotos = (photos || []).filter((p) => typeof p === 'string' && p).slice(0, 12);

    const close = useCallback(() => setLightbox(-1), []);
    const step = useCallback(
        (dir) => setLightbox((i) => (i < 0 ? i : (i + dir + safePhotos.length) % safePhotos.length)),
        [safePhotos.length]
    );

    // ── LOCKED: the sealed deck (giver's preview only) ──────────────────
    if (!unlocked) {
        const teaser = safePhotos.length ? safePhotos.slice(0, 3) : [null, null, null];
        return (
            <section className="prm-act relative overflow-hidden px-5 py-16 sm:px-8 sm:py-24" aria-label="Sealed memory album">
                <div className="mx-auto max-w-4xl text-center">
                    <Reveal>
                        <p className="prm-eyebrow mb-5 justify-center">The memory album</p>
                        <h2 className="prm-serif prm-h-act mb-3">
                            {safePhotos.length ? `${safePhotos.length} ${safePhotos.length === 1 ? 'moment' : 'moments'},` : 'Their moments,'}{' '}
                            <span className="italic prm-accent">sealed inside</span>
                        </h2>
                        <p className="prm-lead mx-auto mb-10 max-w-xl">
                            Up to 12 photos become instant-film cards {to} can flip through, one by one. They stay blurred until you unlock.
                        </p>
                    </Reveal>

                    <div className="relative mb-8 flex items-center justify-center gap-3 sm:gap-6" aria-hidden="true">
                        {teaser.map((src, i) => (
                            <div key={i} className={i === 1 ? 'w-36 sm:w-44' : 'hidden w-28 sm:block sm:w-36'}>
                                <div style={{ transform: `rotate(${((i % 3) - 1) * 4}deg)` }}>
                                    <Polaroid src={src} alt="" caption="" index={i} locked />
                                </div>
                            </div>
                        ))}
                    </div>

                    {onUnlock ? (
                        <button
                            type="button"
                            onClick={onUnlock}
                            className="press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-velvet-ink/50 px-5 text-[15px] font-semibold text-velvet-ink transition-colors hover:bg-velvet-ink/10"
                        >
                            <ImagePlus size={18} strokeWidth={1.75} aria-hidden="true" />
                            {safePhotos.length ? 'Add or change photos' : 'Add photos to the album'}
                        </button>
                    ) : null}
                </div>
            </section>
        );
    }

    // ── UNLOCKED with nothing inside: stay silent ───────────────────────
    if (!safePhotos.length) return null;

    return (
        <section id="prm-album" className="prm-act relative overflow-hidden px-5 py-20 sm:px-8 sm:py-28" aria-label="Memory album">
            <Reveal className="mx-auto mb-8 max-w-4xl text-center sm:mb-12">
                <p className="prm-eyebrow mb-5 justify-center" style={{ color: accent }}>The memory album</p>
                <h2 className="prm-serif prm-h-act mb-3">
                    Moments with <span className="italic prm-accent">{to}</span>, developed in love
                </h2>
                <p className="prm-lead mx-auto max-w-xl">
                    Tap any card to hold it close. {safePhotos.length === 1 ? 'One memory' : `${safePhotos.length} memories`}, kept like this.
                </p>
            </Reveal>

            {/* Phone: snap rail with a 24px end pad · Desktop: centred deck */}
            <div
                className="no-scrollbar flex snap-x snap-mandatory gap-5 overflow-x-auto px-[15vw] pb-6 pt-3 lg:flex-wrap lg:justify-center lg:overflow-visible lg:px-4 lg:pb-0"
                style={{ scrollPaddingInline: '15vw' }}
            >
                {safePhotos.map((src, i) => (
                    <div key={`${src}-${i}`} className="w-[66vw] max-w-[250px] shrink-0 snap-center lg:w-[220px]">
                        <Polaroid src={src} alt={`Memory ${i + 1} with ${to}`} caption={captions[i] || ''} index={i} locked={false} onOpen={() => setLightbox(i)} />
                    </div>
                ))}
            </div>
            {safePhotos.length > 1 ? (
                <p className="mt-2 text-center text-sm text-[color:var(--prm-muted)] lg:hidden" aria-hidden="true">
                    Swipe for more · {safePhotos.length} photos
                </p>
            ) : null}

            {lightbox >= 0 && safePhotos[lightbox]
                ? createPortal(
                    <Lightbox photos={safePhotos} captions={captions} index={lightbox} to={to} onClose={close} onStep={step} />,
                    document.body
                )
                : null}
        </section>
    );
}
