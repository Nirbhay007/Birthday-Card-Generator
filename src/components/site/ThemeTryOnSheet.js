'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import Price from '@/components/ui/Price';
import CardPreview from '@/components/card-preview/CardPreview';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { DUR, EASE } from '@/lib/motion';
import { scrollToCreate, writePrefill } from '@/lib/prefill';
import { LOOK_GROUPS } from '@/lib/cardLooks';
import { LookBadge } from './ThemesRail';

const GROUP_LABEL = Object.fromEntries(LOOK_GROUPS.map((g) => [g.id, g.label]));

/**
 * ThemeTryOnSheet({ open, index, looks, name, typedName, onIndex, onClose })
 *
 * Loaded with next/dynamic on the first tile tap (framer-motion is allowed
 * here). A full-height CardPreview of one look with their name; swipe, the
 * arrow buttons, the arrow keys or the swatches move between looks.
 * "Use this look" writes the prefill (theme, plus the typed name if any),
 * closes the sheet and scrolls to #create.
 */
export default function ThemeTryOnSheet({ open, index = 0, looks, name, typedName = '', onIndex, onClose }) {
    const titleId = useId();
    const reduce = useReducedMotion();
    const [dir, setDir] = useState(1);
    const swipe = useRef(null);
    const swatchesRef = useRef(null);
    const count = looks.length;
    const look = looks[Math.min(Math.max(0, index), count - 1)];

    // Keep the current look's swatch in view (opening on look 10, or
    // swiping/arrowing past the visible swatches). Horizontal only.
    useEffect(() => {
        if (!open) return undefined;
        const raf = window.requestAnimationFrame(() => {
            const list = swatchesRef.current;
            const item = list?.children?.[index];
            if (!list || !item) return;
            const lr = list.getBoundingClientRect();
            const ir = item.getBoundingClientRect();
            const left = list.scrollLeft + (ir.left - lr.left) - (lr.width - ir.width) / 2;
            list.scrollTo({ left: Math.max(0, left), behavior: reduce ? 'auto' : 'smooth' });
        });
        return () => window.cancelAnimationFrame(raf);
    }, [open, index, reduce]);

    const go = (delta) => {
        setDir(delta < 0 ? -1 : 1);
        onIndex?.((index + delta + count) % count);
    };

    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => {
            if (e.defaultPrevented) return;
            const tag = e.target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA') return;
            if (e.key === 'ArrowRight') { e.preventDefault(); setDir(1); onIndex?.((index + 1) % count); }
            if (e.key === 'ArrowLeft') { e.preventDefault(); setDir(-1); onIndex?.((index - 1 + count) % count); }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open, index, count, onIndex]);

    const onPointerDown = (e) => {
        swipe.current = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e) => {
        const s = swipe.current;
        swipe.current = null;
        if (!s) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.2) go(dx < 0 ? 1 : -1);
    };

    const applyLook = () => {
        writePrefill({
            theme: look.id,
            source: 'tryon',
            ...(typedName ? { recipientName: typedName } : {}),
        });
        track('theme_tryon_use', { path: `/#themes#${look.id}` });
        onClose?.();
        // Let the sheet release the scroll lock before scrolling.
        window.setTimeout(() => scrollToCreate(), 60);
    };

    const enter = reduce
        ? { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: 0.12 } } }
        : {
            initial: { opacity: 0, x: 28 * dir, scale: 0.98 },
            animate: { opacity: 1, x: 0, scale: 1, transition: { duration: DUR.step, ease: EASE.out } },
        };

    return (
        <Sheet
            open={open}
            onClose={onClose}
            labelledBy={titleId}
            size="md"
            closeLabel="Dismiss"
            className="h-[85dvh]"
            footer={(
                <div className="flex flex-col gap-3">
                    <p className="min-h-[2.5rem] text-sm leading-snug text-muted text-pretty" aria-live="polite">
                        {look.free ? (
                            <>Free look · included on every card, paid or not.</>
                        ) : (
                            <>VIP look · switches on with VIP <Price tier="card_vip" />. Preview it free while you create.</>
                        )}
                    </p>
                    <Button size="lg" fullWidth onClick={applyLook}>Use this look</Button>
                </div>
            )}
        >
            <div className="flex h-full min-h-[360px] flex-col">
                <div className="flex items-center gap-3 pr-12">
                    <h2 id={titleId} className="font-display text-display-m text-ink">{look.name}</h2>
                    <LookBadge free={look.free} />
                </div>
                <p className="mt-1 text-sm text-subtle tabular-nums">
                    {GROUP_LABEL[look.group] ? `${GROUP_LABEL[look.group]} · ` : ''}Look {index + 1} of {count}
                </p>

                <div className="relative mt-3 flex min-h-0 flex-1 items-center justify-center">
                    <button
                        type="button"
                        onClick={() => go(-1)}
                        aria-label="Previous look"
                        className="press absolute left-0 top-1/2 z-[1] inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-surface text-ink shadow-soft hover:bg-paper-2"
                    >
                        <ChevronLeft size={20} strokeWidth={1.75} aria-hidden="true" />
                    </button>

                    <div
                        className="flex h-full w-full touch-pan-y select-none items-center justify-center"
                        onPointerDown={onPointerDown}
                        onPointerUp={onPointerUp}
                        onPointerCancel={() => { swipe.current = null; }}
                    >
                        <motion.div
                            key={look.id}
                            {...enter}
                            className="mx-auto"
                            style={{ width: 'min(100%, 300px, calc((85dvh - 330px) * 0.6))' }}
                        >
                            <CardPreview
                                theme={look.id}
                                variant="paid"
                                mode="full"
                                size="lg"
                                name={name}
                                sender="Ravi"
                                message="Here’s to the year you deserve. Make a wish."
                            />
                        </motion.div>
                    </div>

                    <button
                        type="button"
                        onClick={() => go(1)}
                        aria-label="Next look"
                        className="press absolute right-0 top-1/2 z-[1] inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-line-strong bg-surface text-ink shadow-soft hover:bg-paper-2"
                    >
                        <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                </div>

                <ul ref={swatchesRef} className="no-scrollbar -mx-1 mt-4 flex shrink-0 gap-1.5 overflow-x-auto px-1 py-1" aria-label="All looks">
                    {looks.map((l, i) => (
                        <li key={l.id} className="shrink-0">
                            <button
                                type="button"
                                aria-label={`Show ${l.name}`}
                                aria-pressed={i === index}
                                onClick={() => { setDir(i < index ? -1 : 1); onIndex?.(i); }}
                                className={cn(
                                    'press flex h-11 w-11 items-center justify-center rounded-[14px] border-2 transition-colors duration-160',
                                    i === index ? 'border-brand-600' : 'border-transparent hover:border-line-strong',
                                )}
                            >
                                <CardPreview theme={l.id} variant="paid" size="thumb" name={name} />
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
        </Sheet>
    );
}

export { ThemeTryOnSheet };
