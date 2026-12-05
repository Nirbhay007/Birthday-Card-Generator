'use client';

import { cn } from '@/lib/utils';
import { usePrice } from '@/hooks/usePrice';

/**
 * Price({ tier, upgradeFrom, className })
 *
 * <span class="whitespace-nowrap tabular-nums" data-price-tier={tier}>. Server HTML and the first
 * client render show the INR label; after mount it switches to the buyer's
 * region (timezone or the PriceToggle override). With `upgradeFrom` (a plan
 * id) it shows only the difference ("₹50"), or "Included" when the card
 * already has that plan.
 */
export function Price({ tier, upgradeFrom, className }) {
    const { price, upgrade } = usePrice();
    let label = '';
    if (upgradeFrom && upgradeFrom !== 'free') {
        const q = upgrade(tier, upgradeFrom);
        label = q ? (q.included ? 'Included' : q.label) : '';
    } else {
        label = price(tier)?.label || '';
    }
    return (
        <span className={cn('whitespace-nowrap tabular-nums', className)} data-price-tier={tier}>
            {label}
        </span>
    );
}

/**
 * PriceToggle({ className, tone = 'paper'|'velvet' })
 *
 * Small text button: "Paying from outside India? Show USD" / "In India? Show ₹".
 * Persists the choice (setRegionOverride) and dispatches 'bgen:region'.
 */
export function PriceToggle({ className, tone = 'paper' }) {
    const { region, setRegion } = usePrice();
    const intl = region === 'INTL';
    return (
        <button
            type="button"
            onClick={() => setRegion(intl ? 'IN' : 'INTL')}
            className={cn(
                'inline-flex min-h-[44px] items-center text-sm underline decoration-1 underline-offset-4',
                tone === 'velvet'
                    ? 'text-velvet-muted decoration-velvet-muted/50 hover:text-velvet-ink'
                    : 'text-muted decoration-ink/25 hover:text-ink',
                className,
            )}
        >
            {intl ? 'In India? Show ₹' : 'Paying from outside India? Show USD'}
        </button>
    );
}

export default Price;
