'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, ChevronsLeftRight, Film, Mic, Moon, Users } from 'lucide-react';
import CardPreview from '@/components/card-preview/CardPreview';
import Segmented from '@/components/ui/Segmented';
import { useInView } from '@/hooks/useInView';
import { FREE_THEMES } from '@/lib/entitlements';
import { COUNTS, PLANS } from '@/lib/pricing';
import { cn } from '@/lib/utils';
import { trackOnce, planPath } from './useCardCheckout';

/** Display names for every look id (the create flow's names). */
export const LOOK_NAMES = {
    fun: 'Fun & Colorful',
    elegant: 'Classic Ivory',
    royal: 'Royal Gold',
    neon: 'Cyber Neon',
    midnight: 'Cosmic Galaxy',
    princess: 'Fairy Princess',
    retro: 'Retro Arcade',
    sunset: 'Sunset Luxe',
    holo: 'Holographic Dream',
    aurora: 'Arctic Aurora',
    unicorn: 'Unicorn Kids',
    minimal: 'Minimal',
};

/** A VIP look the creator picked in the create flow, or null. */
export function pickedVipLook(theme) {
    return theme && !FREE_THEMES.includes(theme) && LOOK_NAMES[theme] ? theme : null;
}

// Suggested looks when nothing was picked: Royal Gold for VIP, the midnight
// sky for the midnight surprise, a warm dusk for the whole gang.
const SUGGESTED = { vip: 'royal', premiere: 'midnight', group: 'sunset' };

/** The look the paid preview shows: their pick, else a suggestion for the plan. */
export function paidLookFor(card, plan) {
    return pickedVipLook(card?.originalTheme) || SUGGESTED[plan] || 'royal';
}

// 'card': tiny chips drawn inside a CardPreview (scaled art). 'velvet': the
// same chips as sheet chrome (12px+ text, gold hairline).
const PAID_CHIP = {
    card: 'inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[11px] font-semibold leading-none text-white',
    velvet: 'inline-flex items-center gap-1.5 rounded-full border border-gold-400/40 bg-velvet-2 px-3 py-1.5 text-xs font-semibold leading-none text-velvet-ink',
};

/**
 * The plan's extras as chips. `midnight` is false when the card's birthday is
 * today or past: the "Opens 12:00 AM" chip then gives way to the film chip,
 * so no chip promises a midnight that is gone.
 */
