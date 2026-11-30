'use client';

import { useId, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { usePrice } from '@/hooks/usePrice';
import { groupSplit } from '@/lib/pricing';

const MIN = 2;
const MAX = 30;

/**
 * GroupSplitStepper: "People signing" −/+ (2–30, default 6) and the honest
 * split of the Group card price ("≈ ₹25 each"), computed from pricing.js in
 * the buyer's region. Friends settle up among themselves; we never collect
 * money from contributors.
 */
export default function GroupSplitStepper({ initial = 6 }) {
    const [n, setN] = useState(Math.min(MAX, Math.max(MIN, initial)));
    const { region } = usePrice();
    const split = groupSplit(n, region);
    const labelId = useId();

    const btn = 'press inline-flex h-11 w-11 items-center justify-center rounded-full border border-velvet-line bg-velvet-3 text-velvet-ink transition-colors duration-160 hover:bg-velvet-ink/10 disabled:opacity-40';

    return (
        <div className="rounded-2xl border border-velvet-line bg-velvet/60 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3">
                <p id={labelId} className="whitespace-nowrap text-[15px] font-medium text-velvet-ink">People signing</p>
                <div role="group" aria-labelledby={labelId} className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                    <button type="button" className={btn} onClick={() => setN((v) => Math.max(MIN, v - 1))} disabled={n <= MIN} aria-label="Fewer people">
                        <Minus size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                    <output className="w-8 text-center font-display text-xl font-bold tabular-nums text-velvet-ink" aria-live="polite">
                        {n}
                    </output>
                    <button type="button" className={btn} onClick={() => setN((v) => Math.min(MAX, v + 1))} disabled={n >= MAX} aria-label="More people">
                        <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                </div>
            </div>
            <p className="mt-3 font-display text-2xl font-extrabold tabular-nums text-gold-300" aria-live="polite">
                ≈ {split.each} each
            </p>
            <p className="mt-1 text-sm text-velvet-muted">Friends settle up among themselves.</p>
        </div>
    );
}

export { GroupSplitStepper };
