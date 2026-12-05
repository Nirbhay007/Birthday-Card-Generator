'use client';

import { memo, useRef } from 'react';
import { Check, Crown, Play, Plane } from 'lucide-react';
import { cn } from '@/lib/utils';
import { haptic } from '@/lib/motion';
import { PREMIERE_ENABLED } from '@/lib/pricing';
import { EDITIONS } from '@/lib/editions/catalog';
import { Price } from '@/components/ui/Price';
import PlacePicker from '@/components/editions/PlacePicker';
import { RailProgress, radioArrowKeys } from './ThemeCarousel';

/** The openings this build offers, in picker order (Premiere ones only while Premiere is on). */
export const OPENINGS = EDITIONS.filter((e) => PREMIERE_ENABLED || e.plan !== 'premiere');

/** An opening id the picker offers, else 'classic' (a stale draft or a hidden Premiere pick). */
export function offeredEdition(id) {
    return OPENINGS.some((e) => e.id === id) ? id : 'classic';
}

/** 'free' | 'vip' | 'premiere': what the opening needs. */
export function openingPlan(id) {
    return OPENINGS.find((e) => e.id === id)?.plan || 'free';
}

const PLAN_WORD = { vip: 'VIP', premiere: 'Premiere' };
const PLAN_TIER = { vip: 'card_vip', premiere: 'card_premiere' };

const gradient = (css) => ({ backgroundImage: css });

/**
 * A still of each opening, drawn in CSS so the picker fetches nothing (the real
 * posters are separate stylesheets that only cards with an opening load). Fixed
 * colours, not the look's: it shows the opening, not the look.
 */
