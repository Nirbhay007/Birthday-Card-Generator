'use client';

import { memo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { haptic, SPRING } from '@/lib/motion';
import { radioArrowKeys } from './ThemeCarousel';

export const PRIMARY_RELATIONSHIPS = ['Mom', 'Dad', 'Best Friend', 'Partner', 'Sister', 'Brother', 'Wife', 'Husband'];
export const MORE_RELATIONSHIPS = ['Boyfriend', 'Girlfriend', 'Son', 'Daughter', 'Grandma', 'Grandpa', 'Friend', 'Colleague', 'Boss', 'Teacher'];
export const RELATIONSHIPS = [...PRIMARY_RELATIONSHIPS, ...MORE_RELATIONSHIPS];

/**
 * RelationshipPicker({ value, onChange })
 *
 * One radiogroup named 'Relationship'. Eight 44px chips, plus a '+10 more'
 * toggle (aria-expanded) that reveals the rest inline in the SAME group.
 * Auto-expands when the current value is one of the hidden ones. The ink
 * selection pill is a shared framer layoutId, so it glides between chips.
 * Tapping the selected chip again clears it (the field is optional).
 */
function RelationshipPicker({ value, onChange, describedBy }) {
    const [expandedByUser, setExpandedByUser] = useState(false);
    const refs = useRef({});
    const hiddenSelected = MORE_RELATIONSHIPS.includes(value);
    const expanded = expandedByUser || hiddenSelected;
    const visible = expanded ? RELATIONSHIPS : PRIMARY_RELATIONSHIPS;
    const focusTarget = visible.includes(value) ? value : visible[0];

    const select = (rel) => {
        haptic('select');
        onChange?.(value === rel ? '' : rel);
    };

    return (
        <div role="radiogroup" aria-label="Relationship" aria-describedby={describedBy} className="flex flex-wrap gap-2">
            {visible.map((rel, index) => {
                const checked = value === rel;
                return (
                    <button
                        key={rel}
                        ref={(el) => {
                            refs.current[rel] = el;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        tabIndex={rel === focusTarget ? 0 : -1}
                        onClick={() => select(rel)}
                        onKeyDown={(event) => radioArrowKeys(event, index, visible.length, (i) => {
                            const next = visible[i];
                            haptic('select');
                            onChange?.(next);
                            refs.current[next]?.focus();
                        })}
                        className={cn(
                            'press relative inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-[15px] font-medium',
                            'transition-colors duration-160 ease-std',
                            checked ? 'text-white' : 'border border-line-strong bg-surface text-ink fine:hover:border-ink/30',
                        )}
                    >
                        {checked ? (
                            <motion.span
                                layoutId="bgen-relationship-pill"
                                transition={SPRING.snappy}
                                aria-hidden="true"
                                className="absolute inset-0 rounded-full bg-ink"
                            />
                        ) : null}
                        {checked ? <Check size={16} strokeWidth={2.25} aria-hidden="true" className="relative" /> : null}
                        <span className="relative">{rel}</span>
                    </button>
                );
            })}
            {!hiddenSelected ? (
                <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setExpandedByUser((v) => !v)}
                    className="press inline-flex h-11 items-center gap-1 rounded-full px-3 text-[15px] font-medium text-brand-700 fine:hover:bg-brand-50"
                >
                    {expanded ? 'Fewer' : `+${MORE_RELATIONSHIPS.length} more`}
                    <ChevronDown
                        size={16}
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className={cn('transition-transform duration-240 ease-expo motion-reduce:transition-none', expanded && 'rotate-180')}
                    />
                </button>
            ) : null}
        </div>
    );
}

const MemoRelationshipPicker = memo(RelationshipPicker);
export default MemoRelationshipPicker;
export { MemoRelationshipPicker as RelationshipPicker };
