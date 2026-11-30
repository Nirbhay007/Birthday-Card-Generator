import Link from 'next/link';
import { Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { REFUND_LIVE, REFUND_POLICY, TRUST } from '@/lib/pricing';

const TONES = {
    velvet: {
        chip: 'border-velvet-line bg-velvet-ink/[0.04] text-velvet-ink',
        sub: 'text-velvet-muted',
        link: 'text-velvet-ink decoration-velvet-muted/60 hover:decoration-velvet-ink',
        icon: 'text-gold-300',
    },
    paper: {
        chip: 'border-line bg-surface text-ink',
        sub: 'text-muted',
        link: 'text-ink decoration-ink/30 hover:decoration-ink',
        icon: 'text-success',
    },
};

// The flag lives in pricing.js (one source); re-exported for older imports.
export { REFUND_LIVE };

/**
 * TrustRow({ tone = 'velvet'|'paper', compact = false, showRefund = REFUND_LIVE })
 *
 * Hook-free. Payment-method chips as text (never logos), the one-time line,
 * and the refund line linking to /refund-policy (only while the refund
 * promise is live: REFUND_POLICY enabled AND ownerConfirmed).
 */
export default function TrustRow({ tone = 'velvet', compact = false, showRefund = REFUND_LIVE, className }) {
    const t = TONES[tone] || TONES.velvet;
    const refund = showRefund && REFUND_LIVE;
    const chip = cn('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium leading-none', t.chip);

    return (
        <div className={cn('flex flex-col gap-3', compact && 'gap-2', className)}>
            <ul className="flex flex-wrap items-center gap-2" aria-label="Payment options">
                <li className={chip}>{TRUST.methods}</li>
                {!compact ? <li className={chip}>{TRUST.more}</li> : null}
                <li className={chip}>
                    <Lock size={13} strokeWidth={1.75} aria-hidden="true" className={t.icon} />
                    {TRUST.secured}
                </li>
            </ul>
            {!compact ? <p className={cn('text-sm leading-snug', t.sub)}>{TRUST.oneTime}</p> : null}
            {refund ? (
                <p className={cn('-my-2 text-sm leading-snug', t.sub)}>
                    {/* 44px tap target without adding visual height to the row. */}
                    <Link href="/refund-policy" className={cn('inline-flex min-h-[44px] items-center underline decoration-1 underline-offset-4', t.link)}>
                        {REFUND_POLICY.line}
                    </Link>
                </p>
            ) : null}
        </div>
    );
}

export { TrustRow };
