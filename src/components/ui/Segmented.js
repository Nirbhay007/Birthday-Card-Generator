'use client';

import { isValidElement, useRef } from 'react';
import { cn } from '@/lib/utils';

const SIZES = {
    md: { root: 'p-1', item: 'min-h-[44px] px-3 text-[15px]' },
    sm: { root: 'p-1', item: 'min-h-[36px] px-2.5 text-sm' },
};

const TONES = {
    paper: {
        root: 'bg-paper-2 border border-line',
        pill: 'bg-surface shadow-soft',
        on: 'text-ink',
        off: 'text-muted hover:text-ink',
    },
    velvet: {
        root: 'bg-velvet-2 border border-velvet-line',
        pill: 'bg-velvet-3 border border-velvet-line',
        on: 'text-velvet-ink',
        off: 'text-velvet-muted hover:text-velvet-ink',
    },
};

function renderIcon(icon) {
    if (!icon) return null;
    if (isValidElement(icon)) return icon;
    const Icon = icon;
    return <Icon size={16} strokeWidth={1.75} aria-hidden="true" />;
}

/**
 * Segmented({ options: [{ value, label, icon }], value, onChange, ariaLabel,
 *             size = 'md'|'sm', tone = 'paper'|'velvet', className })
 *
 * A radiogroup of equal-width segments with roving tabindex and arrow keys
 * (selection follows focus, like native radios). The highlight pill moves
 * with a CSS transform: no framer-motion, so it is safe on the homepage
 * first load. Never use ariaLabel 'Relationship' or 'Music' (e2e registry).
 */
export default function Segmented({ options = [], value, onChange, ariaLabel, size = 'md', tone = 'paper', className }) {
    const refs = useRef([]);
    const sz = SIZES[size] || SIZES.md;
    const t = TONES[tone] || TONES.paper;
    const count = Math.max(1, options.length);
    const index = options.findIndex((o) => o.value === value);
    const focusIndex = index === -1 ? 0 : index;

    const select = (i) => {
        const opt = options[i];
        if (!opt || opt.disabled) return;
        if (opt.value !== value) onChange?.(opt.value);
        refs.current[i]?.focus();
    };

    const onKeyDown = (event) => {
        const last = options.length - 1;
        let next = null;
        const current = refs.current.indexOf(event.currentTarget);
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = current >= last ? 0 : current + 1;
        else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = current <= 0 ? last : current - 1;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = last;
        if (next === null) return;
        event.preventDefault();
        select(next);
    };

    return (
        <div
            role="radiogroup"
            aria-label={ariaLabel}
            className={cn('relative grid rounded-full', sz.root, t.root, className)}
            style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
        >
            <span
                aria-hidden="true"
                className={cn(
                    'pointer-events-none absolute bottom-1 left-1 top-1 rounded-full',
                    'transition-[transform,opacity] duration-240 ease-expo motion-reduce:transition-none',
                    t.pill,
                    index === -1 && 'opacity-0',
                )}
                style={{
                    width: `calc((100% - 0.5rem) / ${count})`,
                    transform: `translateX(${Math.max(0, index) * 100}%)`,
                }}
            />
            {options.map((opt, i) => {
                const checked = i === index;
                return (
                    <button
                        key={String(opt.value)}
                        ref={(el) => {
                            refs.current[i] = el;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        disabled={opt.disabled}
                        tabIndex={i === focusIndex ? 0 : -1}
                        onClick={() => select(i)}
                        onKeyDown={onKeyDown}
                        className={cn(
                            'relative z-[1] inline-flex min-w-0 items-center justify-center gap-1.5 rounded-full font-semibold',
                            'transition-colors duration-160 ease-std disabled:opacity-40',
                            sz.item,
                            checked ? t.on : t.off,
                        )}
                    >
                        {renderIcon(opt.icon)}
                        <span className="truncate">{opt.label}</span>
                    </button>
                );
            })}
        </div>
    );
}

export { Segmented };
