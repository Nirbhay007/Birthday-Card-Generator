'use client';

import { Clock, Flame, Eye } from 'lucide-react';

function sameDay(a, b) {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "12:03 AM" today, otherwise "2 Dec, 12:03 AM" — in the owner's local time. */
export function receiptTime(iso, now = new Date()) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    if (sameDay(d, now)) return time;
    const day = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    return `${day}, ${time}`;
}

/**
 * OpenReceipt({ openReceipt, group, owner, viewCount, loading })
 *
 * Owner-only. Data comes from the owner fetch in BirthdayExperience
 * (GET /api/birthday/{id} with x-edit-token → { owner: { firstViewedAt,
 * candleBlownAt, viewCount, ... } }).
 * - Premiere: "Opened 12:03 AM · Candles blown 12:04 AM" or "Not opened yet".
 * - Group: the link goes to everyone who signs, so the first visit is not
 *   necessarily the birthday person's: "First opened 12:03 AM · N views" and
 *   "Candles first blown 12:04 AM".
 * - Free/VIP: "Opened ✓ · N views"; once there is a view to tease, a quiet
 *   "See exactly when they open it with Premiere".
 */
export default function OpenReceipt({ openReceipt = false, group = false, owner = null, viewCount = 0, loading = false }) {
    const views = Number(owner?.viewCount ?? viewCount) || 0;
    const opened = owner?.firstViewedAt || null;
    const blown = owner?.candleBlownAt || null;
    const viewsLabel = `${views} ${views === 1 ? 'view' : 'views'}`;

    if (loading) {
        return <p className="bgc-muted m-0 text-sm" aria-busy="true">Checking if they&rsquo;ve opened it&hellip;</p>;
    }

    if (openReceipt) {
        if (!opened && views === 0) {
            return (
                <p className="m-0 flex items-center gap-1.5 text-sm font-semibold">
                    <Clock size={16} strokeWidth={1.75} className="bgc-muted shrink-0" aria-hidden="true" />
                    Not opened yet
                </p>
            );
        }
        let openedLabel = `Opened · ${viewsLabel}`;
        if (opened) openedLabel = group ? `First opened ${receiptTime(opened)} · ${viewsLabel}` : `Opened ${receiptTime(opened)}`;
        return (
            <p className="m-0 flex flex-col gap-1 text-sm font-semibold min-[420px]:flex-row min-[420px]:flex-wrap min-[420px]:items-center min-[420px]:gap-x-2">
                <span className="inline-flex items-center gap-1.5">
                    <Eye size={16} strokeWidth={1.75} className="bgc-ink shrink-0" aria-hidden="true" />
                    {openedLabel}
                </span>
                {blown ? (
                    <>
                        <span className="bgc-muted hidden min-[420px]:inline" aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1.5">
                            <Flame size={16} strokeWidth={1.75} className="bgc-ink shrink-0" aria-hidden="true" />
                            {group ? 'Candles first blown' : 'Candles blown'} {receiptTime(blown)}
                        </span>
                    </>
                ) : null}
            </p>
        );
    }

    return (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p className="m-0 flex items-center gap-1.5 text-sm font-semibold">
                {views > 0 ? (
                    <>
                        <Eye size={16} strokeWidth={1.75} className="bgc-ink shrink-0" aria-hidden="true" />
                        Opened ✓ · {viewsLabel}
                    </>
                ) : (
                    <>
                        <Clock size={16} strokeWidth={1.75} className="bgc-muted shrink-0" aria-hidden="true" />
                        Not opened yet
                    </>
                )}
            </p>
            {views > 0 ? (
                <button
                    type="button"
                    onClick={() => {
                        try { window.dispatchEvent(new CustomEvent('vip:open', { detail: { plan: 'premiere', source: 'receipt' } })); } catch { }
                    }}
                    className="bgc-muted min-h-[44px] text-left text-sm underline decoration-1 underline-offset-4"
                >
                    See exactly when they open it with Premiere
                </button>
            ) : null}
        </div>
    );
}
