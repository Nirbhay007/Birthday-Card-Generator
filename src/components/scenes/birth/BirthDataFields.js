'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { MoonStar } from 'lucide-react';
import PlacePicker from '@/components/editions/PlacePicker';
import { BORN_MIN_DATE, birthInstant, isRealDate, todayIst } from '@/lib/birthData';
import { moonLite } from '@/lib/astronomy/moonLite';
import { cn } from '@/lib/utils';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const TONES = {
    light: {
        legend: 'text-ink',
        label: 'text-muted',
        field: 'border-line-strong bg-surface text-ink focus:border-brand-600 focus:ring-brand-600/20',
        note: 'text-muted',
        teaser: 'bg-gold-soft text-gold-800',
        check: 'text-ink',
        link: 'text-brand-700 decoration-brand-700/30 fine:hover:decoration-brand-700',
    },
    velvet: {
        legend: 'text-velvet-ink',
        label: 'text-velvet-muted',
        field: 'border-velvet-line bg-velvet-3 text-velvet-ink focus:border-gold-400 focus:ring-gold-400/20 [color-scheme:dark]',
        note: 'text-velvet-muted',
        teaser: 'bg-velvet-3 text-velvet-ink',
        check: 'text-velvet-ink',
        link: 'text-velvet-ink decoration-velvet-muted/60 fine:hover:decoration-velvet-ink',
    },
};

const daysIn = (month, year) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const pad = (n) => String(n).padStart(2, '0');

const noSubscribe = () => () => {};

function browserTz() {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
    } catch {
        return null;
    }
}

/**
 * The birth date to start from, in the Day / Month / Year selects:
 *   year  = the year of the coming birthday minus the age they turn
 *           (this year minus the age when no birthday date is set)
 *   month and day = the birthday's
 * Anything unknown stays '' and the select shows its placeholder.
 */
export function suggestBirth(birthdayDate, age, now = new Date()) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthdayDate || '');
    const years = Number.parseInt(age, 10);
    const thisYear = Number(todayIst(now.getTime()).slice(0, 4));
    const out = { day: '', month: '', year: '' };
    if (m) {
        out.month = String(Number(m[2]));
        out.day = String(Number(m[3]));
    }
    if (Number.isFinite(years) && years >= 0 && years <= 120) {
        const year = (m ? Number(m[1]) : thisYear) - years;
        if (year >= 1900 && year <= thisYear) out.year = String(year);
    }
    if (out.day && out.month) out.day = String(Math.min(Number(out.day), daysIn(Number(out.month), Number(out.year) || 2000)));
    return out;
}

/** A saved or restored client Born → the editor's draft; with no value, an empty untouched draft. */
function draftFrom(value) {
    if (value && /^\d{4}-\d{2}-\d{2}$/.test(value.on || '')) {
        const [y, m, d] = value.on.split('-');
        return {
            day: String(Number(d)),
            month: String(Number(m)),
            year: y,
            time: value.time || '',
            unknown: false,
            place: value.place || null,
            tz: value.tz || null,
            touched: true,
        };
    }
    return { day: '', month: '', year: '', time: '', unknown: false, place: null, tz: null, touched: false };
}

/** The date a draft names, or why it does not name one yet. */
function dateOf(draft) {
    if (!draft.day || !draft.month || !draft.year) return { on: null, error: '' };
    const on = `${draft.year}-${pad(draft.month)}-${pad(draft.day)}`;
    if (!isRealDate(on)) return { on: null, error: 'That date does not exist.' };
    if (on < BORN_MIN_DATE) return { on: null, error: 'Pick a year from 1900.' };
    if (on > todayIst()) return { on: null, error: 'That date has not happened yet.' };
    return { on, error: '' };
}

/** The client Born the parent stores: null until the draft is a real date the owner has touched. */
function valueOf(draft) {
    const { on } = dateOf(draft);
    if (!on || !draft.touched) return null;
    return {
        on,
        time: draft.time || null,
        tz: draft.place?.tz || draft.tz || browserTz(),
        place: draft.place,
    };
}

function placeValue(place) {
    if (!place) return null;
    return { id: place.id || 'saved', n: place.name, cc: place.cc, region: place.region, lat: place.lat, lng: place.lon };
}

