'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
    WEEKDAY_NAMES, ageOn, compareDates, formatIsoDate, formatLongDate, isValidDate, localDate,
    nextBirthday, ordinal, tenThousandthDay, totalsOn, weekdayOf,
} from '@/lib/dateMaths';
import { zodiacOf } from '@/lib/zodiac';
import { track } from '@/lib/track';
import DateSelects from './DateSelects';
import ToolCta from './ToolCta';

const ShareResultImage = dynamic(() => import('./ShareResultImage'), {
    ssr: false,
    loading: () => <div className="h-[48px]" aria-hidden="true" />,
});

const EMPTY = { day: '', month: '', year: '' };
const SESSION_KEY = 'bgen-tool-age';
const grouped = (n) => n.toLocaleString('en-IN');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function toDate(v) {
    if (!v.day || !v.month || !v.year) return null;
    const date = { year: Number(v.year), month: Number(v.month), day: Number(v.day) };
    return isValidDate(date) ? date : null;
}

function agePhrase({ years, months, days }) {
    if (!years && !months && !days) return 'Born today';
    return [plural(years, 'year'), plural(months, 'month'), plural(days, 'day')].join(', ');
}

function inDays(n) {
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    return `in ${grouped(n)} days`;
}

function Fact({ label, children }) {
    return (
        <div className="border-t border-line pt-3">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="mt-0.5 text-base font-semibold leading-snug text-ink">{children}</dd>
        </div>
    );
}

/**
 * AgeCalculator({ agePages = [] })
 *
 * One island: date of birth (three native selects) and an optional "age as
 * on" date → exact age, totals, weekday born, next birthday, sun sign and the
 * 10,000th day. Everything runs on the device; no date is stored, put in a
 * URL or sent in an event (tool_result carries only the tool name, once per
 * session). `agePages` is the list of ages that have a /ages/{n} page.
 */
