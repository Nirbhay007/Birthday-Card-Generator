'use client';

import { useEffect, useRef } from 'react';
import { motion, useAnimate, useReducedMotion } from 'framer-motion';
import { Crown, Eye } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SPRING } from '@/lib/motion';
import CardPreview from '@/components/card-preview/CardPreview';
import { isVipTheme, themeName } from './ThemeCarousel';

export const STEP_TITLES = { 1: 'Who’s it for?', 2: 'Words & look', 3: 'Photos & send' };

/**
 * StepRibbon({ step, className }) — the Ribbon motif as step progress: three
 * 3px vermilion segments that fill with scaleX on SPRING.snappy.
 */
export function StepRibbon({ step, className }) {
    const reduce = useReducedMotion();
    return (
        <div className={cn('grid grid-cols-3 gap-1', className)} aria-hidden="true">
            {[1, 2, 3].map((n) => (
                <span key={n} className="relative block h-[3px] overflow-hidden rounded-full bg-ink/[0.08]">
                    <motion.span
                        className="absolute inset-0 origin-left rounded-full bg-brand-600"
                        initial={false}
                        animate={{ scaleX: step >= n ? 1 : 0 }}
                        transition={reduce ? { duration: 0 } : SPRING.snappy}
                    />
                </span>
            ))}
        </div>
    );
}

/**
 * StepStrip({ step, name, theme, photosCount, onPreview })
 *
 * Phones and tablets only (hidden from lg). Sticky under SiteNav (top-16,
 * z-40), 56px, solid paper (no blur, no text ghosting through it). A live
 * 40×40 thumbnail of their card,
 * 'For {name} · {look}', the step, a Preview button and the step ribbon.
 * The thumbnail pulses when the name, look or photos change.
 */
export default function StepStrip({ step, name, theme, photosCount, onPreview, className }) {
    const reduce = useReducedMotion();
    const [scope, animate] = useAnimate();
    const trimmed = (name || '').trim();
    const signature = `${trimmed}|${theme}|${photosCount}`;
    const lastSignature = useRef(signature);

    // Debounced so typing a name pulses once, after the last keystroke.
    useEffect(() => {
        if (signature === lastSignature.current) return undefined;
        lastSignature.current = signature;
        if (reduce || !scope.current) return undefined;
        const t = setTimeout(() => {
            if (!scope.current) return;
            animate(scope.current, { scale: [1, 1.08, 1] }, { duration: 0.4, ease: [0.16, 1, 0.3, 1] });
        }, 280);
        return () => clearTimeout(t);
    }, [signature, reduce, animate, scope]);

    const look = themeName(theme);
    const vip = isVipTheme(theme);
    const label = trimmed ? `For ${trimmed} · ${look}` : look;

    return (
        <div
            data-step-strip=""
            className={cn(
                'sticky top-16 z-40 mx-[calc(50%-50vw)] border-b border-line bg-paper lg:hidden',
                className,
            )}
        >
            <div className="mx-auto flex h-14 max-w-xl items-center gap-3 px-4">
                <span ref={scope} className="relative inline-flex shrink-0">
                    <CardPreview theme={theme} variant={vip ? 'paid' : 'free'} name={trimmed || 'A'} size="thumb" />
                    {vip ? (
                        <span aria-hidden="true" className="absolute -right-1 -top-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-gold-600/40 bg-gold-soft text-gold-800">
                            <Crown size={10} strokeWidth={2} />
                        </span>
                    ) : null}
                </span>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold leading-5 text-ink">
                        {label}
                        {vip ? <span className="sr-only"> (VIP look)</span> : null}
                    </p>
                    <p className="truncate text-xs leading-4 text-muted">
                        Step {step} of 3 · {STEP_TITLES[step]}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onPreview}
                    className="press -mr-1 inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-brand-700 fine:hover:bg-brand-50"
                >
                    <Eye size={18} strokeWidth={1.75} aria-hidden="true" />
                    Preview
                </button>
            </div>
            <StepRibbon step={step} className="absolute inset-x-0 -bottom-px mx-auto max-w-xl px-4" />
        </div>
    );
}

export { StepStrip };