function OpeningArt({ id }) {
    if (id === 'popup') {
        const flags = ['#e6495e', '#f2a93b', '#4fb3a5', '#7c5cd6', '#e6495e'];
        return (
            <span className="absolute inset-0 block" style={gradient('radial-gradient(120% 80% at 20% 0, #fffaf0, #f3e4c6 72%)')}>
                <span aria-hidden="true" className="absolute inset-x-[8%] top-[19%] flex justify-between">
                    {flags.map((color, i) => (
                        <span key={i} className="block h-[14px] w-[16px] [clip-path:polygon(0_0,100%_0,50%_100%)]" style={{ backgroundColor: color }} />
                    ))}
                </span>
                <span className="absolute inset-x-[14%] bottom-[22%] top-[40%] rounded-t-[40%] shadow-[0_6px_8px_-3px_rgba(80,50,15,.5)]" style={{ backgroundColor: '#e3c995' }} />
                <span className="absolute inset-x-[26%] bottom-[22%] top-[56%] rounded-t-[30%] shadow-[0_5px_7px_-3px_rgba(80,50,15,.55)]" style={{ backgroundColor: '#f3a8b6' }} />
                <span className="absolute bottom-[22%] left-1/2 top-[49%] w-[4px] -translate-x-1/2 rounded-full" style={{ backgroundColor: '#fff3c4' }} />
                <span className="absolute left-1/2 top-[45%] h-[9px] w-[7px] -translate-x-1/2 rounded-full" style={{ backgroundColor: '#f59e0b' }} />
                <span className="absolute inset-x-[18%] bottom-[9%] h-[7px] rounded-full" style={{ backgroundColor: 'rgba(120,84,40,.28)' }} />
            </span>
        );
    }
    if (id === 'foil') {
        return (
            <span className="absolute inset-0 block p-[10%]" style={gradient('radial-gradient(120% 90% at 50% 0, #2a2150, #0c0a14 75%)')}>
                <span
                    className="relative block h-full w-full overflow-hidden rounded-[9px] p-[3px]"
                    style={gradient('linear-gradient(133deg,#ff5fb4,#ffc857 22%,#6dffb0 40%,#5fd6ff 58%,#b08cff 78%,#ff5fb4)')}
                >
                    <span className="relative block h-full w-full overflow-hidden rounded-[7px]" style={gradient('radial-gradient(circle at 70% 18%, rgba(255,255,255,.55), transparent 42%), linear-gradient(160deg,#1b1730,#0c0a14)')}>
                        <span
                            className="absolute inset-x-[14%] top-[22%] h-[34%] rounded-[6px]"
                            style={gradient('linear-gradient(115deg,#fff2b0,#ffd2ec 25%,#b9f5ff 50%,#d4c2ff 75%,#fff2b0)')}
                        />
                        <span className="absolute inset-x-[22%] bottom-[24%] h-[6px] rounded-full bg-white/80" />
                        <span className="absolute inset-x-[32%] bottom-[12%] h-[4px] rounded-full bg-white/45" />
                        <span
                            className="absolute inset-0 mix-blend-overlay"
                            style={gradient('linear-gradient(115deg, transparent 30%, rgba(255,255,255,.55) 46%, transparent 62%)')}
                        />
                    </span>
                </span>
            </span>
        );
    }
    if (id === 'plane') {
        return (
            <span
                className="absolute inset-0 block p-[7px]"
                style={gradient('repeating-linear-gradient(135deg,#c8312b 0 6px,#fff8ea 6px 9px,#2f56b8 9px 15px,#fff8ea 15px 18px)')}
            >
                <span className="relative block h-full w-full overflow-hidden rounded-[6px]" style={gradient('linear-gradient(160deg,#f8f1de,#efe4c6)')}>
                    <span className="absolute inset-x-[16%] top-[34%] h-[34%] rounded-t-full border-2 border-b-0 border-dashed" style={{ borderColor: '#24305e', opacity: 0.75 }} />
                    <span className="absolute bottom-[30%] left-[11%] h-[7px] w-[7px] rounded-full" style={{ backgroundColor: '#24305e' }} />
                    <span className="absolute bottom-[30%] right-[11%] h-[7px] w-[7px] rounded-full" style={{ backgroundColor: '#c8312b' }} />
                    <Plane aria-hidden="true" size={24} strokeWidth={1.75} className="absolute left-1/2 top-[18%] -translate-x-1/2 rotate-[24deg]" style={{ color: '#24305e' }} />
                    <span className="absolute inset-x-[24%] bottom-[10%] h-[8px] rounded-full" style={{ backgroundColor: 'rgba(36,48,94,.18)' }} />
                </span>
            </span>
        );
    }
    if (id === 'stardust') {
        const stars = [
            'radial-gradient(1.5px 1.5px at 12% 14%,#fff,transparent)',
            'radial-gradient(1px 1px at 86% 10%,#ffe9a8,transparent)',
            'radial-gradient(1.2px 1.2px at 92% 48%,#fff,transparent)',
            'radial-gradient(1px 1px at 8% 60%,#cfe0ff,transparent)',
            'radial-gradient(1.3px 1.3px at 80% 90%,#fff,transparent)',
            'radial-gradient(1px 1px at 22% 92%,#ffe9a8,transparent)',
        ].join(',');
        return (
            <span className="absolute inset-0 block" style={gradient(`${stars},radial-gradient(120% 90% at 50% 22%, #232a66, #070a1a 72%)`)}>
                <span className="absolute left-1/2 top-[15%] block aspect-square w-[72%] -translate-x-1/2 rounded-full p-[2px]" style={gradient('linear-gradient(160deg,#f2d27a,#8a6a1f)')}>
                    <span
                        className="block h-full w-full rounded-full [background-size:6px_6px,100%_100%]"
                        style={gradient('radial-gradient(circle, rgba(255,226,150,.95) 0.9px, transparent 1.4px), radial-gradient(circle at 50% 38%, #3b3f8f, #05070f 82%)')}
                    />
                </span>
                <span className="absolute inset-x-[30%] bottom-[11%] h-[5px] rounded-full" style={{ backgroundColor: 'rgba(255,244,214,.55)' }} />
            </span>
        );
    }
    // classic: the Gift box
    return (
        <span className="absolute inset-0 block" style={gradient('radial-gradient(120% 90% at 50% 0, #fff4e0, #fbd9b5 72%)')}>
            <span className="absolute bottom-[16%] left-1/2 h-[40%] w-[54%] -translate-x-1/2 rounded-[6px] shadow-[0_6px_8px_-3px_rgba(120,60,10,.45)]" style={gradient('linear-gradient(180deg,#f0602f,#c64a1d)')} />
            <span className="absolute bottom-[50%] left-1/2 h-[13%] w-[62%] -translate-x-1/2 rounded-[5px]" style={gradient('linear-gradient(180deg,#ff7a45,#e0562a)')} />
            <span className="absolute bottom-[16%] left-1/2 h-[47%] w-[9%] -translate-x-1/2" style={{ backgroundColor: '#ffd36b' }} />
            <span className="absolute left-[34%] top-[26%] h-[16px] w-[20px] -rotate-[24deg] rounded-[60%_40%_60%_40%] border-2" style={{ borderColor: '#ffd36b' }} />
            <span className="absolute right-[34%] top-[26%] h-[16px] w-[20px] rotate-[24deg] rounded-[40%_60%_40%_60%] border-2" style={{ borderColor: '#ffd36b' }} />
            {['#e6495e:14:24', '#4fb3a5:82:18', '#f2a93b:76:44', '#7c5cd6:20:48'].map((spec) => {
                const [color, x, y] = spec.split(':');
                return <span key={spec} className="absolute h-[5px] w-[5px] rounded-full" style={{ backgroundColor: color, left: `${x}%`, top: `${y}%` }} />;
            })}
        </span>
    );
}

