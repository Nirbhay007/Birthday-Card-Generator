'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Link2 } from 'lucide-react';
import {
    breakdownMs, compareDates, formatIsoDate, formatLongDate, isValidDate, localDate, nextBirthday, ordinal,
} from '@/lib/dateMaths';
import { prefersReducedMotion } from '@/lib/reducedMotion';
import { track } from '@/lib/track';
import DateSelects from './DateSelects';
import ToolCta from './ToolCta';

const ShareResultImage = dynamic(() => import('./ShareResultImage'), {
    ssr: false,
    loading: () => <div className="h-[48px]" aria-hidden="true" />,
});

const EMPTY = { day: '', month: '', year: '', name: '', relationship: '' };
const STORE_KEY = 'bgen-countdown-form';
const SESSION_KEY = 'bgen-tool-countdown';
const HASH_RE = /^#d=(\d{2})(\d{2})$/;
const INPUT = 'h-[52px] w-full rounded-xl border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-subtle focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20';

const pad = (n) => String(n).padStart(2, '0');
const units = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The form saved for this tab (name and relationship never leave sessionStorage), or EMPTY. */
function readSaved(relationships) {
    try {
        const raw = JSON.parse(window.sessionStorage.getItem(STORE_KEY) || 'null');
        if (!raw || typeof raw !== 'object') return EMPTY;
        const digits = (v, max) => (typeof v === 'string' && /^\d{1,4}$/.test(v) && Number(v) <= max ? v : '');
        return {
            day: digits(raw.day, 31),
            month: digits(raw.month, 12),
            year: digits(raw.year, 9999),
            name: typeof raw.name === 'string' ? raw.name.slice(0, 40) : '',
            relationship: relationships.includes(raw.relationship) ? raw.relationship : '',
        };
    } catch {
        return EMPTY;
    }
}

/** A shared link's #d=MMDD → { day, month } strings, or null. */
function readHash() {
    const m = HASH_RE.exec(window.location.hash);
    if (!m) return null;
    const month = Number(m[1]);
    const day = Number(m[2]);
    return isValidDate({ year: 2000, month, day }) ? { day: String(day), month: String(month) } : null;
}

/**
 * BirthdayCountdown({ relationships = [], midnightLine = '' })
 *
 * One island: day and month (optional birth year, name and relationship) →
 * a live countdown to 12:00 AM on the birthday, in the device's time zone,
 * its weekday and the age they turn. The countdown ticks every second, or
 * once a minute under reduced motion. Name and relationship are kept in
 * sessionStorage for this tab only; the share link carries just #d=MMDD (a
 * hash never reaches a server); events carry no name, date or age.
 * `relationships` is the generator's list; `midnightLine` the Premiere copy
 * (empty hides that step of the plan).
 */
