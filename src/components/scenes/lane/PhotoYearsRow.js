'use client';

import { useMemo, useState } from 'react';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { track } from '@/lib/track';
import MemoryLaneEditor from './MemoryLaneEditor';
import { hintYearFor } from './hintYear';

const idOf = (item, index) => (item && typeof item === 'object' ? item.id || item.preview || `photo-${index}` : String(item));
const yearOf = (item) => (item && typeof item === 'object' && Number.isInteger(item.meta?.year) ? item.meta.year : null);

/**
 * PhotoYearsRow({ photos, setPhotos, birthdayDate, age })
 *
 * Step 3 of the create form, under PhotoUploader: 'Years & captions (3 of 5
 * dated)' opens MemoryLaneEditor on the form's own photo items and writes the
 * result back to `item.meta = { year, month, caption, source }` (the shape
 * PhotoUploader fills from EXIF and toPhotoEntries() turns into the POST
 * body). Needs two photos, the least a lane plays. Years and captions save
 * free; VIP is what plays them as a lane, and the row says so.
 */
export default function PhotoYearsRow({ photos = [], setPhotos, birthdayDate = '', age = '' }) {
    const [open, setOpen] = useState(false);
    const hint = useMemo(() => hintYearFor({ birthdayDate, age }), [birthdayDate, age]);
    const items = useMemo(() => photos.filter((item) => item && typeof item === 'object'), [photos]);
    if (items.length < 2) return null;

    const dated = items.filter((item) => yearOf(item) !== null).length;
    const rows = items.map((item, index) => ({
        id: idOf(item, index),
        src: item.preview || item.url || '',
        year: item.meta?.year,
        month: item.meta?.month,
        caption: item.meta?.caption,
        source: item.meta?.source,
    }));

    const save = (edited) => {
        const byId = new Map(edited.map((row) => [row.id, row]));
        setPhotos((prev) => prev.map((item, index) => {
            const row = item && typeof item === 'object' ? byId.get(idOf(item, index)) : null;
            if (!row) return item;
            const keepsSource = row.year !== null && row.year === item.meta?.year;
            return { ...item, meta: { year: row.year, month: row.month, caption: row.caption, source: keepsSource ? item.meta.source : null } };
        }));
        track('lane_dates_saved', { label: `dated:${edited.filter((row) => row.year !== null).length}` });
        setOpen(false);
    };

    return (
        <section aria-label="Years and captions" className="rounded-card border border-line bg-surface">
            <button
                type="button"
                onClick={() => {
                    track('lane_editor_open', { label: 'create' });
                    setOpen(true);
                }}
                className="press flex min-h-[64px] w-full items-center gap-3 rounded-card px-4 py-3 text-left sm:px-5"
            >
                <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                    <CalendarDays size={18} strokeWidth={1.75} />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-6 text-ink">
                        Years &amp; captions <span className="font-normal text-muted">({dated} of {items.length} dated)</span>
                    </span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="inline-flex items-center rounded-full border border-gold-600/40 bg-gold-soft px-2 py-0.5 text-xs font-semibold leading-4 text-gold-800">VIP</span>
                        <span className="text-sm leading-5 text-muted">Dated photos play as a memory lane</span>
                    </span>
                </span>
                <ChevronRight size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-muted" />
            </button>
            <MemoryLaneEditor open={open} onClose={() => setOpen(false)} photos={rows} onSave={save} hintYear={hint} />
        </section>
    );
}

export { PhotoYearsRow };
