'use client';

/* eslint-disable @next/next/no-img-element -- thumbnails are blob: or storage URLs rendered as-is */
import { useId, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DATE_SOURCE_LABEL } from '@/lib/photoDate';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import YearPicker from './YearPicker';

// Keep in step with CAPTION_MAX in src/lib/photoMeta.js (the server's limit).
const CAPTION_MAX = 80;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const field = 'h-11 rounded-xl border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-subtle focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20';

const seed = (photos) => (Array.isArray(photos) ? photos : []).map((photo) => ({
    id: photo.id,
    src: photo.src,
    year: Number.isInteger(photo.year) ? photo.year : null,
    month: Number.isInteger(photo.year) && Number.isInteger(photo.month) ? photo.month : null,
    caption: typeof photo.caption === 'string' ? photo.caption : '',
    source: photo.source || null,
}));

/**
 * MemoryLaneEditor({ open, onClose, photos, onSave, hintYear, canReorder = false,
 *                    saving = false, error = '', saveLabel = 'Done' })
 *
 * A sheet with one row per photo: thumbnail, year (two-tap picker), optional
 * month, a caption of at most 80 characters. 'Same year for all undated' fills
 * the blanks in one go. It owns a draft, so closing discards it; the parent
 * decides what saving means (the create form keeps it on its photo items, the
 * card owner's button PUTs it).
 *
 *   photos  [{ id, src, year?, month?, caption?, source? }]  `source` is
 *           'exif' | 'name' while the year is still the one we read
 *   onSave  ([{ id, year, month, caption }]) in the order shown; year, month
 *           and caption are null when empty
 *   canReorder  up/down buttons for owners (the create form drags instead)
 */
