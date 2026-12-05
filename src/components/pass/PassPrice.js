'use client';

import { cn } from '@/lib/utils';
import { usePrice } from '@/hooks/usePrice';

/**
 * PassPrice({ className })
 *
 * The Birthday Pass price in the buyer's region ("₹299" / "$9.99"), from
 * pricing.js. <Price tier="pass"> would do the same, but it goes through
 * region.js's fixed price table, which has no 'pass' row: this reads
 * upgradeQuote() (the pricing.js path usePrice().upgrade already uses), so a
 * new tier can never crash a page. Server HTML and the first client render
 * are INR, like <Price/>.
 */
export default function PassPrice({ className }) {
    const { upgrade } = usePrice();
    const quote = upgrade('pass', 'free');
    return (
        <span className={cn('whitespace-nowrap tabular-nums', className)} data-price-tier="pass">
            {quote?.label || ''}
        </span>
    );
}

export { PassPrice };
