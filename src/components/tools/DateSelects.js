'use client';

import { useId } from 'react';
import { MONTH_NAMES, daysInMonth } from '@/lib/dateMaths';

const SELECT = 'h-[52px] w-full rounded-xl border border-line-strong bg-surface px-3 text-base text-ink focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20';

/**
 * DateSelects({ legend, value, onChange, showYear = true, yearOptional = false,
 *               minYear, maxYear, className })
 *
 * Day, month and year as three native selects: quicker than a date picker on
 * Android and always offers real dates. `value` is { day, month, year } as
 * strings ('' while unset); onChange gets the same shape. A day that does not
 * exist in the new month or year is clamped to the last day, the way phone
 * date pickers do. With yearOptional the year select starts with "Year
 * (optional)" and the day list allows 29 February until a year says otherwise.
 */
export default function DateSelects({
    legend,
    value,
    onChange,
    showYear = true,
    yearOptional = false,
    minYear,
    maxYear,
    className,
}) {
    const id = useId();
    const thisYear = new Date().getFullYear();
    const top = maxYear ?? thisYear;
    const bottom = minYear ?? thisYear - 120;

    const monthNum = Number(value.month) || 0;
    const yearNum = Number(value.year) || 0;
    const maxDay = monthNum ? daysInMonth(yearNum || 2000, monthNum) : 31;

    const set = (patch) => {
        const next = { ...value, ...patch };
        const m = Number(next.month) || 0;
        const y = Number(next.year) || 0;
        const limit = m ? daysInMonth(y || 2000, m) : 31;
        if (next.day && Number(next.day) > limit) next.day = String(limit);
        onChange(next);
    };

    const years = [];
    for (let y = top; y >= bottom; y -= 1) years.push(y);

    return (
        <fieldset className={className}>
            <legend className="mb-2 text-sm font-semibold text-ink">{legend}</legend>
            <div className={showYear ? 'grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)_minmax(0,1.1fr)] gap-2' : 'grid grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)] gap-2'}>
                <div>
                    <label htmlFor={`${id}-day`} className="mb-1 block text-xs font-medium text-muted">Day</label>
                    <select id={`${id}-day`} className={SELECT} value={value.day} onChange={(e) => set({ day: e.target.value })}>
                        <option value="">Day</option>
                        {Array.from({ length: maxDay }, (_, i) => i + 1).map((d) => (
                            <option key={d} value={d}>{d}</option>
                        ))}
                    </select>
                </div>
                <div>
                    <label htmlFor={`${id}-month`} className="mb-1 block text-xs font-medium text-muted">Month</label>
                    <select id={`${id}-month`} className={SELECT} value={value.month} onChange={(e) => set({ month: e.target.value })}>
                        <option value="">Month</option>
                        {MONTH_NAMES.map((name, i) => (
                            <option key={name} value={i + 1}>{name}</option>
                        ))}
                    </select>
                </div>
                {showYear ? (
                    <div>
                        <label htmlFor={`${id}-year`} className="mb-1 block text-xs font-medium text-muted">{yearOptional ? 'Year (optional)' : 'Year'}</label>
                        <select id={`${id}-year`} className={SELECT} value={value.year} onChange={(e) => set({ year: e.target.value })}>
                            <option value="">{yearOptional ? 'Skip' : 'Year'}</option>
                            {years.map((y) => (
                                <option key={y} value={y}>{y}</option>
                            ))}
                        </select>
                    </div>
                ) : null}
            </div>
        </fieldset>
    );
}

export { DateSelects };