export default function AgeCalculator({ agePages = [] }) {
    const [birth, setBirth] = useState(EMPTY);
    const [custom, setCustom] = useState(false);
    const [asOn, setAsOn] = useState(EMPTY);

    const onToggleCustom = (e) => {
        const on = e.target.checked;
        setCustom(on);
        if (on && !asOn.year) {
            const t = localDate();
            setAsOn({ day: String(t.day), month: String(t.month), year: String(t.year) });
        }
    };

    const result = useMemo(() => {
        const b = toDate(birth);
        if (!b) return { status: 'empty' };
        const today = localDate();
        const target = custom ? toDate(asOn) : today;
        if (!target) return { status: 'pick-date' };
        if (compareDates(b, today) > 0) return { status: 'future' };
        if (compareDates(target, b) < 0) return { status: 'before' };
        return {
            status: 'ok',
            b,
            today,
            target,
            age: ageOn(b, target),
            totals: totalsOn(b, target),
            next: nextBirthday(b, today),
            sign: zodiacOf(b.month, b.day),
            tenK: tenThousandthDay(b, today),
        };
    }, [birth, asOn, custom]);

    const ok = result.status === 'ok';
    useEffect(() => {
        if (!ok) return;
        try {
            if (window.sessionStorage.getItem(SESSION_KEY)) return;
            window.sessionStorage.setItem(SESSION_KEY, '1');
        } catch { }
        track('tool_result', { label: 'age' });
    }, [ok]);

    const message = {
        empty: 'Choose a day, month and year of birth to see the result.',
        'pick-date': 'Choose the full date to count the age on.',
        future: 'That date of birth is in the future. Check the year.',
        before: 'The date to count the age on is before the date of birth.',
    }[result.status];

    let announce = result.status === 'future' || result.status === 'before' ? message : '';
    let body = <p className="text-[15px] leading-relaxed text-muted">{message}</p>;
    if (ok) {
        const { age, totals, next, sign, tenK, b, target } = result;
        const phrase = agePhrase(age);
        const turning = next.turning;
        const hasPage = agePages.includes(turning);
        announce = `${custom ? `Age on ${formatLongDate(target, { weekday: false })}` : 'Your age today'}: ${phrase}.`;
        body = (
            <>
                <div>
                    <p className="text-sm text-muted">{custom ? `Age on ${formatLongDate(target, { weekday: false })}` : 'Your age today'}</p>
                    <p className="mt-1 font-display text-[clamp(1.625rem,1.2rem+2vw,2.5rem)] font-extrabold leading-[1.1] tracking-[-0.02em] text-ink text-balance">
                        {phrase}
                    </p>
                </div>

                <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                    {[
                        ['Months', totals.months],
                        ['Weeks', totals.weeks],
                        ['Days', totals.days],
                        ['Hours', totals.hours],
                    ].map(([label, value]) => (
                        <div key={label} className="rounded-2xl bg-paper-2 px-3 py-3">
                            <dt className="text-xs font-medium text-muted">{label} lived</dt>
                            <dd className="mt-0.5 font-display text-xl font-bold tabular-nums text-ink">{grouped(value)}</dd>
                        </div>
                    ))}
                </dl>

                <dl className="mt-5 grid gap-3 sm:grid-cols-2">
                    <Fact label="Born on a">{WEEKDAY_NAMES[weekdayOf(b)]}</Fact>
                    <Fact label="Next birthday">
                        {formatLongDate(next.date)}
                        <span className="block text-[15px] font-normal text-muted">
                            {inDays(next.daysUntil)}, turning {turning}
                        </span>
                    </Fact>
                    <Fact label="Sun sign, for fun">
                        {sign.name}
                        <span className="block text-[15px] font-normal text-muted">{sign.from} to {sign.to} · {sign.element}</span>
                    </Fact>
                    <Fact label="10,000th day">
                        {formatLongDate(tenK.date)}
                        <span className="block text-[15px] font-normal text-muted">
                            {tenK.isPast ? 'Already behind you' : inDays(tenK.daysFromToday)}
                        </span>
                    </Fact>
                </dl>

                {next.movedToFeb28 ? (
                    <p className="mt-4 text-sm leading-relaxed text-muted">
                        Born on 29 February: in a year without one, the birthday is counted on 28 February.
                    </p>
                ) : null}

                <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                    <ToolCta prefill={{ age: turning, date: formatIsoDate(next.date) }}>
                        Turning {turning} on {WEEKDAY_NAMES[next.weekday]}? Make their card
                    </ToolCta>
                    {hasPage ? (
                        <Link
                            href={`/ages/${turning}`}
                            className="inline-flex min-h-[44px] items-center text-[15px] font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:decoration-brand-600"
                        >
                            Wishes for the {ordinal(turning)} birthday
                        </Link>
                    ) : null}
                </div>

                <ShareResultImage
                    className="mt-5"
                    kind="age"
                    kicker="Age calculator"
                    headline={phrase}
                    rows={[
                        { label: 'Days lived', value: grouped(totals.days) },
                        { label: 'Born on a', value: WEEKDAY_NAMES[weekdayOf(b)] },
                        { label: 'Next birthday', value: `${formatLongDate(next.date)}, turning ${turning}` },
                    ]}
                    filename="birthdaygen-age.png"
                    shareTitle="My age, worked out on BirthdayGen"
                />
            </>
        );
    }

    return (
        <div className="grid gap-8 rounded-card border border-line bg-surface p-5 shadow-soft sm:p-8 lg:grid-cols-12 lg:gap-10">
            <form className="lg:col-span-5" onSubmit={(e) => e.preventDefault()} aria-label="Age calculator">
                <DateSelects legend="Date of birth" value={birth} onChange={setBirth} />
                <div className="mt-5 border-t border-line pt-3">
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px] font-medium text-ink">
                        <input type="checkbox" checked={custom} onChange={onToggleCustom} className="h-5 w-5 shrink-0 rounded accent-brand-600" />
                        Age as on a different date
                    </label>
                    {custom ? (
                        <DateSelects
                            className="mt-3"
                            legend="Count the age on"
                            value={asOn}
                            onChange={setAsOn}
                            maxYear={new Date().getFullYear() + 30}
                        />
                    ) : null}
                </div>
            </form>
            <div className="min-h-[200px] lg:col-span-7" role="region" aria-label="Result">
                {/* Always mounted, so a screen reader announces each new answer once. */}
                <p className="sr-only" role="status">{announce}</p>
                {body}
            </div>
        </div>
    );
}

export { AgeCalculator };