/**
 * EditionPicker({ value, onChange, onPlay, onPlayIntent, name, fromPlace, toPlace, onFromChange, onToChange })
 *
 * "How it opens", under the looks: a snap rail of tiles (a grid from 768px),
 * each a radio named '{Opening}, {Free|VIP|Premiere}' over a CSS still, with its
 * own 'Play it' button beside it (a sibling, never nested in the radio) that
 * calls onPlay(id) for the full-screen preview. A paid pick stays selectable;
 * the status line under the rail says honestly what goes live now and what
 * switches on with the plan. Paper plane reveals the two optional cities.
 * onPlayIntent() fires on hover or focus of a Play button (preload hook).
 */
function EditionPicker({ value, onChange, onPlay, onPlayIntent, name, fromPlace, toPlace, onFromChange, onToChange }) {
    const railRef = useRef(null);
    const tileRefs = useRef({});
    const current = offeredEdition(value);
    const selected = OPENINGS.find((e) => e.id === current) || OPENINGS[0];
    const who = (name || '').trim();
    const paid = selected.plan !== 'free';
    const planWord = PLAN_WORD[selected.plan];

    const pick = (opening) => {
        if (opening.id === current) return;
        haptic('select');
        onChange?.(opening.id);
        const rail = railRef.current;
        const tile = tileRefs.current[opening.id];
        if (rail && tile && rail.scrollWidth > rail.clientWidth) {
            const holder = tile.parentElement;
            const left = holder.offsetLeft;
            const right = left + holder.offsetWidth;
            if (left < rail.scrollLeft + 8 || right > rail.scrollLeft + rail.clientWidth - 8) {
                rail.scrollTo({ left: Math.max(0, left - 16), behavior: 'smooth' });
            }
        }
    };

    return (
        <div>
            <div className="flex items-baseline justify-between gap-3">
                <span id="opening-label" className="text-[15px] font-semibold text-ink">How it opens</span>
            </div>
            <p id="opening-help" className="mt-1 text-sm leading-relaxed text-muted">
                {who ? `What ${who} sees first.` : 'What they see first.'} Tap Play to watch it.
            </p>

            <div
                ref={railRef}
                role="radiogroup"
                aria-labelledby="opening-label"
                aria-describedby="opening-help"
                className="snap-rail -mx-4 mt-3 gap-2 px-4 pb-3 pt-2 md:mx-0 md:grid md:grid-cols-5 md:gap-2 md:overflow-visible md:px-0 md:pb-1 md:after:!hidden"
            >
                {OPENINGS.map((opening, index) => {
                    const isSelected = opening.id === current;
                    const isPaid = opening.plan !== 'free';
                    return (
                        <div key={opening.id} className="snap-item flex w-[132px] flex-col gap-1.5 md:w-auto">
                            <button
                                ref={(el) => {
                                    tileRefs.current[opening.id] = el;
                                }}
                                type="button"
                                role="radio"
                                aria-checked={isSelected}
                                aria-label={`${opening.name}, ${opening.tag}`}
                                tabIndex={isSelected ? 0 : -1}
                                onClick={() => pick(opening)}
                                onKeyDown={(event) => radioArrowKeys(event, index, OPENINGS.length, (i) => {
                                    pick(OPENINGS[i]);
                                    tileRefs.current[OPENINGS[i].id]?.focus();
                                })}
                                className="group flex flex-col items-stretch gap-2 rounded-[18px] text-left outline-offset-4"
                            >
                                <span
                                    className={cn(
                                        'relative block aspect-[4/5] origin-bottom overflow-hidden rounded-[14px] transition-transform duration-240 ease-expo motion-reduce:transition-none',
                                        isSelected ? 'scale-100 group-active:scale-[.96]' : 'scale-[.94] group-active:scale-[.9]',
                                        isSelected
                                            ? isPaid ? 'ring-2 ring-gold-400 ring-offset-2 ring-offset-paper' : 'ring-2 ring-brand-600 ring-offset-2 ring-offset-paper'
                                            : 'ring-1 ring-line',
                                    )}
                                >
                                    <span aria-hidden="true" className="absolute inset-0 block">
                                        <OpeningArt id={opening.id} />
                                    </span>
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            'absolute left-1.5 top-1.5 z-[3] inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold leading-4',
                                            isPaid ? 'border border-gold-600/40 bg-gold-soft text-gold-800' : 'border border-line bg-surface/90 text-muted',
                                        )}
                                    >
                                        {isPaid ? <Crown size={11} strokeWidth={2} aria-hidden="true" /> : null}
                                        {opening.tag}
                                    </span>
                                    {isSelected ? (
                                        <span aria-hidden="true" className="absolute right-1.5 top-1.5 z-[3] inline-flex h-6 w-6 items-center justify-center rounded-full bg-ink text-white">
                                            <Check size={14} strokeWidth={2.25} />
                                        </span>
                                    ) : null}
                                </span>
                                <span aria-hidden="true" className={cn('px-0.5 text-sm font-semibold leading-[18px] [text-wrap:balance]', isSelected ? 'text-ink' : 'text-ink-2')}>
                                    {opening.name}
                                </span>
                            </button>
                            <button
                                type="button"
                                onClick={() => onPlay?.(opening.id)}
                                onPointerEnter={onPlayIntent}
                                onFocus={onPlayIntent}
                                aria-label={`Play the ${opening.name} opening`}
                                className="press inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface px-3 text-sm font-semibold text-ink fine:hover:border-ink/30"
                            >
                                <Play size={14} strokeWidth={2} aria-hidden="true" className="fill-current text-brand-600" />
                                Play it
                            </button>
                        </div>
                    );
                })}
            </div>
            <RailProgress railRef={railRef} className="md:hidden" />

            <div aria-live="polite" className="mt-3 flex min-h-[44px] flex-col gap-1.5">
                <p className="text-sm leading-relaxed text-ink [text-wrap:pretty]">
                    <strong className="font-semibold">{selected.name}.</strong> {selected.line}
                </p>
                <p className="text-sm leading-relaxed text-muted [text-wrap:pretty]">
                    {paid ? (
                        <>
                            {selected.name} is a {planWord} opening. Your card goes live with the Gift box and switches to {selected.name} with{' '}
                            {planWord} (<Price tier={PLAN_TIER[selected.plan]} />). We save your pick.
                        </>
                    ) : (
                        'Included free.'
                    )}
                    {selected.note ? ` ${selected.note}` : ''}
                </p>
            </div>

            {current === 'plane' ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <PlacePicker
                        id="fromPlace"
                        label="From (your city)"
                        value={fromPlace || null}
                        onChange={onFromChange}
                        eventLabel="from"
                    />
                    <PlacePicker
                        id="toPlace"
                        label="To (their city)"
                        value={toPlace || null}
                        onChange={onToChange}
                        helper="Where it lands."
                        eventLabel="to"
                    />
                </div>
            ) : null}
        </div>
    );
}

// Memoised: typing the message must not re-render five tiles per keystroke.
const MemoEditionPicker = memo(EditionPicker);
export default MemoEditionPicker;
export { MemoEditionPicker as EditionPicker };