export function PlanOverlay({ plan, tone = 'card', midnight = true }) {
    const chip = PAID_CHIP[tone] || PAID_CHIP.card;
    const icon = tone === 'velvet' ? 13 : 11;
    const iconClass = tone === 'velvet' ? 'text-gold-300' : undefined;
    if (plan === 'premiere') {
        return (
            <>
                {midnight ? (
                    <span className={chip}><Moon size={icon} strokeWidth={1.75} aria-hidden="true" className={iconClass} />Opens 12:00 AM</span>
                ) : null}
                <span className={chip}><Mic size={icon} strokeWidth={1.75} aria-hidden="true" className={iconClass} />Your voice</span>
                {!midnight ? (
                    <span className={chip}><Film size={icon} strokeWidth={1.75} aria-hidden="true" className={iconClass} />Birthday film</span>
                ) : null}
            </>
        );
    }
    if (plan === 'group') {
        return <span className={chip}><Users size={icon} strokeWidth={1.75} aria-hidden="true" className={iconClass} />Everyone&apos;s wishes</span>;
    }
    return null;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * BeforeAfterCard({ card, plan = 'vip', currentPlan = 'free', midnight = true })
 *
 * Their own card twice: the free variant (what goes live today) and the paid
 * variant in their picked look (or the suggested look for `plan`), split by a
 * draggable divider. Compositor-only: the clip wrapper moves with translateX
 * and its child counter-translates; no width, clip-path or layout animation.
 *
 * The Segmented control ("Free today | With your picks") is the keyboard and
 * screen-reader control, and the only control under reduced motion (where the
 * two cards simply swap). vip_compare_view fires once at 50% visible.
 */
export default function BeforeAfterCard({ card, plan = 'vip', currentPlan = 'free', midnight = true }) {
    const reduce = useReducedMotion();
    const rootRef = useRef(null);
    const stageRef = useRef(null);
    const clipRef = useRef(null);
    const innerRef = useRef(null);
    const handleRef = useRef(null);
    const pRef = useRef(0.5);
    const dragRef = useRef(null);
    const nudgedRef = useRef(false);
    const [view, setView] = useState(reduce ? 'paid' : null);
    const inView = useInView(rootRef, { threshold: 0.5 });

    // A paid card compares against itself as it is today (same look, crown on);
    // a free card against the free variant that is live right now.
    const isPaid = currentPlan && currentPlan !== 'free';
    const beforeVariant = isPaid ? 'paid' : 'free';
    const beforeLook = isPaid ? (card.originalTheme || 'royal') : card.originalTheme;
    const paidLook = isPaid ? beforeLook : paidLookFor(card, plan);
    const picked = !isPaid && !!pickedVipLook(card.originalTheme);
    const ribbon = plan === 'vip' ? 'vip' : plan === 'premiere' ? 'premiere' : null;
    const planName = PLANS[plan]?.name || 'VIP';
    const beforeLabel = isPaid ? 'Your card today' : 'Free today';
    const segmentLabel = picked ? 'With your picks' : `With ${planName}`;
    const photos = card.photos || [];

    const apply = useCallback((p, animate) => {
        const stage = stageRef.current;
        if (!stage) return;
        pRef.current = clamp01(p);
        const x = Math.round(pRef.current * stage.offsetWidth);
        const transition = animate ? 'transform 520ms var(--ease-out)' : 'none';
        const set = (el, value) => {
            if (!el) return;
            el.style.transition = transition;
            el.style.transform = `translate3d(${value}px,0,0)`;
        };
        set(clipRef.current, x);
        set(innerRef.current, -x);
        set(handleRef.current, x);
    }, []);

    // Keep the divider in place across resizes / rotation.
    useEffect(() => {
        if (reduce) return undefined;
        apply(pRef.current, false);
        const stage = stageRef.current;
        if (!stage || typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(() => apply(pRef.current, false));
        ro.observe(stage);
        return () => ro.disconnect();
    }, [apply, reduce]);

    // Seen at 50%: record once and give a one-time nudge that says "drag me".
    useEffect(() => {
        if (!inView) return undefined;
        trackOnce('vip_compare_view', { path: planPath(plan) });
        if (reduce || nudgedRef.current) return undefined;
        nudgedRef.current = true;
        const t1 = setTimeout(() => apply(0.32, true), 250);
        const t2 = setTimeout(() => { if (!dragRef.current) apply(0.5, true); }, 900);
        return () => { clearTimeout(t1); clearTimeout(t2); };
    }, [inView, reduce, apply, plan]);

    const fromEvent = (event) => {
        const rect = stageRef.current?.getBoundingClientRect();
        if (!rect || !rect.width) return pRef.current;
        return clamp01((event.clientX - rect.left) / rect.width);
    };

    const onPointerDown = (event) => {
        if (reduce || (event.pointerType === 'mouse' && event.button !== 0)) return;
        dragRef.current = { id: event.pointerId, raf: 0 };
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { }
        apply(fromEvent(event), true);
    };
    const onPointerMove = (event) => {
        const drag = dragRef.current;
        if (!drag || drag.id !== event.pointerId) return;
        const p = fromEvent(event);
        if (drag.raf) cancelAnimationFrame(drag.raf);
        drag.raf = requestAnimationFrame(() => apply(p, false));
    };
    const onPointerEnd = (event) => {
        const drag = dragRef.current;
        if (!drag || drag.id !== event.pointerId) return;
        if (drag.raf) cancelAnimationFrame(drag.raf);
        dragRef.current = null;
        const p = pRef.current;
        setView(p <= 0.12 ? 'paid' : p >= 0.88 ? 'free' : null);
    };

    const onSegment = (value) => {
        setView(value);
        if (!reduce) apply(value === 'paid' ? 0 : 1, true);
    };

    // side: 'free' = before (today), 'paid' = after (with the plan).
    const preview = (side) => {
        const after = side === 'paid';
        const variant = after ? 'paid' : beforeVariant;
        const chips = after && (plan === 'premiere' || plan === 'group');
        return (
            <CardPreview
                theme={after ? paidLook : beforeLook}
                variant={variant}
                size="md"
                name={card.recipientName}
                // The plan chips sit where the "With love" line goes; drop the
                // line on that side so they never print over each other.
                sender={chips ? '' : card.senderName}
                message={card.message}
                age={card.age}
                photos={photos}
                lockedCount={variant === 'free' ? card.lockedPhotosCount : 0}
                ribbon={after ? ribbon : null}
                crown={variant === 'paid'}
                overlay={chips ? <PlanOverlay plan={plan} midnight={midnight} /> : undefined}
            />
        );
    };

    const freeChip = (
        <span className="pointer-events-none absolute bottom-2.5 left-2.5 z-[1] rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold leading-none text-white">
            {beforeLabel}
        </span>
    );

    return (
        <div ref={rootRef} className="flex flex-col items-center gap-4">
            <Segmented
                tone="velvet"
                size="md"
                ariaLabel="Compare the free card with the upgrade"
                value={reduce ? (view || 'paid') : view}
                onChange={onSegment}
                options={[
                    { value: 'free', label: beforeLabel },
                    { value: 'paid', label: segmentLabel },
                ]}
                className="w-full max-w-[320px]"
            />

            {reduce ? (
                <div className="relative w-[240px] overflow-hidden rounded-[20px]" aria-hidden="true">
                    {view === 'free' ? freeChip : null}
                    {preview(view === 'free' ? 'free' : 'paid')}
                </div>
            ) : (
                <div
                    className="relative w-[240px] cursor-ew-resize touch-pan-y select-none"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerEnd}
                    onPointerCancel={onPointerEnd}
                    aria-hidden="true"
                >
                    <div ref={stageRef} className="relative overflow-hidden rounded-[20px]">
                        {preview('free')}
                        <div ref={clipRef} className="absolute inset-0 z-[2] overflow-hidden" style={{ transform: 'translate3d(120px,0,0)' }}>
                            <div ref={innerRef} className="absolute inset-0" style={{ transform: 'translate3d(-120px,0,0)' }}>
                                {preview('paid')}
                            </div>
                        </div>
                    </div>
                    <div
                        ref={handleRef}
                        className="pointer-events-none absolute inset-y-0 left-0 z-[4] w-0"
                        style={{ transform: 'translate3d(120px,0,0)' }}
                    >
                        <span className="absolute inset-y-0 -left-px w-0.5 bg-gold-300 shadow-[0_0_0_1px_rgba(18,14,12,.35)]" />
                        <span className="absolute left-0 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-gold-300 bg-velvet-ink text-ink shadow-lift">
                            <ChevronsLeftRight size={18} strokeWidth={1.75} />
                        </span>
                    </div>
                </div>
            )}

            {!reduce ? (
                <div className="-mt-1 flex w-[240px] items-center justify-between text-xs font-semibold text-velvet-muted" aria-hidden="true">
                    <span className="inline-flex items-center gap-1"><ChevronLeft size={14} strokeWidth={1.75} />{beforeLabel}</span>
                    <span className="inline-flex items-center gap-1 text-gold-300">{segmentLabel}<ChevronRight size={14} strokeWidth={1.75} /></span>
                </div>
            ) : null}

            <p className={cn('max-w-[320px] text-center text-sm leading-snug text-velvet-muted text-pretty')}>
                {isPaid
                    ? `Your ${LOOK_NAMES[paidLook] || 'current'} look stays. ${planName} adds ${plan === 'group' ? 'a wishes wall the whole gang can sign' : midnight ? 'the midnight opening, your voice and a film' : 'your voice, a film and a secret gift'}.`
                    : picked
                        ? `${LOOK_NAMES[paidLook]} is the look you picked. It switches on the moment you unlock.`
                        : `${LOOK_NAMES[paidLook]} shown as an example. Pick any of the ${COUNTS.looks} looks after you unlock.`}
                {!reduce ? <span className="sr-only"> Use the switch above to compare.</span> : null}
            </p>
        </div>
    );
}

export { BeforeAfterCard };
