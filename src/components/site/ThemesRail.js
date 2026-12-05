'use client';

import { useCallback, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import CardPreview from '@/components/card-preview/CardPreview';
import Price from '@/components/ui/Price';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { CARD_LOOKS, LOOK_GROUPS } from '@/lib/cardLooks';
import { COUNTS } from '@/lib/pricing';
import { useDisplayName, useHeroName } from './HeroNameForm';
import styles from '@/app/page.module.css';

// The try-on sheet (and framer-motion with it) loads on the first tap only.
const loadSheet = () => import('./ThemeTryOnSheet');
const ThemeTryOnSheet = dynamic(loadSheet, { ssr: false });

// Names, groups and the free/VIP split come from the shared catalogue
// (src/lib/cardLooks.js), so this rail and the create flow's look picker
// always agree.
export const LOOKS = CARD_LOOKS.map(({ id, name, group, vip }) => ({ id, name, group, free: !vip }));
const GROUP_LABEL = Object.fromEntries(LOOK_GROUPS.map((g) => [g.id, g.label]));

export function LookBadge({ free, className }) {
    if (free) {
        return (
            <span className={cn('inline-flex h-6 items-center rounded-full bg-brand-50 px-2 text-xs font-semibold text-brand-700', className)}>
                Free
            </span>
        );
    }
    return (
        <span className={cn('inline-flex h-6 items-center gap-1 rounded-full border border-gold-600/40 bg-gold-soft px-2 text-xs font-semibold text-gold-800', className)}>
            <Lock size={11} strokeWidth={2} aria-hidden="true" />
            VIP · <Price tier="card_vip" />
        </span>
    );
}

/**
 * #themes: every picker look (COUNTS.looks) as a horizontal snap rail of real
 * CardPreviews painted with the hero name, with a small group label (Free,
 * Signature, Festival, Kids) over the first tile of each group. Tapping a
 * tile opens the try-on sheet (lazy). CSS-only extras inside @supports, off under reduced motion:
 * scroll-progress dots (scroll-timeline) and a gentle coverflow on phones
 * (animation-timeline: view(inline)).
 */
export default function ThemesRail() {
    const name = useDisplayName();
    const typed = useHeroName();
    const railRef = useRef(null);
    const warmed = useRef(false);
    const [sheet, setSheet] = useState({ requested: false, open: false, index: 0 });

    const warm = useCallback(() => {
        if (warmed.current) return;
        warmed.current = true;
        loadSheet().catch(() => { warmed.current = false; });
    }, []);

    const openLook = (index) => {
        const look = LOOKS[index];
        track('theme_tile_click', { path: `/#themes#${look.id}` });
        setSheet({ requested: true, open: true, index });
    };

    const nudge = (dir) => {
        const rail = railRef.current;
        if (!rail) return;
        rail.scrollBy({ left: dir * Math.max(200, rail.clientWidth * 0.7), behavior: 'smooth' });
    };

    return (
        <section id="themes" aria-labelledby="themes-title" className="scroll-mt-20 max-md:scroll-mt-0 py-16 lg:py-24">
            <div className="mx-auto flex max-w-6xl items-end justify-between gap-6 px-4 sm:px-6">
                <div className="max-w-2xl">
                    <h2 id="themes-title" className="font-display text-display-l text-balance text-ink">
                        Pick a look. See it with their name.
                    </h2>
                    <p className="mt-4 max-w-xl text-body-l text-muted text-pretty">
                        {typed ? `Every look below is painted with ${typed}’s name.` : 'Type a name above and every look repaints itself.'}{' '}
                        {COUNTS.freeLooks} are free; {COUNTS.vipLooks} more come with VIP.
                    </p>
                </div>
                <div className="hidden shrink-0 gap-2 lg:flex">
                    <button
                        type="button"
                        onClick={() => nudge(-1)}
                        aria-label="Scroll looks back"
                        className="press inline-flex h-11 w-11 items-center justify-center rounded-full border border-line-strong bg-surface text-ink transition-colors duration-160 hover:bg-paper-2"
                    >
                        <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <button
                        type="button"
                        onClick={() => nudge(1)}
                        aria-label="Scroll looks forward"
                        className="press inline-flex h-11 w-11 items-center justify-center rounded-full border border-line-strong bg-surface text-ink transition-colors duration-160 hover:bg-paper-2"
                    >
                        <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                </div>
            </div>

            <div className={styles.railScope}>
                <ul
                    ref={railRef}
                    aria-label="Card looks"
                    className={cn('snap-rail mt-8 pb-3 pt-2 lg:mt-10', styles.rail)}
                    onPointerEnter={warm}
                    onTouchStart={warm}
                    onFocus={warm}
                >
                    {LOOKS.map((look, i) => (
                        <li key={look.id} className={cn('snap-item', styles.tile)}>
                            {/* Group label on the first tile of a group; the others keep an empty line of the same height. */}
                            <span aria-hidden="true" className="mb-1 block h-4 truncate px-1 text-xs font-semibold uppercase leading-4 tracking-[0.12em] text-subtle">
                                {i === 0 || LOOKS[i - 1].group !== look.group ? GROUP_LABEL[look.group] : null}
                            </span>
                            <button
                                type="button"
                                aria-label={`Try ${look.name}`}
                                onClick={() => openLook(i)}
                                className={cn('press group block w-[156px] rounded-[20px] text-left', styles.tileButton)}
                            >
                                <span className="hover-lift block rounded-[20px] border border-line bg-surface p-3 shadow-soft">
                                    <CardPreview theme={look.id} variant="paid" mode="full" size="tile" name={name} />
                                </span>
                                <span className="mt-3 block px-1">
                                    <span className="block truncate text-[15px] font-semibold text-ink">{look.name}</span>
                                    <LookBadge free={look.free} className="mt-1.5" />
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>

                <div className="mx-auto max-w-6xl px-4 sm:px-6">
                    <div className={styles.railDots} style={{ '--n': LOOKS.length }} aria-hidden="true">
                        {LOOKS.map((look) => <span key={look.id} className={styles.railDot} />)}
                        <span className={styles.railThumb} />
                    </div>
                    <p className={cn('text-sm text-subtle lg:hidden', styles.railHint)}>Swipe for all {LOOKS.length} looks</p>
                </div>
            </div>

            {sheet.requested ? (
                <ThemeTryOnSheet
                    open={sheet.open}
                    index={sheet.index}
                    looks={LOOKS}
                    name={name}
                    typedName={typed}
                    onIndex={(index) => setSheet((s) => ({ ...s, index }))}
                    onClose={() => setSheet((s) => ({ ...s, open: false }))}
                />
            ) : null}
        </section>
    );
}

export { ThemesRail };
