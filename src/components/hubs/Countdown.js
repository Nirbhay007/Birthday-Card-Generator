'use client';

import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';

const DAY_MS = 86_400_000;
const LOCALE = { en: 'en-IN', hi: 'hi-IN', hinglish: 'en-IN' };

const DEFAULT_STRINGS = {
    days: '{n} days to go',
    today: 'Today',
    tomorrow: 'Tomorrow',
    expected: 'Expected date, confirmed by the moon',
};

/** Whole calendar days from today (the visitor's own date) to a YYYY-MM-DD date. */
function daysToGo(date) {
    const [y, m, d] = date.split('-').map(Number);
    const now = new Date();
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS);
}

/** Calls onChange just after each local midnight, so a tab left open rolls the count over. */
function subscribeMidnight(onChange) {
    let timer;
    const schedule = () => {
        const now = new Date();
        const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
        timer = setTimeout(() => {
            onChange();
            schedule();
        }, Math.max(1000, next - now));
    };
    schedule();
    return () => clearTimeout(timer);
}

const subscribeNothing = () => () => { };

function formatDate(date, lang) {
    try {
        return new Intl.DateTimeFormat(LOCALE[lang] || 'en-IN', {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
        }).format(new Date(`${date}T00:00:00Z`));
    } catch {
        return date;
    }
}

/**
 * Countdown({ date, label, dateText, lang = 'en', approx = false, strings, className })
 *
 * "Friday 25 December 2026" and, once the page is on the visitor's device,
 * "20 days to go". The count is computed on the client in space reserved for
 * it, so a cached page never shows a stale number and nothing shifts.
 *   date      YYYY-MM-DD
 *   label     optional name above the date ("Christmas")
 *   dateText  the date already formatted on the server (hubs pass it: no client
 *             Intl, nothing to mismatch); without it the date appears after mount
 *   approx    lunar dates: adds strings.expected
 *   strings   { days: '{n} days to go', today, tomorrow, expected } in the page's
 *             language (from i18n/ui.js on the server); English by default
 * A date in the past shows no count.
 */
export default function Countdown({ date, label, dateText, lang = 'en', approx = false, strings, className }) {
    const s = { ...DEFAULT_STRINGS, ...strings };
    const days = useSyncExternalStore(subscribeMidnight, () => daysToGo(date), () => null);
    const shownDate = useSyncExternalStore(
        subscribeNothing,
        () => dateText || formatDate(date, lang),
        () => dateText || '',
    );

    let count = '';
    if (days === 0) count = s.today;
    else if (days === 1) count = s.tomorrow;
    else if (days !== null && days > 1) count = s.days.split('{n}').join(String(days));

    return (
        <div data-countdown="" className={cn('flex flex-col gap-0.5', className)}>
            {label ? <p className="text-sm font-semibold text-ink">{label}</p> : null}
            <p className="min-h-[1.5rem] text-[15px] text-muted">
                <time dateTime={date}>{shownDate}</time>
            </p>
            <p aria-live="off" className="min-h-[2rem] font-display text-xl font-bold tabular-nums text-brand-700">
                {count || ' '}
            </p>
            {approx ? <p className="text-sm text-subtle">{s.expected}</p> : null}
        </div>
    );
}