export default function MemoryLaneEditor({ open, onClose, photos, onSave, hintYear = null, canReorder = false, saving = false, error = '', saveLabel = 'Done' }) {
    const titleId = useId();
    const subId = useId();
    const [draft, setDraft] = useState(null);
    const [picking, setPicking] = useState(null); // photo id, or 'all'

    // A fresh draft each time it opens (state reset during render, no effect).
    if (open && draft === null) setDraft(seed(photos));
    if (!open && draft !== null) {
        setDraft(null);
        setPicking(null);
    }
    const rows = draft || [];
    const undated = rows.filter((row) => row.year === null).length;

    const patch = (id, change) => setDraft((prev) => prev.map((row) => (row.id === id ? { ...row, ...change } : row)));
    const setYear = (id, year) => {
        patch(id, year === null ? { year, month: null, source: null } : { year, source: null });
        setPicking(null);
    };
    const fillUndated = (year) => {
        if (year === null) return;
        setDraft((prev) => prev.map((row) => (row.year === null ? { ...row, year, source: null } : row)));
        setPicking(null);
    };
    const move = (index, delta) => setDraft((prev) => {
        const to = index + delta;
        if (to < 0 || to >= prev.length) return prev;
        const next = [...prev];
        [next[index], next[to]] = [next[to], next[index]];
        return next;
    });

    const save = () => onSave?.(rows.map((row) => ({
        id: row.id,
        year: row.year,
        month: row.year === null ? null : row.month,
        caption: row.caption.trim() || null,
    })));

    return (
        <Sheet
            open={open}
            onClose={onClose}
            size="md"
            labelledBy={titleId}
            describedBy={subId}
            closeLabel="Close years and captions"
            footer={(
                <div className="flex flex-col gap-2 pb-1">
                    {error ? <p role="alert" className="text-center text-sm font-semibold text-danger">{error}</p> : null}
                    <Button size="lg" fullWidth onClick={save} loading={saving}>{saveLabel}</Button>
                </div>
            )}
        >
            <div className="pb-4">
                <h2 id={titleId} className="pr-10 font-display text-display-m text-ink [text-wrap:balance]">Years &amp; captions</h2>
                <p id={subId} className="mt-2 text-[15px] leading-relaxed text-muted [text-wrap:pretty]">
                    Add the year each photo was taken, and a few words if you like. They play oldest to newest{canReorder ? ', so the order here only matters within a year' : ''}.
                </p>

                {undated > 0 && rows.length > 1 ? (
                    <div className="mt-4 rounded-2xl border border-line bg-paper-2 p-3">
                        <button
                            type="button"
                            aria-expanded={picking === 'all'}
                            onClick={() => setPicking(picking === 'all' ? null : 'all')}
                            className="press inline-flex min-h-[44px] items-center font-semibold text-brand-700"
                        >
                            Same year for all undated ({undated})
                        </button>
                        {picking === 'all' ? (
                            <div className="mt-2">
                                <YearPicker value={null} onChange={fillUndated} hintYear={hintYear} label="Year for every undated photo" />
                            </div>
                        ) : null}
                    </div>
                ) : null}

                <ul className="mt-4 flex flex-col gap-3">
                    {rows.map((row, index) => {
                        const n = index + 1;
                        const sourceLabel = row.year !== null ? DATE_SOURCE_LABEL[row.source] : null;
                        const picker = picking === row.id;
                        return (
                            <li key={row.id} data-lane-row={row.id} className="rounded-2xl border border-line bg-surface p-3">
                                <div className="flex items-start gap-3">
                                    <img src={row.src} alt={`Photo ${n}`} className="h-14 w-14 shrink-0 rounded-lg bg-paper-2 object-cover" />
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <button
                                                type="button"
                                                aria-expanded={picker}
                                                aria-label={row.year !== null ? `Year for photo ${n}: ${row.year}. Change` : `Add a year for photo ${n}`}
                                                onClick={() => setPicking(picker ? null : row.id)}
                                                className={cn(
                                                    'press inline-flex h-11 items-center rounded-xl border px-3 text-[15px] font-semibold tabular-nums',
                                                    row.year !== null ? 'border-line-strong bg-surface text-ink' : 'border-brand-600/40 bg-brand-50 text-brand-700',
                                                )}
                                            >
                                                {row.year !== null ? row.year : 'Add a year'}
                                            </button>
                                            {row.year !== null ? (
                                                <select
                                                    aria-label={`Month for photo ${n} (optional)`}
                                                    value={row.month ?? ''}
                                                    onChange={(event) => patch(row.id, { month: event.target.value ? Number(event.target.value) : null })}
                                                    className={cn(field, 'pr-8')}
                                                >
                                                    <option value="">Month</option>
                                                    {MONTHS.map((month, i) => <option key={month} value={i + 1}>{month}</option>)}
                                                </select>
                                            ) : null}
                                        </div>
                                        {sourceLabel ? <p className="mt-1 text-xs text-muted">Year {sourceLabel}. Wrong? Tap the year to change it.</p> : null}
                                    </div>
                                    {canReorder ? (
                                        <div className="flex shrink-0 flex-col">
                                            <button
                                                type="button"
                                                onClick={() => move(index, -1)}
                                                disabled={index === 0}
                                                aria-label={`Move photo ${n} up`}
                                                className="press inline-flex h-11 w-11 items-center justify-center rounded-full text-ink disabled:opacity-30"
                                            >
                                                <ArrowUp size={18} strokeWidth={1.75} aria-hidden="true" />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => move(index, 1)}
                                                disabled={index === rows.length - 1}
                                                aria-label={`Move photo ${n} down`}
                                                className="press inline-flex h-11 w-11 items-center justify-center rounded-full text-ink disabled:opacity-30"
                                            >
                                                <ArrowDown size={18} strokeWidth={1.75} aria-hidden="true" />
                                            </button>
                                        </div>
                                    ) : null}
                                </div>

                                {picker ? (
                                    <div className="mt-3 border-t border-line pt-3">
                                        <YearPicker value={row.year} onChange={(year) => setYear(row.id, year)} hintYear={hintYear} label={`Year photo ${n} was taken`} />
                                    </div>
                                ) : null}

                                <input
                                    type="text"
                                    aria-label={`Caption for photo ${n} (optional)`}
                                    maxLength={CAPTION_MAX}
                                    autoComplete="off"
                                    enterKeyHint="done"
                                    placeholder="A few words, like First day of school"
                                    value={row.caption}
                                    onChange={(event) => patch(row.id, { caption: event.target.value })}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter') {
                                            event.preventDefault();
                                            event.currentTarget.blur();
                                        }
                                    }}
                                    className={cn(field, 'mt-3 w-full')}
                                />
                                {row.caption.length >= CAPTION_MAX - 20 ? (
                                    <p className="mt-1 text-right text-xs tabular-nums text-muted">{row.caption.length}/{CAPTION_MAX}</p>
                                ) : null}
                            </li>
                        );
                    })}
                </ul>
            </div>
        </Sheet>
    );
}

export { MemoryLaneEditor };
