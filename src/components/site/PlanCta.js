'use client';

import { ArrowRight } from 'lucide-react';
import Button from '@/components/ui/Button';
import { usePrice } from '@/hooks/usePrice';
import { formatMoney } from '@/lib/pricing';
import { track } from '@/lib/track';
import { clearPlanIntent, scrollToCreate, writePrefill } from '@/lib/prefill';

const LABELS = {
    free: 'Create a free card',
    vip: 'Start with VIP looks',
    premiere: 'Start a Premiere card',
    group: 'Start a group card',
};

/**
 * PlanCta({ plan, size, className }): the pricing-room CTAs.
 * Every plan starts the same way: make the card first (#create), unlock
 * after. Paid plans record the plan intent through writePrefill; the free
 * CTA clears any earlier intent. A real link to #create, so it works before
 * hydration too.
 */
export default function PlanCta({ plan = 'free', size = 'md', className }) {
    const paid = plan !== 'free';
    const onClick = (e) => {
        e.preventDefault();
        if (paid) writePrefill({ plan, source: 'pricing' });
        else clearPlanIntent();
        track('pricing_tier_click', { path: `/#pricing#${plan}` });
        scrollToCreate();
    };
    return (
        <Button
            as="a"
            href="#create"
            variant={paid ? 'vip' : 'velvet'}
            size={size}
            fullWidth
            className={className}
            onClick={onClick}
            trailing={paid ? <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" /> : null}
        >
            {LABELS[plan] || LABELS.free}
        </Button>
    );
}

/** "₹0" / "$0" in the buyer's region (server HTML: ₹0). */
export function FreePrice({ className }) {
    const { region } = usePrice();
    return <span className={className} data-price-tier="free">{formatMoney(0, region === 'INTL' ? 'USD' : 'INR')}</span>;
}

export { PlanCta };
