'use client';

import { memo, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { Check, Crown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { haptic, SPRING } from '@/lib/motion';
import { FREE_THEMES, PICKER_THEMES } from '@/lib/entitlements';
import { CARD_LOOKS, LOOK_GROUPS, lookName } from '@/lib/cardLooks';
import { COUNTS } from '@/lib/pricing';
import CardPreview from '@/components/card-preview/CardPreview';
import { Price } from '@/components/ui/Price';

/**
 * The theme catalogue for the create flow (step strip, tiles, previews,
 * status lines, summaries): names, groups and VIP flags come from the shared
 * catalogue in src/lib/cardLooks.js. Ids follow PICKER_THEMES in entitlements.js.
 */
export const THEMES = CARD_LOOKS.map(({ id, name, group, vip }) => ({ id, name, group, vip }));

// What a free card shows when a VIP look is picked (entitlements.resolveActiveTheme).
export const FREE_FALLBACK_THEME = 'fun';

// Legacy ids that are still valid on old cards but are no longer offered.
const LEGACY_THEMES = { unicorn: 'princess', minimal: 'elegant' };

/** Any incoming theme id → a picker theme id ('fun' when unknown). */
export function normalizeTheme(id) {
    if (PICKER_THEMES.includes(id)) return id;
    if (LEGACY_THEMES[id]) return LEGACY_THEMES[id];
    return 'fun';
}

export function themeName(id) {
    return lookName(normalizeTheme(id));
}

export function isVipTheme(id) {
    return !!id && !FREE_THEMES.includes(normalizeTheme(id));
}

/** The look a free card goes live in for this pick. */
export function freeThemeFor(id) {
    const theme = normalizeTheme(id);
    return FREE_THEMES.includes(theme) ? theme : FREE_FALLBACK_THEME;
}

// Recommended look per relationship. Only picker themes.
export const THEME_SUGGESTION = {
    Mom: 'princess', Dad: 'elegant', Sister: 'princess', Brother: 'retro',
    'Best Friend': 'fun', Partner: 'royal', Husband: 'royal', Wife: 'royal',
    Boyfriend: 'midnight', Girlfriend: 'princess', Son: 'superhero', Daughter: 'princess',
    Grandma: 'elegant', Grandpa: 'elegant', Friend: 'fun', Colleague: 'elegant',
    Boss: 'elegant', Teacher: 'elegant',
};

/**
 * RailProgress({ railRef, className }) — the visible scroll affordance under a
 * horizontal snap rail (DESIGN.md §9). Updates a transform through a ref, so
 * scrolling never re-renders React.
 */
export function RailProgress({ railRef, className }) {
    const thumbRef = useRef(null);
    const trackRef = useRef(null);

    useEffect(() => {
        const rail = railRef?.current;
        const thumb = thumbRef.current;
        const track = trackRef.current;
        if (!rail || !thumb || !track) return undefined;
        let raf = 0;
        const update = () => {
            raf = 0;
            const total = rail.scrollWidth;
            const visible = rail.clientWidth;
            const max = Math.max(0, total - visible);
            const fraction = total > 0 ? Math.min(1, visible / total) : 1;
            track.style.opacity = max > 4 ? '1' : '0';
            thumb.style.width = `${Math.max(18, fraction * 100)}%`;
            const progress = max > 0 ? rail.scrollLeft / max : 0;
            const travel = (1 - Math.max(0.18, fraction)) / Math.max(0.18, fraction);
            thumb.style.transform = `translateX(${(progress * travel * 100).toFixed(2)}%)`;
        };
        const schedule = () => {
            if (!raf) raf = requestAnimationFrame(update);
        };
        update();
        rail.addEventListener('scroll', schedule, { passive: true });
        const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
        ro?.observe(rail);
        return () => {
            rail.removeEventListener('scroll', schedule);
            ro?.disconnect();
            if (raf) cancelAnimationFrame(raf);
        };
    }, [railRef]);

    return (
        <div ref={trackRef} aria-hidden="true" className={cn('mx-auto h-1 w-16 overflow-hidden rounded-full bg-ink/10 transition-opacity duration-160', className)}>
            <div ref={thumbRef} className="h-full rounded-full bg-ink/45" style={{ width: '30%' }} />
        </div>
    );
}

/** Move focus + selection inside a radiogroup with the arrow keys. */
export function radioArrowKeys(event, index, count, select) {
    let next = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % count;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + count) % count;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = count - 1;
    if (next === null) return;
    event.preventDefault();
    select(next);
}

// Picker order: grouped as in LOOK_GROUPS (Free, Signature, Festival, Kids).
// The look suggested for the relationship leads its own group.
function orderThemes(suggested) {
    return LOOK_GROUPS.flatMap((group) => {
        const inGroup = THEMES.filter((t) => t.group === group.id);
        return inGroup.sort((a, b) => Number(b.id === suggested) - Number(a.id === suggested));
    });
}

const GROUP_LABEL = Object.fromEntries(LOOK_GROUPS.map((g) => [g.id, g.label]));

/**
 * ThemeCarousel({ value, onChange, name, relationship, sheenId })
 *
 * Below 768px a snap rail of 132×176 tiles; from 768px a 4-column grid.
 * Looks are grouped (Free, Signature, Festival, Kids): the first tile of a
 * group carries a small group label above its card, every other tile keeps an
 * empty line of the same height, so names stay on one baseline.
 * Each tile is a role=radio button named '{Theme}, Free' / '{Theme}, VIP'
 * wrapping an aria-hidden CardPreview with their name. VIP looks stay
 * selectable; the status line under the rail says honestly what goes live.
 */
function ThemeCarousel({ value, onChange, name, relationship, sheenId }) {
    const railRef = useRef(null);
    const tileRefs = useRef({});
    const current = normalizeTheme(value);
    const suggested = relationship ? THEME_SUGGESTION[relationship] : null;
    const ordered = orderThemes(suggested);
    const selected = THEMES.find((t) => t.id === current) || THEMES[0];
    const displayName = (name || '').trim();

    // Bring a preselected look (deep link, remix, draft) into view once.
    useEffect(() => {
        const rail = railRef.current;
        const tile = tileRefs.current[current];
        if (!rail || !tile || rail.scrollWidth <= rail.clientWidth) return;
        if (tile.offsetLeft + tile.offsetWidth > rail.clientWidth) {
            rail.scrollLeft = Math.max(0, tile.offsetLeft - 16);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const pick = (theme) => {
        haptic('select');
        onChange?.(theme.id);
        const rail = railRef.current;
        const tile = tileRefs.current[theme.id];
        if (rail && tile && rail.scrollWidth > rail.clientWidth) {
            const left = tile.offsetLeft;
            const right = left + tile.offsetWidth;
            if (left < rail.scrollLeft + 8 || right > rail.scrollLeft + rail.clientWidth - 8) {
                rail.scrollTo({ left: Math.max(0, left - 16), behavior: 'smooth' });
            }
        }
    };

    return (
        <div>
            <div className="flex items-baseline justify-between gap-3">
                <span id="theme-label" className="text-[15px] font-semibold text-ink">Pick a look</span>
                <span className="text-sm text-muted">{COUNTS.freeLooks} free · {COUNTS.vipLooks} with VIP</span>
            </div>

            <div
                ref={railRef}
                role="radiogroup"
                aria-labelledby="theme-label"
                className={cn(
                    'snap-rail -mx-4 mt-3 gap-2 px-4 pb-3 pt-2',
                    'md:mx-0 md:grid md:grid-cols-4 md:gap-x-2 md:gap-y-3 md:overflow-visible md:px-0 md:pb-1 md:after:!hidden',
                )}
            >
                {ordered.map((theme, index) => {
                    const isSelected = theme.id === current;
                    const isSuggested = theme.id === suggested && !!relationship;
                    const startsGroup = index === 0 || ordered[index - 1].group !== theme.group;
                    return (
                        <button
                            key={theme.id}
                            ref={(el) => {
                                tileRefs.current[theme.id] = el;
                            }}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            aria-label={`${theme.name}, ${theme.vip ? 'VIP' : 'Free'}`}
                            tabIndex={isSelected ? 0 : -1}
                            onClick={() => pick(theme)}
                            onKeyDown={(event) => radioArrowKeys(event, index, ordered.length, (i) => {
                                pick(ordered[i]);
                                tileRefs.current[ordered[i].id]?.focus();
                            })}
                            className="snap-item group flex w-[132px] flex-col items-stretch gap-2 rounded-[18px] text-left outline-offset-4 md:w-auto"
                        >
                            <span aria-hidden="true" className="block h-4 truncate px-0.5 text-xs font-semibold uppercase leading-4 tracking-[0.12em] text-subtle">
                                {startsGroup ? GROUP_LABEL[theme.group] : null}
                            </span>
                            {/* Only the card scales (.94 → 1, press .96), so every name sits on one baseline. */}
                            <span
                                className={cn(
                                    'relative block origin-bottom rounded-[14px] transition-transform duration-240 ease-expo motion-reduce:transition-none',
                                    isSelected ? 'scale-100 group-active:scale-[.96]' : 'scale-[.94] group-active:scale-[.9]',
                                    isSelected
                                        ? theme.vip ? 'ring-2 ring-gold-400 ring-offset-2 ring-offset-paper' : 'ring-2 ring-brand-600 ring-offset-2 ring-offset-paper'
                                        : 'ring-1 ring-line',
                                    theme.vip && 'sheen-once rounded-[14px]',
                                    theme.vip && sheenId === theme.id && 'is-on',
                                )}
                            >
                                <CardPreview theme={theme.id} name={displayName || 'Ananya'} mode="cake" size="tile" variant={theme.vip ? 'paid' : 'free'} className="!w-full" />
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        'absolute left-1.5 top-1.5 z-[3] inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold leading-4',
                                        theme.vip ? 'border border-gold-600/40 bg-gold-soft text-gold-800' : 'border border-line bg-surface/90 text-muted',
                                    )}
                                >
                                    {theme.vip ? <Crown size={11} strokeWidth={2} aria-hidden="true" /> : null}
                                    {theme.vip ? 'VIP' : 'Free'}
                                </span>
                                {isSelected ? (
                                    <span aria-hidden="true" className="absolute right-1.5 top-1.5 z-[3] inline-flex h-6 w-6 items-center justify-center rounded-full bg-ink text-white">
                                        <Check size={14} strokeWidth={2.25} />
                                    </span>
                                ) : null}
                            </span>
                            <span aria-hidden="true" className="flex min-h-[36px] flex-col px-0.5">
                                <span className={cn('text-sm font-semibold leading-[18px] [text-wrap:balance]', isSelected ? 'text-ink' : 'text-ink-2')}>{theme.name}</span>
                                {isSuggested ? (
                                    <span className="mt-0.5 truncate text-xs leading-4 text-brand-700">For {relationship}</span>
                                ) : null}
                            </span>
                        </button>
                    );
                })}
            </div>
            <RailProgress railRef={railRef} className="md:hidden" />

            <div className="mt-3 flex min-h-[44px] flex-col gap-2">
                {selected.vip ? (
                    <motion.span
                        key={`vip-chip-${selected.id}`}
                        initial={{ opacity: 0, scale: 0.7 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={SPRING.celebrate}
                        className="inline-flex w-fit origin-left items-center gap-1.5 rounded-full border border-gold-600/40 bg-gold-soft px-3 py-1.5 text-sm font-semibold text-gold-800"
                    >
                        <Crown size={14} strokeWidth={1.75} aria-hidden="true" />
                        Included with VIP · <Price tier="card_vip" />
                    </motion.span>
                ) : null}
                <p aria-live="polite" className="text-sm leading-relaxed text-muted [text-wrap:pretty]">
                    {selected.vip ? (
                        <>
                            <strong className="font-semibold text-ink">{selected.name}</strong> is a VIP look. Your card goes live free in{' '}
                            {themeName(freeThemeFor(selected.id))}. {selected.name} switches on the moment you unlock VIP (<Price tier="card_vip" />).
                            We save your pick.
                        </>
                    ) : (
                        'Included free.'
                    )}
                </p>
            </div>
        </div>
    );
}

// Memoised: typing the message must not re-render ten live card previews per keystroke.
const MemoThemeCarousel = memo(ThemeCarousel);
export default MemoThemeCarousel;
export { MemoThemeCarousel as ThemeCarousel };
