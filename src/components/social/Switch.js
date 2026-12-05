'use client';

import { cn } from '@/lib/utils';

/**
 * Switch({ checked, onChange, labelledBy, disabled, className })
 *
 * A role="switch" with a 44 px touch target around a 48x28 track, for the
 * recipient-side party sheet. (The owner screens use upsell/ReminderToggle's
 * Switch; that file pulls in the payment code, which the party chunk must not.)
 * The label is a separate element named by `labelledBy`. The thumb moves as
 * well as the track changing colour, so the state never rests on colour alone.
 */
export default function Switch({ checked, onChange, labelledBy, disabled = false, className }) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={!!checked}
            aria-labelledby={labelledBy}
            disabled={disabled}
            onClick={() => onChange?.(!checked)}
            className={cn('relative inline-flex h-11 w-[60px] shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:opacity-50', className)}
        >
            <span className={cn('relative h-7 w-12 rounded-full transition-colors duration-160 motion-reduce:transition-none', checked ? 'bg-brand-600' : 'bg-ink/25')}>
                <span
                    className="absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow-soft transition-transform duration-160 motion-reduce:transition-none"
                    style={{ transform: `translateX(${checked ? 20 : 0}px)` }}
                />
            </span>
        </button>
    );
}
