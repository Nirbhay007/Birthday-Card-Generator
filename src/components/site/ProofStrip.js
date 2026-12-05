'use client';

import { useEffect, useState } from 'react';
import { Gift, Heart, Lock, Smartphone, Sparkles, UserRound } from 'lucide-react';
import CountUp from '@/components/ui/CountUp';
import { usePrice } from '@/hooks/usePrice';
import { cn } from '@/lib/utils';
import { TRUST } from '@/lib/pricing';

/*
 * Social proof, honestly: only real numbers from /api/public-stats, rounded
 * DOWN and shown only above a threshold (DESIGN.md §12). Until the stats
 * arrive, or when no number clears its threshold, the strip shows the static
 * facts instead. At least 56px tall in every state (the usual one or two rows
 * fit exactly), and it grows instead of clipping when a row wraps further
 * (large text sizes), so no row is ever cut off.
 */
const floorTo = (n, step) => Math.floor((Number(n) || 0) / step) * step;

function statItems(stats) {
    if (!stats || stats.success === false) return [];
    const items = [];
    const cards = floorTo(stats.last30Days?.cards, 100);
    if (cards >= 500) items.push({ id: 'cards', icon: Gift, n: cards, label: 'birthday cards made in the last 30 days' });
    const loves = floorTo(stats.totals?.loves, 100);
    if (loves >= 500) items.push({ id: 'loves', icon: Heart, n: loves, label: 'loves sent' });
    // Distinct cards with a paid plan (a card upgraded twice counts once), so
    // the label says what is counted: cards, not people.
    const upgrades = floorTo(stats.totals?.cardsUpgraded, 10);
    if (upgrades >= 100) items.push({ id: 'upgrades', icon: Sparkles, n: upgrades, label: 'cards upgraded' });
    return items.slice(0, 3);
}

// UPI is only promised to visitors paying in India (usePrice region); everyone
// else gets the region-neutral "Pay only if you upgrade".
const factsFor = (region) => [
    { id: 'signup', icon: UserRound, label: 'No signup' },
    { id: 'upi', icon: Smartphone, label: region === 'INTL' ? 'Pay only if you upgrade' : 'Pay by UPI only if you upgrade' },
    { id: 'razorpay', icon: Lock, label: TRUST.secured },
];

const plus = (n) => {
    const v = Math.round(Math.abs(Number(n) || 0));
    const s = String(v);
    if (s.length <= 3) return s;
    return `${s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${s.slice(-3)}`;
};

export default function ProofStrip() {
    const [items, setItems] = useState([]);
    const { region } = usePrice();

    useEffect(() => {
        let cancelled = false;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const load = () => {
            fetch('/api/public-stats', { signal: controller?.signal })
                .then((r) => (r.ok ? r.json() : null))
                .then((data) => {
                    if (cancelled) return;
                    const next = statItems(data);
                    if (next.length) setItems(next);
                })
                .catch(() => { });
        };
        let idleId = 0;
        let t = 0;
        if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(load, { timeout: 3000 });
        else t = window.setTimeout(load, 1500);
        return () => {
            cancelled = true;
            controller?.abort();
            if (idleId) window.cancelIdleCallback?.(idleId);
            window.clearTimeout(t);
        };
    }, []);

    const showStats = items.length > 0;

    return (
        <section aria-label="BirthdayGen at a glance" className="border-y border-line bg-surface/60">
            <div className="mx-auto flex min-h-14 max-w-6xl items-center justify-center px-4 py-2 sm:px-6">
                <ul
                    key={showStats ? 'stats' : 'facts'}
                    className={cn(
                        'flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-center text-[13px] leading-[18px] text-muted sm:gap-x-5 sm:text-sm',
                        showStats && 'bg-toast-in',
                    )}
                >
                    {showStats
                        ? items.map((item) => {
                            const Icon = item.icon;
                            return (
                                <li key={item.id} className="inline-flex max-w-full items-center gap-1.5">
                                    <Icon className="h-3.5 w-3.5 shrink-0 text-brand-600" strokeWidth={1.75} aria-hidden="true" />
                                    <span>
                                        <span className="font-semibold text-ink">
                                            <CountUp to={item.n} format={plus} />+
                                        </span>{' '}
                                        {item.label}
                                    </span>
                                </li>
                            );
                        })
                        : factsFor(region).map((f) => {
                            const Icon = f.icon;
                            return (
                                <li key={f.id} className="inline-flex max-w-full items-center gap-1.5">
                                    <Icon className="h-3.5 w-3.5 shrink-0 text-brand-600" strokeWidth={1.75} aria-hidden="true" />
                                    {f.label}
                                </li>
                            );
                        })}
                </ul>
            </div>
        </section>
    );
}

export { ProofStrip };