/**
 * BirthDataFields({ value, onChange, age, birthdayDate, tone, onEvent, disabled, showRemove, className })
 *
 * The birth details for the night sky: date (three native selects), optional
 * time ("I don't know the time") and birthplace (PlacePicker), a live "That
 * night the moon was 98% lit" teaser, and the consent line. Controlled by
 * `value`, a client Born:
 *   { on: 'YYYY-MM-DD', time: 'HH:MM' | null, tz, place: { name, lat, lon, id?, ... } | null }
 * `value` stays null until the owner has touched a field and the date is real:
 * the suggestion from `birthdayDate` and `age` is shown, and drives the
 * teaser, but is never saved by itself. onChange(born | null).
 *   tone      'light' (the create form) or 'velvet' (dark sheets)
 *   onEvent   (name) => void; fires 'sky_teaser_view' once
 *   showRemove  the "Remove birth details" link (clears the fields); a host that saves
 *             elsewhere turns it off and offers its own
 */
export default function BirthDataFields({ value = null, onChange, age = null, birthdayDate = null, tone = 'light', onEvent, disabled = false, showRemove = true, className }) {
    const t = TONES[tone] || TONES.light;
    const ids = useId();
    const suggestion = suggestBirth(birthdayDate, age);
    const [stored, setDraft] = useState(() => draftFrom(value));
    // Until the owner touches a field the selects show the suggestion, and follow it if the birthday or age changes.
    const draft = stored.touched ? stored : { ...stored, ...suggestion };

    // The parent changed the value on its own (a restored draft, the saved card):
    // follow it. Our own changes are echoed back identical and are skipped.
    const valueKey = JSON.stringify(value);
    const [seenKey, setSeenKey] = useState(valueKey);
    if (valueKey !== seenKey) {
        setSeenKey(valueKey);
        setDraft(draftFrom(value));
    }

    function update(patch) {
        const next = { ...draft, ...patch, touched: true };
        // A new or removed city brings its own time zone; without one it is the browser's.
        if ('place' in patch) next.tz = null;
        const maxDay = next.month ? daysIn(Number(next.month), Number(next.year) || 2000) : 31;
        if (next.day && Number(next.day) > maxDay) next.day = String(maxDay);
        setDraft(next);
        const born = valueOf(next);
        setSeenKey(JSON.stringify(born));
        onChange?.(born);
    }

    function clear() {
        setDraft(draftFrom(null));
        setSeenKey('null');
        onChange?.(null);
    }

    const { on, error } = dateOf(draft);
    // The browser's zone is unknown on the server: no teaser until hydration is done.
    const clientTz = useSyncExternalStore(noSubscribe, browserTz, () => null);
    const tz = draft.place?.tz || draft.tz || clientTz;
    const instant = on && tz ? birthInstant({ on, time: draft.time || null, tz }) : null;
    const moon = instant ? moonLite(instant) : null;
    const pct = moon ? Math.round(moon.fraction * 100) : null;
    const hasTeaser = pct !== null;
    const teaserSeen = useRef(false);
    useEffect(() => {
        // Once per mount: the event is "the owner saw the teaser", not one per date change.
        if (!hasTeaser || teaserSeen.current) return;
        teaserSeen.current = true;
        if (onEvent) onEvent('sky_teaser_view');
    }, [hasTeaser, onEvent]);

    const year = Number(todayIst().slice(0, 4));
    const monthNumber = Number(draft.month) || 1;
    const dayCount = daysIn(monthNumber, Number(draft.year) || 2000);
    const field = cn('h-[52px] rounded-xl border px-3 text-base focus:outline-none focus:ring-4 disabled:opacity-60', t.field);
    const smallLabel = cn('mb-1 block text-xs font-medium', t.label);
    const dateId = (part) => `${ids}-${part}`;

    return (
        <div className={cn('flex flex-col gap-5', className)}>
            <fieldset disabled={disabled} className="min-w-0">
                <legend className={cn('text-[15px] font-semibold leading-6', t.legend)}>Date of birth</legend>
                <div className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1.4fr)] gap-2">
                    <div>
                        <label htmlFor={dateId('day')} className={smallLabel}>Day</label>
                        <select id={dateId('day')} value={draft.day} onChange={(e) => update({ day: e.target.value })} className={cn(field, 'w-full')}>
                            <option value="" disabled hidden>Day</option>
                            {Array.from({ length: dayCount }, (_, i) => (
                                <option key={i + 1} value={String(i + 1)}>{i + 1}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor={dateId('month')} className={smallLabel}>Month</label>
                        <select id={dateId('month')} value={draft.month} onChange={(e) => update({ month: e.target.value })} className={cn(field, 'w-full')}>
                            <option value="" disabled hidden>Month</option>
                            {MONTHS.map((name, i) => (
                                <option key={name} value={String(i + 1)}>{name}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label htmlFor={dateId('year')} className={smallLabel}>Year</label>
                        <select id={dateId('year')} value={draft.year} onChange={(e) => update({ year: e.target.value })} className={cn(field, 'w-full')}>
                            <option value="" disabled hidden>Year</option>
                            {Array.from({ length: year - 1900 + 1 }, (_, i) => year - i).map((y) => (
                                <option key={y} value={String(y)}>{y}</option>
                            ))}
                        </select>
                    </div>
                </div>
                {error ? <p role="alert" className="mt-2 text-sm font-medium text-danger">{error}</p> : null}
                {!draft.touched && (suggestion.year || suggestion.month) ? (
                    <p className={cn('mt-2 text-sm leading-5', t.note)}>
                        {suggestion.year
                            ? 'A guess from their age and birthday. Check it, or change it.'
                            : 'The day and month are from their birthday. Pick the year they were born.'}
                    </p>
                ) : null}
            </fieldset>

            {hasTeaser ? (
                <p role="status" className={cn('flex items-start gap-2.5 rounded-2xl px-4 py-3 text-[15px] font-medium leading-6', t.teaser)}>
                    <MoonStar size={18} strokeWidth={1.75} aria-hidden="true" className="mt-[3px] shrink-0" />
                    <span>
                        That night the moon was <span className="tabular-nums">{pct}%</span> lit, a {moon.phaseName}.
                    </span>
                </p>
            ) : null}

            <div>
                <label htmlFor={dateId('time')} className={cn('block text-[15px] font-semibold leading-6', t.legend)}>
                    Time of birth <span className={cn('font-normal', t.note)}>(optional)</span>
                </label>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <input
                        id={dateId('time')}
                        type="time"
                        value={draft.time}
                        disabled={disabled || draft.unknown}
                        onChange={(e) => update({ time: e.target.value })}
                        aria-describedby={`${ids}-time-help`}
                        className={cn(field, 'min-w-[150px]')}
                    />
                    <label className={cn('flex min-h-[44px] cursor-pointer items-center gap-2.5 text-[15px]', t.check)}>
                        <input
                            type="checkbox"
                            checked={draft.unknown}
                            disabled={disabled}
                            onChange={(e) => update({ unknown: e.target.checked, time: e.target.checked ? '' : draft.time })}
                            className="h-5 w-5 shrink-0 accent-brand-600"
                        />
                        I don&apos;t know the time
                    </label>
                </div>
                <p id={`${ids}-time-help`} className={cn('mt-1.5 text-sm leading-5', t.note)}>
                    {draft.time
                        ? 'The time at the place they were born.'
                        : 'No time? We draw the sky for 10 pm that night.'}
                </p>
            </div>

            <PlacePicker
                label="Where were they born? (optional)"
                helper="Pick the nearest big city. Without one, the picture is centred on the moon."
                tone={tone}
                disabled={disabled}
                value={placeValue(draft.place)}
                onChange={(place) =>
                    update({
                        place: place
                            ? { id: place.id, name: place.n, lat: Math.round(place.lat * 10) / 10, lon: Math.round(place.lng * 10) / 10, cc: place.cc, region: place.region, tz: place.tz }
                            : null,
                    })
                }
            />

            <p className={cn('text-sm leading-relaxed', t.note)}>
                Used only to draw the sky on the card. Anyone with the card link can see what you add. Remove it anytime.
            </p>
            {value && showRemove ? (
                <button
                    type="button"
                    onClick={clear}
                    disabled={disabled}
                    className={cn('-mt-2 inline-flex min-h-[44px] items-center self-start text-[15px] font-semibold underline underline-offset-4 disabled:opacity-60', t.link)}
                >
                    Remove birth details
                </button>
            ) : null}
        </div>
    );
}
