'use client';

import { useCallback, useState } from 'react';
import { X } from 'lucide-react';
import { Price } from '@/components/ui/Price';
import { PLAN_RANK, PREMIERE_ENABLED } from '@/lib/pricing';

/**
 * Owner nudges: one honest, dismissible line above the dock, at most one at a
 * time. Each is a plain fact about THIS card, never a timer:
 *   unopened  the recipient has not opened the card yet (no counted view) and
 *             the card is not on Premiere → add your voice before they do.
 *   photos    a free card with photos, and the cleanup cron will really take
 *             them down within 30 days (owner.photoExpiresAt is computed by
 *             the server from the cron's own rule: src/lib/cardDates.js).
 * A dismissal is remembered on this phone (localStorage), per card, per
 * nudge (the photos one per takedown date, so a new date can speak again).
 */
const PHOTO_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

function dismissKey(id, key) {
    return `bgen-nudge-${id}-${key}`;
}

function wasDismissed(id, key) {
    try { return !!localStorage.getItem(dismissKey(id, key)); } catch { return false; }
}

/** '21 Dec', in the viewer's own timezone. */
export function formatTakedown(iso) {
    try {
        const d = new Date(iso);
        return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    } catch {
        return '';
    }
}

/**
 * useOwnerNudge({ page, plan, owner }) → { kind, key, date? } | null, plus dismiss().
 * `owner` is the owner block of GET /api/birthday/[id] (null until it loads,
 * so nothing shows on a guess).
 */
export function useOwnerNudge({ page, plan, owner }) {
    const id = page?.id;
    const [, setTick] = useState(0);
    const [now] = useState(() => Date.now());

    const dismiss = useCallback((key) => {
        try { localStorage.setItem(dismissKey(id, key), '1'); } catch { }
        setTick((n) => n + 1);
    }, [id]);

    let nudge = null;
    if (id && owner) {
        const opened = !!owner.firstViewedAt || (Number(owner.viewCount) || 0) > 0;
        if (!opened && PREMIERE_ENABLED && PLAN_RANK[plan] < PLAN_RANK.premiere && !wasDismissed(id, 'unopened')) {
            nudge = { kind: 'unopened', key: 'unopened' };
        } else if (plan === 'free' && (Number(page?.photosCount) || 0) > 0 && owner.photoExpiresAt) {
            const at = new Date(owner.photoExpiresAt).getTime();
            const left = at - now;
            const key = `photos-${String(owner.photoExpiresAt).slice(0, 10)}`;
            if (Number.isFinite(at) && left > 0 && left <= PHOTO_WINDOW_MS && !wasDismissed(id, key)) {
                nudge = { kind: 'photos', key, date: formatTakedown(owner.photoExpiresAt) };
            }
        }
    }
    return { nudge, dismiss };
}

/**
 * OwnerNudge({ nudge, name, voiceSaved, onAddVoice, onHearIt, onKeepPhotos, onDismiss })
 *   unopened: '{name} hasn't opened it yet. Add your voice before they do. Same link.'
 *             → 'Add your voice' (setup sheet), or 'Hear it on the card' once a
 *             voice note is saved (the Premiere dress rehearsal).
 *   photos:   'Photos come down on {date}. Keep them forever · <VIP price>'
 *             → the VIP upgrade sheet.
 */
export default function OwnerNudge({ nudge, name = 'They', voiceSaved = false, onAddVoice, onHearIt, onKeepPhotos, onDismiss }) {
    if (!nudge) return null;
    const unopened = nudge.kind === 'unopened';
    return (
        <aside
            aria-label={unopened ? 'Tip: add your voice' : 'Tip: your photos'}
            className="bgc-solid pointer-events-auto relative w-full max-w-[460px] rounded-2xl px-3.5 py-3 pr-12 shadow-lift"
            style={{ borderColor: 'rgba(242, 193, 78, 0.55)' }}
        >
            <p className="m-0 text-sm font-semibold leading-snug">
                {unopened
                    ? `${name} hasn't opened it yet. Add your voice before they do. Same link.`
                    : `Photos come down on ${nudge.date}.`}
            </p>
            {unopened ? (
                <button type="button" onClick={voiceSaved ? onHearIt : onAddVoice} className="bgc-btn bgc-btn-ghost mt-2 h-11 px-4 text-sm">
                    {voiceSaved ? 'Hear it on the card' : 'Add your voice'}
                </button>
            ) : (
                <button type="button" onClick={onKeepPhotos} className="bgc-btn bgc-btn-gold mt-2 h-11 px-4 text-sm">
                    <span>Keep them forever · <Price tier="card_vip" /></span>
                </button>
            )}
            <button
                type="button"
                onClick={onDismiss}
                aria-label="Dismiss this tip"
                className="bgc-focus bgc-muted absolute right-1 top-1 grid h-11 w-11 place-items-center rounded-full"
            >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
        </aside>
    );
}
