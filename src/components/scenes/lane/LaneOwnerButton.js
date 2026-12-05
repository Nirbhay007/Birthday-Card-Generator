'use client';

import { useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { toast } from '@/components/ui/toast';
import { track } from '@/lib/track';
import MemoryLaneEditor from './MemoryLaneEditor';
import { hintYearFor } from './hintYear';

// One analytics bucket for every card, not one per card id.
const TRACK_PATH = '/b/[id]';

function readToken(pageId) {
    try {
        return localStorage.getItem(`bgen_edit_token_${pageId}`) || '';
    } catch {
        return '';
    }
}

async function call(pageId, token, init) {
    const response = await fetch(`/api/birthday/${encodeURIComponent(pageId)}/photos`, {
        ...init,
        cache: 'no-store',
        headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), 'x-edit-token': token },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.error || 'Couldn’t reach your card. Please try again.');
    return data;
}

/**
 * LaneOwnerButton({ pageId, photos, memoryLane = false, birthdayDate, age, onSaved })
 *
 * Owner-only, on the card page (BirthdayExperience mounts it when the owner
 * is looking at a card with two or more photos). 'Add years & captions' loads
 * every photo (GET /api/birthday/[id]/photos, owner token, so a free card's
 * hidden ones too), opens MemoryLaneEditor with reordering, and saves with PUT.
 *
 *   photos      the card's client photos: only to tell 'Add' from 'Edit'
 *   birthdayDate, age   only to open the year picker on a likely decade
 *   memoryLane  ent.memoryLane. On a free card the saved note says VIP plays
 *               them as a lane and links to the dress rehearsal (?rehearse=vip)
 *   onSaved     ({ items, order }) after the server accepted it. `items` is
 *               [{ id, year, month, caption }], `order` the new id order or
 *               undefined when unchanged: pass both to mergePhotoMeta()
 */
export default function LaneOwnerButton({ pageId, photos = [], memoryLane = false, birthdayDate = '', age = '', onSaved }) {
    const [phase, setPhase] = useState('idle'); // idle | loading | open | saving
    const [rows, setRows] = useState([]);
    const [error, setError] = useState('');
    const [saved, setSaved] = useState(false);
    const originalOrder = useRef([]);
    const hasDates = photos.some((photo) => Number.isInteger(photo?.year));

    const openEditor = async () => {
        const token = readToken(pageId);
        if (!token) {
            toast({ tone: 'error', title: 'Open this card on the device you made it on', description: 'That is where its edit key is saved.' });
            return;
        }
        track('lane_editor_open', { label: 'card', path: TRACK_PATH });
        setPhase('loading');
        try {
            const data = await call(pageId, token);
            const list = [...data.photos].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            originalOrder.current = list.map((photo) => photo.id);
            setRows(list.map((photo) => ({ id: photo.id, src: photo.url, year: photo.year, month: photo.month, caption: photo.caption })));
            setError('');
            setSaved(false);
            setPhase('open');
        } catch (err) {
            setPhase('idle');
            toast({ tone: 'error', title: 'Couldn’t open your photos', description: err.message });
        }
    };

    const save = async (edited) => {
        const token = readToken(pageId);
        const ids = edited.map((row) => row.id);
        const reordered = ids.some((id, index) => id !== originalOrder.current[index]);
        setPhase('saving');
        setError('');
        try {
            await call(pageId, token, {
                method: 'PUT',
                body: JSON.stringify({ items: edited, ...(reordered ? { order: ids } : {}) }),
            });
            track('lane_dates_saved', { label: `dated:${edited.filter((row) => row.year !== null).length}`, path: TRACK_PATH });
            onSaved?.({ items: edited, order: reordered ? ids : undefined });
            setSaved(true);
            setPhase('idle');
        } catch (err) {
            setError(err.message);
            setPhase('open');
        }
    };

    const open = phase === 'open' || phase === 'saving';

    return (
        <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-2 text-center" data-lane-owner="">
            <button
                type="button"
                onClick={openEditor}
                disabled={phase === 'loading'}
                aria-busy={phase === 'loading'}
                className="bgc-btn bgc-chip bgc-focus px-5 text-[15px] disabled:opacity-60"
            >
                <CalendarDays size={18} strokeWidth={1.75} aria-hidden="true" />
                {phase === 'loading' ? 'Opening your photos' : hasDates ? 'Edit years & captions' : 'Add years & captions'}
            </button>
            <p className="bgc-muted m-0 min-h-[1.25rem] text-sm" role="status">
                {saved ? (
                    memoryLane ? (
                        'Saved. Your memory lane is up to date.'
                    ) : (
                        <>
                            Saved. VIP cards show this as a memory lane.{' '}
                            <a href="?rehearse=vip" className="bgc-ink inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4">
                                See it as VIP
                            </a>
                        </>
                    )
                ) : null}
            </p>
            <MemoryLaneEditor
                open={open}
                onClose={() => setPhase((current) => (current === 'saving' ? current : 'idle'))}
                photos={rows}
                onSave={save}
                hintYear={hintYearFor({ birthdayDate, age })}
                canReorder
                saving={phase === 'saving'}
                error={error}
                saveLabel="Save"
            />
        </div>
    );
}

export { LaneOwnerButton };