export default function BirthdayCountdown({ relationships = [], midnightLine = '' }) {
    const [form, setForm] = useState(EMPTY);
    const [now, setNow] = useState(null);
    const [calm, setCalm] = useState(false);
    const [copied, setCopied] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const knownRelationships = useRef(relationships);

    useEffect(() => {
        const saved = readSaved(knownRelationships.current);
        const shared = readHash();
        setForm(shared ? { ...saved, ...shared, year: '' } : saved);
        setCalm(prefersReducedMotion());
        setNow(Date.now());
        setLoaded(true);
    }, []);

    useEffect(() => {
        if (!loaded) return;
        try {
            window.sessionStorage.setItem(STORE_KEY, JSON.stringify(form));
        } catch { }
    }, [form, loaded]);

    const day = Number(form.day);
    const month = Number(form.month);
    const year = Number(form.year) || null;
    const picked = day > 0 && month > 0 && isValidDate({ year: year || 2000, month, day });

    useEffect(() => {
        if (!picked) return undefined;
        const timer = window.setInterval(() => setNow(Date.now()), calm ? 60_000 : 1000);
        return () => window.clearInterval(timer);
    }, [picked, calm]);

    const view = useMemo(() => {
        if (!picked || now === null) return null;
        const today = localDate(new Date(now));
        if (year && compareDates({ year, month, day }, today) > 0) return { error: 'That birth year is in the future. Check the year, or skip it.' };
        const next = nextBirthday(year ? { year, month, day } : { month, day }, today);
        const target = new Date(next.date.year, next.date.month - 1, next.date.day).getTime();
        return { next, left: breakdownMs(target - now) };
    }, [picked, now, year, month, day]);

    const ok = !!view && !view.error;
    useEffect(() => {
        if (!ok) return;
        try {
            if (window.sessionStorage.getItem(SESSION_KEY)) return;
            window.sessionStorage.setItem(SESSION_KEY, '1');
        } catch { }
        track('tool_result', { label: 'countdown' });
    }, [ok]);

    const patch = (next) => setForm((f) => ({ ...f, ...next }));
    const name = form.name.trim();

    const onShareLink = async () => {
        const url = `${window.location.origin}${window.location.pathname}#d=${pad(month)}${pad(day)}`;
        track('tool_share', { label: 'countdown:link' });
        try {
            if (typeof navigator.share === 'function') {
                await navigator.share({ title: 'Birthday countdown', url });
                return;
            }
            await navigator.clipboard.writeText(url);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2500);
        } catch { }
    };

    let body = <p className="text-[15px] leading-relaxed text-muted">Choose the day and month of the birthday to start the countdown.</p>;
    let announce = '';
    if (view?.error) {
        announce = view.error;
        body = <p className="text-[15px] leading-relaxed text-danger" role="alert">{view.error}</p>;
    } else if (ok) {
        const { next, left } = view;
        const dateText = formatLongDate(next.date);
        const who = name ? `${name}’s birthday` : 'The birthday';
        const showSeconds = !calm && !next.isToday;
        announce = next.isToday
            ? `${who} is today.`
            : `${units(left.days, 'day')} until ${who.toLowerCase()}, on ${dateText}.`;
        const blocks = [['Days', left.days], ['Hours', left.hours], ['Minutes', left.minutes], ...(showSeconds ? [['Seconds', left.seconds]] : [])];
        body = (
            <>
                <p className="text-sm text-muted">{who}</p>
                <p className="mt-1 font-display text-[clamp(1.375rem,1.1rem+1.4vw,1.875rem)] font-extrabold leading-tight tracking-[-0.02em] text-ink text-balance">
                    {dateText}{next.turning ? `, turning ${next.turning}` : ''}
                </p>

                {next.isToday ? (
                    <p className="mt-5 rounded-2xl bg-paper-2 px-4 py-5 font-display text-2xl font-bold text-ink">Today is the day.</p>
                ) : (
                    <div className={`mt-5 grid gap-2 ${blocks.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`} aria-hidden="true">
                        {blocks.map(([label, value]) => (
                            <div key={label} className="rounded-2xl bg-paper-2 px-2 py-3 text-center">
                                <p className="font-display text-[clamp(1.5rem,1.1rem+2vw,2.5rem)] font-extrabold tabular-nums leading-none text-ink">{value}</p>
                                <p className="mt-1.5 text-xs font-medium text-muted">{label}</p>
                            </div>
                        ))}
                    </div>
                )}
                {next.movedToFeb28 ? (
                    <p className="mt-3 text-sm leading-relaxed text-muted">
                        29 February birthdays are counted on 28 February in a year without one.
                    </p>
                ) : null}

                <h3 className="mt-7 font-display text-lg font-bold text-ink">A simple plan</h3>
                <ol className="mt-3 flex flex-col gap-2.5 text-[15px] leading-relaxed text-ink-2">
                    <li className="flex gap-3"><span className="font-display font-bold tabular-nums text-brand-600">1</span><span>Make the card today. It is free and takes about a minute.</span></li>
                    <li className="flex gap-3"><span className="font-display font-bold tabular-nums text-brand-600">2</span><span>Turn on the reminder after you make it: one email in the week before, every year.</span></li>
                    {midnightLine && !next.isToday ? (
                        <li className="flex gap-3"><span className="font-display font-bold tabular-nums text-brand-600">3</span><span>{midnightLine}</span></li>
                    ) : null}
                </ol>

                <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                    <ToolCta
                        prefill={{
                            date: formatIsoDate(next.date),
                            ...(next.turning ? { age: next.turning } : {}),
                            ...(name ? { recipientName: name } : {}),
                            ...(form.relationship ? { relationship: form.relationship } : {}),
                        }}
                    >
                        {next.turning ? `Make their ${ordinal(next.turning)} birthday card` : 'Make their birthday card'}
                    </ToolCta>
                    <button
                        type="button"
                        onClick={onShareLink}
                        className="press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-5 text-[15px] font-semibold text-ink hover:bg-paper-2"
                    >
                        <Link2 size={18} strokeWidth={1.75} aria-hidden="true" />
                        {copied ? 'Link copied' : 'Share the countdown link'}
                    </button>
                </div>
                <p className="mt-2 min-h-[20px] text-sm text-muted" role="status">{copied ? 'The link holds only the day and month.' : ''}</p>

                <ShareResultImage
                    className="mt-3"
                    kind="countdown"
                    kicker="Birthday countdown"
                    headline={next.isToday ? 'Today is the day' : `${units(left.days, 'day')} to go`}
                    rows={[
                        { label: name ? `${name}’s birthday` : 'The birthday', value: dateText },
                        ...(next.turning ? [{ label: 'Turning', value: String(next.turning) }] : []),
                    ]}
                    filename="birthdaygen-countdown.png"
                    shareTitle="Birthday countdown on BirthdayGen"
                />
            </>
        );
    }

    return (
        <div className="grid gap-8 rounded-card border border-line bg-surface p-5 shadow-soft sm:p-8 lg:grid-cols-12 lg:gap-10">
            <form className="lg:col-span-5" onSubmit={(e) => e.preventDefault()} aria-label="Birthday countdown">
                <DateSelects legend="Their birthday" value={form} onChange={(next) => patch({ day: next.day, month: next.month, year: next.year })} yearOptional />
                <div className="mt-5">
                    <label htmlFor="countdown-name" className="mb-1 block text-sm font-medium text-ink">Name (optional)</label>
                    <input
                        id="countdown-name"
                        type="text"
                        value={form.name}
                        onChange={(e) => patch({ name: e.target.value })}
                        maxLength={40}
                        autoComplete="off"
                        autoCapitalize="words"
                        placeholder="Their name"
                        className={INPUT}
                    />
                </div>
                {relationships.length ? (
                    <div className="mt-4">
                        <label htmlFor="countdown-rel" className="mb-1 block text-sm font-medium text-ink">Who are they to you? (optional)</label>
                        <select id="countdown-rel" value={form.relationship} onChange={(e) => patch({ relationship: e.target.value })} className={INPUT}>
                            <option value="">Skip</option>
                            {relationships.map((r) => (
                                <option key={r} value={r}>{r}</option>
                            ))}
                        </select>
                    </div>
                ) : null}
                <p className="mt-4 text-sm leading-relaxed text-muted">
                    The name and relationship stay in this browser tab. Nothing you enter is sent anywhere or put in the page address.
                </p>
            </form>
            <div className="min-h-[200px] lg:col-span-7" role="region" aria-label="Countdown">
                {/* Always mounted and changing only once a day, so it is not read out every second. */}
                <p className="sr-only" role="status">{announce}</p>
                {body}
            </div>
        </div>
    );
}

export { BirthdayCountdown };
