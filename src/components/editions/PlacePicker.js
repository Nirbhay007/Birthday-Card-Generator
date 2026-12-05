'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { loadPlaces, placeLabel, searchPlaces } from '@/lib/places';

const DEFAULT_HELPER = 'Shown on the card as the route. Pick the nearest big city.';

const TONES = {
    light: {
        label: 'text-ink',
        field: 'border-line-strong bg-surface text-ink placeholder:text-subtle focus:border-brand-600 focus:ring-brand-600/15',
        icon: 'text-subtle',
        clear: 'text-muted fine:hover:text-ink',
        list: 'border-line bg-surface shadow-soft',
        option: 'text-ink',
        active: 'bg-brand-50',
        note: 'text-muted',
        link: 'text-ink',
    },
    velvet: {
        label: 'text-velvet-ink',
        field: 'border-velvet-line bg-velvet-2 text-velvet-ink placeholder:text-velvet-muted focus:border-gold-400 focus:ring-gold-400/20',
        icon: 'text-velvet-muted',
        clear: 'text-velvet-muted fine:hover:text-velvet-ink',
        list: 'border-velvet-line bg-velvet-2',
        option: 'text-velvet-ink',
        active: 'bg-velvet-3',
        note: 'text-velvet-muted',
        link: 'text-velvet-ink',
    },
};

const prevent = (event) => event.preventDefault();
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

function pickedPlace(result) {
    const place = { id: result.id, n: result.n, cc: result.cc, lat: result.lat, lng: result.lng, tz: result.tz };
    if (result.region) place.region = result.region;
    return place;
}

/**
 * PlacePicker({ label, value, onChange, helper, placeholder, eventLabel, tone, disabled, id, className })
 *
 * A city search (WAI-ARIA editable combobox with a list popup). Controlled:
 *   value     null, or a place ({ id, n, cc, lat, lng, ... } as stored on a card)
 *   onChange  (place | null) => void. A pick passes the catalogue record
 *             { id, n, cc, lat, lng, tz, region? }; editing the text or the clear
 *             button passes null. Only real catalogue cities are ever emitted.
 *   helper    text above the credit line; false hides it
 *   eventLabel 'from' | 'to': sends the creator-only `place_pick` event on a pick
 *   tone      'light' (default) or 'velvet' for the dark sheets
 * The 47 KB city list loads on first focus, never with the page.
 */
