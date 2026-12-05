'use client';

import { useEffect, useId, useState } from 'react';
import { Check, Ticket } from 'lucide-react';
import Button from '@/components/ui/Button';
import { canRedeemOn, redeemFailureCopy, redeemOnCard } from '@/lib/passClient';
import { PLAN_RANK } from '@/lib/pricing';
import { fetchOwnerCard } from '@/components/upsell/useCardCheckout';
import { resetPassHolderCache } from './usePassHolder';

/**
 * UseOnCard({ cardId, passKey, status, onUsed })
 *
 * The one-tap path for the buyer who came to /pass from a card (?card=<id>):
 * "Use on {name}'s card". It states plainly what will and will not happen:
 * nothing is used for a card that already has Premiere, and a phone that did
 * not make the card is told to open this on the one that did (the card's edit
 * token lives only there; the server checks it).
 *
 * `status` is the pass summary (cards already on it, remaining, validity).
 * `onUsed()` runs after a card was switched on, so the page refreshes the
 * count.
 */
// Button labels never wrap (a long recipient name would run off a 360px screen): cut it short there only.
const short = (text, max = 18) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

export default function UseOnCard({ cardId, passKey, status, onUsed }) {
    const titleId = useId();
    // undefined = loading, null = could not be read, object = the card
    const [card, setCard] = useState(undefined);
    const [phase, setPhase] = useState('idle');
    const [problem, setProblem] = useState('');
    const [done, setDone] = useState(null);

    useEffect(() => {
        let alive = true;
        fetchOwnerCard(cardId).then((data) => {
            if (alive) setCard(data);
        });
        return () => { alive = false; };
    }, [cardId]);

    const owner = canRedeemOn(cardId);
    const name = String(card?.page?.recipientName || '').trim();
    const label = name ? `${name}'s card` : 'this card';
    const buttonLabel = name ? `${short(name)}'s card` : 'this card';
    const onPass = (status?.cards || []).some((c) => c.id === cardId);
    const already = card && PLAN_RANK[card.plan] >= PLAN_RANK.premiere;
    const usable = status?.valid && status.remaining > 0;

    const use = async () => {
        if (phase === 'using') return;
        setPhase('using');
        setProblem('');
        const res = await redeemOnCard({ key: passKey, cardId });
        if (res.ok) {
            setDone({ already: res.already, remaining: res.remaining });
            setPhase('done');
            resetPassHolderCache();
            onUsed?.();
            return;
        }
        setPhase('idle');
        setProblem(redeemFailureCopy(res.error));
        if (res.error === 'pass_expired' || res.error === 'pass_limit') onUsed?.();
    };

    let body;
    if (done) {
        body = (
            <>
                <p className="flex items-center gap-2 text-[15px] font-semibold text-velvet-ink">
                    <Check size={18} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" />
                    {done.already ? `${label} already has Premiere. Nothing was used.` : `Premiere is on for ${label}.`}
                </p>
                <p className="mt-1 text-sm leading-snug text-velvet-muted text-pretty">
                    {done.already ? '' : `${done.remaining} cards left on your pass. `}
                    Same link, already live. Open the card to add your voice note, a film and a secret gift.
                </p>
                <Button as="link" href={`/b/${encodeURIComponent(cardId)}`} variant="vip" size="lg" fullWidth className="mt-3">
                    Open {buttonLabel}
                </Button>
            </>
        );
    } else if (onPass) {
        body = (
            <>
                <p className="text-[15px] font-semibold text-velvet-ink">{`${label[0].toUpperCase()}${label.slice(1)} is already on your pass.`}</p>
                <Button as="link" href={`/b/${encodeURIComponent(cardId)}`} variant="velvet" fullWidth className="mt-3">
                    Open {buttonLabel}
                </Button>
            </>
        );
    } else if (!owner) {
        body = (
            <p className="text-sm leading-snug text-velvet-muted text-pretty">
                {redeemFailureCopy('not_owner')}
            </p>
        );
    } else if (already) {
        body = (
            <>
                <p className="text-[15px] font-semibold text-velvet-ink">{`${label[0].toUpperCase()}${label.slice(1)} already has Premiere.`}</p>
                <p className="mt-1 text-sm leading-snug text-velvet-muted text-pretty">Nothing is used from your pass for a card that has it.</p>
                <Button as="link" href={`/b/${encodeURIComponent(cardId)}`} variant="velvet" fullWidth className="mt-3">
                    Open {buttonLabel}
                </Button>
            </>
        );
    } else if (!usable) {
        body = (
            <p className="text-sm leading-snug text-velvet-muted text-pretty">
                {redeemFailureCopy(status?.expired ? 'pass_expired' : 'pass_limit')}
            </p>
        );
    } else {
        body = (
            <>
                <p className="text-sm leading-snug text-velvet-muted text-pretty">
                    {status.remaining} of {status.limit} cards left. Premiere switches on in a moment, with no payment.
                </p>
                <Button variant="vip" size="lg" fullWidth className="mt-3" loading={phase === 'using'} disabled={card === undefined} onClick={use}>
                    {`Use on ${buttonLabel}`}
                </Button>
                {problem ? <p role="alert" className="mt-2.5 text-sm leading-snug text-[#F4A29A] text-pretty">{problem}</p> : null}
            </>
        );
    }

    return (
        <section aria-labelledby={titleId} data-pass-use={cardId} className="room-velvet rounded-sheet p-5 text-left text-velvet-ink sm:p-6">
            <h2 id={titleId} className="flex items-center gap-2 font-display text-xl font-bold leading-tight text-velvet-ink">
                <Ticket size={20} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" />
                Use it on this card
            </h2>
            <div className="mt-2">{body}</div>
        </section>
    );
}

export { UseOnCard };

