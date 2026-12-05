'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Ticket } from 'lucide-react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import { useInView } from '@/hooks/useInView';
import { canRedeemOn, redeemFailureCopy } from '@/lib/passClient';
import { formatLongDate } from '@/lib/passCalendar';
import { PASS_CARD_LIMIT, PLAN_RANK, PREMIERE_ENABLED } from '@/lib/pricing';
import { track } from '@/lib/track';
import { trackOnce } from '@/components/upsell/useCardCheckout';
import PassPrice from './PassPrice';
import { usePassHolder } from './usePassHolder';

/**
 * PassOffer({ card, currentPlan, checkout, placement = 'top'|'bottom' })
 *
 * The Birthday Pass inside the upgrade sheet (PlanPicker mounts it twice):
 *   placement 'top'     a pass HOLDER with cards left sees "Use my Birthday
 *                       Pass": Premiere on this card, no payment (it goes
 *                       through checkout.redeemPass, so the sheet shows the
 *                       same celebration as a paid upgrade).
 *   placement 'bottom'  everyone else sees a quiet row that opens /pass for
 *                       this card; a holder whose pass has ended or is used up
 *                       is told so, plainly.
 * Renders nothing for a card that is already Premiere or Group, while the
 * server cannot answer about a saved pass (never offer a second purchase on
 * a guess), and for a browser that did not make the card (it cannot prove
 * ownership, so the pass could not be used here anyway).
 */
export default function PassOffer({ card, currentPlan = 'free', checkout, placement = 'top' }) {
    const holder = usePassHolder();
    const titleId = useId();
    const rootRef = useRef(null);
    const inView = useInView(rootRef, { threshold: 0.25 });
    const [using, setUsing] = useState(false);
    const [problem, setProblem] = useState('');

    const cardId = card?.id || '';
    const eligible = PREMIERE_ENABLED && (PLAN_RANK[currentPlan] ?? 0) < PLAN_RANK.premiere;
    const summary = holder.phase === 'ok' ? holder.summary : null;
    const usable = !!summary && summary.valid && summary.remaining > 0;
    const owner = canRedeemOn(cardId);
    const name = String(card?.recipientName || '').trim();

    // 'top' shows the use button; 'bottom' shows the row. Exactly one is true when eligible.
    const showUse = eligible && usable && owner;
    const showRow = eligible && owner && holder.phase !== 'checking' && holder.phase !== 'retry' && !usable && (holder.phase === 'none' || !!summary);
    const visible = placement === 'top' ? showUse : showRow;

    // One impression per session per surface (label says which), when it is on screen.
    useEffect(() => {
        if (visible && inView) trackOnce('pass_view', { path: '/b/[id]', label: placement === 'top' ? 'sheet_use' : 'sheet' });
    }, [visible, inView, placement]);

    if (!visible) return null;

    const use = async () => {
        if (using || checkout.locked) return;
        setUsing(true);
        setProblem('');
        const res = await checkout.redeemPass(holder.key);
        setUsing(false);
        if (res?.ok) {
            if (res.already) toast({ title: 'Already Premiere', description: 'This card has it already, so nothing was used.', tone: 'neutral' });
            holder.refresh();
            return;
        }
        if (res?.error === 'busy') return;
        setProblem(redeemFailureCopy(res?.error));
        // The pass itself may have changed (ended, used up): look again.
        if (res?.error === 'pass_expired' || res?.error === 'pass_limit' || res?.error === 'pass_invalid') holder.refresh();
    };

    if (placement === 'top') {
        return (
            <section ref={rootRef} aria-labelledby={titleId} data-pass-offer="use" className="rounded-2xl border border-gold-400/50 bg-velvet-2 p-4 text-left">
                <p id={titleId} className="flex items-center gap-2 font-display text-lg font-bold leading-tight text-velvet-ink">
                    <Ticket size={18} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" />
                    Use your Birthday Pass
                </p>
                <p className="mt-1 text-sm leading-snug text-velvet-muted text-pretty">
                    {name ? `Premiere for ${name}'s card, with no payment. ` : 'Premiere for this card, with no payment. '}
                    {summary.remaining} of {summary.limit} cards left, valid until {formatLongDate(summary.expiresAt)}.
                </p>
                <Button
                    variant="vip"
                    size="lg"
                    fullWidth
                    className="mt-3"
                    loading={using}
                    disabled={checkout.locked}
                    onClick={use}
                >
                    Use my Birthday Pass
                </Button>
                {problem ? <p role="alert" className="mt-2.5 text-sm leading-snug text-[#F4A29A] text-pretty">{problem}</p> : null}
            </section>
        );
    }

    // The quiet row. A holder with nothing left hears why; a new buyer hears the offer.
    let line = `Premiere on every card you make for a year, up to ${PASS_CARD_LIMIT} cards. One payment, no account.`;
    let cta = 'See the Birthday Pass';
    if (summary && summary.expired) {
        line = `Your Birthday Pass ended on ${formatLongDate(summary.expiresAt)}. Cards you used it on keep Premiere.`;
        cta = 'Get a new pass';
    } else if (summary && summary.remaining <= 0) {
        line = `Your Birthday Pass is fully used (${summary.used} of ${summary.limit} cards). Those cards keep Premiere.`;
        cta = 'Get a new pass';
    }

    return (
        <section ref={rootRef} aria-labelledby={titleId} data-pass-offer="row" className="rounded-2xl border border-velvet-line bg-velvet-2 p-4 text-left">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h4 id={titleId} className="flex items-center gap-2 font-display text-xl font-bold leading-tight tracking-[-0.02em] text-velvet-ink">
                        Birthday Pass
                        <Ticket size={20} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" />
                    </h4>
                    <p className="mt-0.5 text-sm leading-snug text-velvet-muted text-pretty">{line}</p>
                </div>
                {!summary ? (
                    <span className="shrink-0 font-display text-2xl font-extrabold leading-none tabular-nums text-velvet-ink">
                        <PassPrice />
                    </span>
                ) : null}
            </div>
            <Button
                as="link"
                href={cardId ? `/pass?card=${encodeURIComponent(cardId)}` : '/pass'}
                variant="velvet"
                fullWidth
                className="mt-3"
                onClick={() => track('cta_click', { label: 'pass_sheet', path: '/b/[id]' })}
            >
                {cta}
            </Button>
        </section>
    );
}

export { PassOffer };