export default function PlacePicker({
    label,
    value = null,
    onChange,
    helper,
    placeholder = 'Start typing a city',
    eventLabel,
    tone = 'light',
    disabled = false,
    id,
    className,
}) {
    const t = TONES[tone] || TONES.light;
    const autoId = useId();
    const inputId = id || `${autoId}-input`;
    const listId = `${autoId}-list`;
    const helpId = `${autoId}-help`;
    const listRef = useRef(null);
    const loadStarted = useRef(false);

    const [text, setText] = useState(value ? placeLabel(value) : '');
    const [syncedId, setSyncedId] = useState(value ? value.id : null);
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const [status, setStatus] = useState('idle'); // idle | loading | ready | error
    const [notice, setNotice] = useState('');

    // The parent changed the value on its own (a restored draft): follow it.
    const valueId = value ? value.id : null;
    if (valueId !== syncedId) {
        setSyncedId(valueId);
        setText(value ? placeLabel(value) : '');
        setOpen(false);
    }

    const results = useMemo(
        () => (status === 'ready' && open && text.trim() ? searchPlaces(text) : []),
        [status, open, text],
    );
    const showList = open && results.length > 0;
    const activeIndex = Math.min(active, results.length - 1);

    useEffect(() => {
        if (!showList) return;
        listRef.current?.children[activeIndex]?.scrollIntoView({ block: 'nearest' });
    }, [showList, activeIndex]);

    function ensureLoaded() {
        if (loadStarted.current) return;
        loadStarted.current = true;
        setStatus('loading');
        loadPlaces().then(
            () => setStatus('ready'),
            () => {
                loadStarted.current = false;
                setStatus('error');
            },
        );
    }

    function commit(result) {
        const place = pickedPlace(result);
        setSyncedId(place.id);
        setText(result.label);
        setOpen(false);
        setNotice('');
        if (eventLabel) track('place_pick', { label: eventLabel });
        onChange?.(place);
    }

    function clear() {
        setSyncedId(null);
        setText('');
        setOpen(false);
        setNotice('');
        if (value) onChange?.(null);
    }

    function handleInput(event) {
        const next = event.target.value;
        setText(next);
        setOpen(true);
        setActive(0);
        setNotice('');
        ensureLoaded();
        if (value) {
            setSyncedId(null);
            onChange?.(null);
        }
    }

    function handleKeyDown(event) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            if (!text.trim()) return;
            event.preventDefault();
            if (!open) {
                setOpen(true);
                setActive(0);
                return;
            }
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setActive(Math.max(0, Math.min(results.length - 1, activeIndex + step)));
        } else if (event.key === 'Enter') {
            if (showList && results[activeIndex]) {
                event.preventDefault();
                commit(results[activeIndex]);
            }
        } else if (event.key === 'Escape') {
            // Only the open list takes Escape; otherwise it still closes a sheet.
            if (open) {
                event.preventDefault();
                event.stopPropagation();
                setOpen(false);
            }
        }
    }

    // Focus left the whole control. Free text is never kept: an exact, single
    // city name is taken as a pick, anything else is dropped with a note.
    function handleBlur(event) {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        setOpen(false);
        if (value || !text.trim()) return;
        const typed = plain(text);
        const exact = status === 'ready' ? searchPlaces(text).filter((r) => plain(r.n) === typed || (r.via && plain(r.via) === typed)) : [];
        if (exact.length === 1) {
            commit(exact[0]);
        } else {
            setText('');
            setNotice('Pick a city from the list.');
        }
    }

    const typing = open && text.trim();
    let announcement = '';
    if (typing && status === 'ready') {
        announcement = results.length
            ? `${results.length} ${results.length === 1 ? 'city' : 'cities'}. Use the up and down arrow keys, then Enter.`
            : 'No city found.';
    }

    return (
        <div className={cn('relative', className)} onBlur={handleBlur}>
            <label htmlFor={inputId} className={cn('block text-[15px] font-semibold leading-6', t.label)}>
                {label}
            </label>
            <div className="relative mt-2">
                <MapPin
                    size={18}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className={cn('pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2', t.icon)}
                />
                <input
                    id={inputId}
                    type="text"
                    role="combobox"
                    aria-expanded={showList}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    aria-activedescendant={showList ? `${listId}-${activeIndex}` : undefined}
                    aria-describedby={helpId}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="words"
                    spellCheck={false}
                    enterKeyHint="done"
                    maxLength={60}
                    disabled={disabled}
                    placeholder={placeholder}
                    value={text}
                    onChange={handleInput}
                    onFocus={ensureLoaded}
                    onKeyDown={handleKeyDown}
                    className={cn(
                        'h-[52px] w-full rounded-xl border pl-10 pr-12 text-base transition-[border-color,box-shadow] duration-160 focus:outline-none focus:ring-4 disabled:opacity-60',
                        t.field,
                    )}
                />
                {text && !disabled ? (
                    <button
                        type="button"
                        onClick={clear}
                        aria-label="Clear city"
                        className={cn('absolute right-0 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full', t.clear)}
                    >
                        <X size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                ) : null}
            </div>

            <ul
                ref={listRef}
                id={listId}
                role="listbox"
                aria-label={`${label}: matching cities`}
                hidden={!showList}
                className={cn('mt-1.5 max-h-64 overflow-y-auto overscroll-contain rounded-xl border py-1', t.list)}
            >
                {results.map((r, i) => (
                    <li
                        key={r.id}
                        id={`${listId}-${i}`}
                        role="option"
                        tabIndex={-1}
                        aria-selected={i === activeIndex}
                        aria-label={r.via ? `${r.label}, also called ${r.via}` : r.label}
                        onMouseDown={prevent}
                        onMouseMove={() => i !== activeIndex && setActive(i)}
                        onClick={() => commit(r)}
                        className={cn(
                            'flex min-h-[44px] cursor-pointer items-center gap-x-2 px-4 py-2 text-[15px] leading-5',
                            t.option,
                            i === activeIndex && t.active,
                        )}
                    >
                        <span>{r.label}</span>
                        {r.via ? <span className={cn('text-sm', t.note)}>also {r.via}</span> : null}
                    </li>
                ))}
            </ul>

            {status === 'error' ? (
                <p className={cn('mt-2 text-sm leading-5', t.note)}>
                    Couldn&apos;t load the city list.{' '}
                    <button
                        type="button"
                        onClick={ensureLoaded}
                        className={cn('inline-flex min-h-[44px] items-center font-semibold underline underline-offset-2', t.link)}
                    >
                        Try again
                    </button>
                </p>
            ) : null}
            {status === 'loading' && typing ? <p className={cn('mt-2 text-sm leading-5', t.note)}>Loading cities…</p> : null}
            {status === 'ready' && typing && !results.length ? (
                <p className={cn('mt-2 text-sm leading-5', t.note)}>No city found. Try the nearest big city.</p>
            ) : null}
            {notice ? <p className={cn('mt-2 text-sm leading-5', t.note)}>{notice}</p> : null}

            <p id={helpId} className={cn('mt-2 text-sm leading-5', t.note)}>
                {helper === false ? '' : `${helper ?? DEFAULT_HELPER} `}City list:{' '}
                <a
                    href="https://www.geonames.org/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn('underline underline-offset-2', t.link)}
                >
                    GeoNames
                </a>{' '}
                (CC BY 4.0).
            </p>
            <p role="status" aria-live="polite" className="sr-only">
                {announcement}
            </p>
        </div>
    );
}
