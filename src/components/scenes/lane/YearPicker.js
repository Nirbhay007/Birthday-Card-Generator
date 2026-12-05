'use client';

import { useId, useState } from 'react';
import { cn } from '@/lib/utils';

const MIN_YEAR = 1900;

const chip = 'press inline-flex h-11 min-w-[44px] items-center justify-center rounded-full border px-3 text-[15px] font-semibold tabular-nums';
const chipIdle = 'border-line-strong bg-surface text-ink fine:hover:border-brand-600/50';
const chipOn = 'border-brand-600 bg-brand-50 text-brand-700';

const decadeOf = (year) => Math.floor(year / 10) * 10;

/**
 * YearPicker({ value, onChange, minYear = 1900, maxYear = this year, hintYear, label = 'Year taken' })
 *
 * Two taps instead of scrolling a 125-year list: a decade chip, then a year in
 * it. `value` is an integer year or null; onChange(year | null). The decade of
 * the value (else of hintYear, a guess such as the middle of their life) is
 * open already, so a likely year is one tap. 'No year' clears.
 */
export default function YearPicker({ value = null, onChange, minYear = MIN_YEAR, maxYear = new Date().getFullYear(), hintYear = null, label = 'Year taken' }) {
    const groupId = useId();
    const [decade, setDecade] = useState(() => {
        const start = Number.isInteger(value) ? value : hintYear;
        return Number.isInteger(start) ? decadeOf(Math.min(maxYear, Math.max(minYear, start))) : null;
    });

    const decades = [];
    for (let d = decadeOf(maxYear); d >= decadeOf(minYear); d -= 10) decades.push(d);
    const years = [];
    if (decade !== null) {
        for (let y = Math.max(decade, minYear); y <= Math.min(decade + 9, maxYear); y += 1) years.push(y);
    }

    return (
        <div role="group" aria-labelledby={groupId} className="flex flex-col gap-3">
            <p id={groupId} className="text-sm font-semibold text-ink">{label}</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Decade">
                {decades.map((d) => (
                    <button
                        key={d}
                        type="button"
                        aria-pressed={decade === d}
                        onClick={() => setDecade(d)}
                        className={cn(chip, decade === d ? chipOn : chipIdle)}
                    >
                        {d}s
                    </button>
                ))}
            </div>
            {decade !== null ? (
                <div className="grid grid-cols-5 gap-2" role="group" aria-label={`Years in the ${decade}s`}>
                    {years.map((y) => (
                        <button
                            key={y}
                            type="button"
                            aria-pressed={value === y}
                            onClick={() => onChange?.(y)}
                            className={cn(chip, 'px-0', value === y ? 'border-brand-600 bg-brand-600 text-white' : chipIdle)}
                        >
                            {y}
                        </button>
                    ))}
                </div>
            ) : (
                <p className="text-sm text-muted">Pick a decade, then the year.</p>
            )}
            {value !== null && value !== undefined ? (
                <button
                    type="button"
                    onClick={() => onChange?.(null)}
                    className="press inline-flex min-h-[44px] items-center self-start rounded-full px-1 text-sm font-semibold text-brand-700 underline decoration-brand-700/30 underline-offset-4 fine:hover:decoration-brand-700"
                >
                    No year for this photo
                </button>
            ) : null}
        </div>
    );
}

export { YearPicker };
