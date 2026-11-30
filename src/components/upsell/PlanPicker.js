'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { Check, ChevronDown, LifeBuoy, Pause, Play, Receipt, RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { PriceToggle } from '@/components/ui/Price';
import PlanCard, { PlanGlyph } from '@/components/pricing/PlanCard';
import TrustRow from '@/components/pricing/TrustRow';
import { usePrice } from '@/hooks/usePrice';
import { useInView } from '@/hooks/useInView';
import { COUNTS, PLANS, PLAN_RANK, PLAN_TO_TIER, PREMIERE_ENABLED, TIER_TO_PLAN, formatMoney } from '@/lib/pricing';
import { DUR, EASE, SPRING } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { supportWhatsAppUrl } from '@/lib/supportContact';
import FilmTeaser from './FilmTeaser';
import { planPath, trackOnce } from './useCardCheckout';

const LADDER = ['vip', 'premiere', 'group'];

// One-line "what you get" for compact rows, so plans compare without expanding.
const HIGHLIGHTS = {
    vip: `All ${COUNTS.looks} looks, ${COUNTS.songs} songs and every photo, kept forever.`,
    premiere: 'Opens at 12:00 AM, plays your voice, and comes with a birthday film.',
    // Not a repeat of the tagline ('Everyone signs one card').
    group: 'A contributor link and a wishes wall, plus everything in Premiere.',
};
const SPLIT_FRIENDS = 6;

/** Button copy: full price for a free card, "+difference" for an upgrade. */
export function planCtaLabel(plan, quote) {
    const price = quote ? (quote.isUpgrade ? `+${quote.label}` : quote.label) : '';
    if (plan === 'vip') return `Upgrade to VIP · ${price}`;
    if (plan === 'premiere') return quote?.isUpgrade ? `Go Premiere · ${price}` : `Upgrade to Premiere · ${price}`;
    return `Make it a group card · ${price}`;
}

/** '₹149 ÷ 6 ≈ ₹25 each' for whatever this card would pay. */
export function splitLine(quote, friends = SPLIT_FRIENDS) {
    if (!quote) return '';
    const eachMinor = quote.currency === 'INR'
        ? Math.round(quote.minor / friends / 100) * 100
        : Math.round(quote.minor / friends);
    // "+₹100 ÷ 6" reads like arithmetic on a sign; say what is being split.
    const total = quote.isUpgrade ? `${quote.label} upgrade` : quote.label;
    return `${total} ÷ ${friends} ≈ ${formatMoney(eachMinor, quote.currency)} each`;
}

/** The pay-the-difference line under a price. */
function differenceNote(quote, currentPlan) {
    if (!quote?.isUpgrade) return 'One-time, for this card';
    return `You already have ${PLANS[currentPlan]?.name || 'a plan'}, so you pay only the difference.`;
}

function SavedVoiceNote({ url }) {
    const audioRef = useRef(null);
    const [playing, setPlaying] = useState(false);
    const duck = (on) => {
        try { window.dispatchEvent(new CustomEvent('bgen:audio_duck', { detail: { on } })); } catch { }
    };
    useEffect(() => () => {
        const audio = audioRef.current;
        if (audio && !audio.paused) {
            audio.pause();
            // The element's own pause event never reaches React after unmount:
            // release the duck here, or the card's song stays at 15%.
            duck(false);
        }
    }, []);
    const toggle = async () => {
        const audio = audioRef.current;
        if (!audio) return;
        if (!audio.paused) {
            audio.pause();
            return;
        }
        try {
            duck(true);
            await audio.play();
        } catch {
            duck(false);
        }
    };
    return (
        <div className="flex w-full items-center gap-3 rounded-2xl border border-velvet-line bg-velvet-2 p-3">
            <button
                type="button"
                onClick={toggle}
                aria-pressed={playing}
                className="press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-velvet-ink/50 text-velvet-ink hover:bg-velvet-ink/10"
            >
                {playing
                    ? <Pause size={18} strokeWidth={1.75} aria-hidden="true" />
                    : <Play size={18} strokeWidth={1.75} aria-hidden="true" className="translate-x-px" />}
                <span className="sr-only">Hear your voice note</span>
            </button>
            <div className="min-w-0 text-left">
                <p className="text-[15px] font-semibold leading-tight text-velvet-ink" aria-hidden="true">Hear your voice note</p>
                <p className="mt-0.5 text-sm leading-snug text-velvet-muted">Saved. It plays when they open the card, with Premiere.</p>
            </div>
            <audio
                ref={audioRef}
                src={url}
                preload="none"
                className="hidden"
                onPlay={() => setPlaying(true)}
                onPause={() => { setPlaying(false); duck(false); }}
                onEnded={() => { setPlaying(false); duck(false); }}
            />
        </div>
    );
}

/** Inline checkout state for the plan whose button was pressed. */
export function CheckoutStatus({ checkout, tier, onRetry }) {
    if (checkout.tier !== tier) return null;
    const { state, returnWait, pendingCopy, error } = checkout;

    if (state === 'failed' && error) {
        const test = error.reason === 'Test activation failed';
        return (
            <div role="alert" className="mt-3 rounded-2xl border border-danger/40 bg-[#2a1412] p-4 text-left">
                <p className="text-[15px] leading-snug text-velvet-ink text-pretty">
                    {test
                        ? 'Test activation failed. Nothing was charged.'
                        : `Payment didn't go through: ${error.reason}. Nothing was charged.`}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Button variant="vip" onClick={onRetry} leading={<RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />}>
                        Try again
                    </Button>
                    {!test ? (
                        <span className="text-sm leading-snug text-velvet-muted text-pretty">UPI, cards and netbanking are all in checkout.</span>
                    ) : null}
                </div>
            </div>
        );
    }

    if (state === 'stuck') {
        const plan = PLANS[TIER_TO_PLAN[tier]]?.name || 'upgrade';
        const id = checkout.paymentId || '';
        const help = supportWhatsAppUrl(`Hi! I paid for ${plan} on my BirthdayGen card but it has not switched on.${id ? ` Payment ID: ${id}` : ''}`);
        return (
            <div role="alert" className="mt-3 rounded-2xl border border-gold-400/40 bg-velvet-2 p-4 text-left">
                <p className="text-[15px] font-semibold leading-snug text-velvet-ink text-pretty">Your payment reached us. Switching it on needs a hand from us.</p>
                <p className="mt-1.5 text-sm leading-snug text-velvet-muted text-pretty">
                    Please don&apos;t pay again.{' '}
                    {id ? <>Your payment ID is <span className="select-all font-mono text-velvet-ink">{id}</span>. </> : null}
                    Send it to us and we&apos;ll switch {plan} on for you. Opening this card again later also picks it up.
                </p>
                <a
                    href={help || '/contact'}
                    {...(help ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                    className="press mt-2 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-velvet-ink underline decoration-velvet-muted/60 underline-offset-4 hover:decoration-velvet-ink"
                >
                    <LifeBuoy size={16} strokeWidth={1.75} aria-hidden="true" />
                    {help ? 'Message support on WhatsApp' : 'Contact support'}
                </a>
            </div>
        );
    }

    if (state === 'checkout' && returnWait) {
        return (
            <div role="status" className="mt-3 rounded-2xl border border-velvet-line bg-velvet-2 p-4">
                <div className="skeleton-sheen flex flex-col gap-2 rounded-xl" aria-hidden="true">
                    <span className="skeleton h-3 w-3/4" />
                    <span className="skeleton h-3 w-1/2" />
                </div>
                <p className="mt-3 flex items-center gap-2 text-[15px] font-semibold text-velvet-ink">
                    <FlameSpinner size={16} tone="gold" />
                    Confirming with your bank…
                </p>
                <p className="mt-1 text-sm leading-snug text-velvet-muted text-pretty">{pendingCopy || 'If money left your account, your upgrade turns on by itself. You can close this; we keep checking.'}</p>
            </div>
        );
    }

    if (state === 'pending') {
        return (
            <div role="status" className="mt-3 rounded-2xl border border-gold-400/40 bg-velvet-2 p-4">
                <p className="flex items-start gap-2 text-[15px] leading-snug text-velvet-ink text-pretty">
                    <FlameSpinner size={16} tone="gold" className="mt-0.5" />
                    <span>{pendingCopy}</span>
                </p>
            </div>
        );
    }

    if (state === 'idle' && checkout.notice) {
        return <p role="status" className="mt-3 text-center text-sm leading-snug text-velvet-muted text-pretty">{checkout.notice}</p>;
    }

    let line = '';
    if (state === 'creating') line = 'Opening secure checkout…';
    else if (state === 'checkout') line = 'Checkout is open. Finish paying there; this sheet waits for you.';
    else if (state === 'verifying') line = 'Switching it on…';
    if (!line) return null;
    return <p role="status" className="mt-3 text-center text-sm leading-snug text-velvet-muted">{line}</p>;
}

function ReceiptEmail({ contact, onContactChange, error, onClearError }) {
    const [open, setOpen] = useState(false);
    const panelId = useId();
    const inputId = useId();
    const email = String(contact?.email || '');
    const expanded = open || !!error;

    return (
        <div>
            <button
                type="button"
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={() => setOpen((v) => !v)}
                className="press inline-flex min-h-[44px] items-center gap-2 rounded-full text-sm font-semibold text-velvet-ink"
            >
                <Receipt size={16} strokeWidth={1.75} aria-hidden="true" className="text-velvet-muted" />
                {email && !expanded ? `Receipt goes to ${email}` : 'Add receipt email (optional)'}
                <ChevronDown
                    size={16}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className={cn('text-velvet-muted transition-transform duration-240 ease-expo motion-reduce:transition-none', expanded && 'rotate-180')}
                />
            </button>
            {expanded ? (
                <div id={panelId} className="mt-2 flex flex-col gap-1.5">
                    <label htmlFor={inputId} className="text-sm font-medium text-velvet-muted">Email for your payment receipt</label>
                    <input
                        id={inputId}
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={`${panelId}-hint`}
                        onChange={(e) => {
                            onContactChange({ ...contact, email: e.target.value });
                            if (error) onClearError?.();
                        }}
                        className={cn(
                            'h-[52px] w-full rounded-xl border bg-velvet-3 px-4 text-base text-velvet-ink placeholder:text-velvet-muted/70',
                            'focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300',
                            error ? 'border-danger' : 'border-velvet-line',
                        )}
                    />
                    <p id={`${panelId}-hint`} className={cn('text-sm leading-snug', error ? 'text-[#F4A29A]' : 'text-velvet-muted')} role={error ? 'alert' : undefined}>
                        {error || 'We email the payment confirmation here. No newsletters.'}
                    </p>
                </div>
            ) : null}
        </div>
    );
}

/**
 * PlanPicker({ card, currentPlan, recommended, badge, selected, onSelect, checkout,
 *              contact, onContactChange, ownerVoiceUrl })
 *
 * Recommended plan first and expanded; the others compact. EVERY plan keeps
 * its own button (so /Upgrade to VIP/ is always present on a free card); a
 * plan the card already has shows "Included". All buttons are disabled while
 * a checkout is creating / open / verifying / pending.
 */
export default function PlanPicker({
    card,
    currentPlan = 'free',
    recommended,
    badge,
    selected,
    onSelect,
    checkout,
    contact,
    onContactChange,
    ownerVoiceUrl = null,
}) {
    const reduce = useReducedMotion();
    const { upgrade, region } = usePrice();
    const rootRef = useRef(null);
    const inView = useInView(rootRef, { threshold: 0.25 });

    const rank = PLAN_RANK[currentPlan] ?? 0;
    const offered = LADDER.filter((p) => (p !== 'premiere' || PREMIERE_ENABLED));
    const open = offered.filter((p) => PLAN_RANK[p] > rank);
    const included = offered.filter((p) => PLAN_RANK[p] <= rank);
    const first = open.includes(recommended) ? recommended : open[0];
    const order = first ? [first, ...open.filter((p) => p !== first)] : [];
    const expanded = open.includes(selected) ? selected : first;

    useEffect(() => {
        if (inView && first) trackOnce('plan_view', { path: planPath(first) });
    }, [inView, first]);

    const choose = (plan) => {
        if (plan === expanded) return;
        const q = upgrade(PLAN_TO_TIER[plan], currentPlan);
        track('plan_select', { path: planPath(plan), amount: q ? q.minor / 100 : undefined });
        onSelect?.(plan);
    };

    const fade = reduce
        ? { initial: false }
        : { initial: { opacity: 0 }, animate: { opacity: 1, transition: { duration: DUR.state, ease: EASE.out } } };

    const ctaFor = (plan, { full }) => {
        const tier = PLAN_TO_TIER[plan];
        const quote = upgrade(tier, currentPlan);
        const active = checkout.tier === tier && checkout.busy;
        return (
            <div>
                <Button
                    variant={full ? 'vip' : 'velvet'}
                    size={full ? 'lg' : 'md'}
                    fullWidth
                    loading={active}
                    disabled={checkout.locked}
                    onClick={() => checkout.start(tier)}
                >
                    {planCtaLabel(plan, quote)}
                </Button>
                <CheckoutStatus checkout={checkout} tier={tier} onRetry={() => checkout.start(tier)} />
            </div>
        );
    };

    const premierePreview = (
        <div className="flex w-full flex-col gap-2.5">
            <FilmTeaser
                card={card}
                unlockLabel={planCtaLabel('premiere', upgrade('card_premiere', currentPlan)).replace(/^Upgrade to Premiere/, 'Unlock Premiere')}
                onUnlock={() => checkout.start('card_premiere')}
            />
            {ownerVoiceUrl ? <SavedVoiceNote url={ownerVoiceUrl} /> : null}
        </div>
    );

    return (
        <div ref={rootRef} className="flex flex-col gap-3" data-inview={inView ? 'true' : 'false'}>
            <LayoutGroup>
                {order.map((plan) => {
                    const tier = PLAN_TO_TIER[plan];
                    const quote = upgrade(tier, currentPlan);
                    const isOpen = plan === expanded;
                    const isRec = plan === first && plan === recommended;
                    const p = PLANS[plan];

                    if (isOpen) {
                        // Group: the card already says "Everything in Premiere, plus:",
                        // so swap that bullet out and use a region-aware split line.
                        const outcomes = plan === 'group'
                            ? [...p.outcomes.slice(0, 4).filter((line) => !/^Everything in /.test(line)), splitLine(quote)]
                            : undefined;
                        return (
                            <motion.div key={plan} layout={reduce ? false : 'position'} transition={SPRING.snappy} {...fade}>
                                <PlanCard
                                    plan={plan}
                                    tone="sheet"
                                    headingLevel={4}
                                    emphasis={isRec}
                                    badge={isRec ? badge : undefined}
                                    outcomes={outcomes}
                                    preview={plan === 'premiere' ? premierePreview : undefined}
                                    priceSlot={(
                                        <span className="flex flex-col gap-2">
                                            <span className="text-[2.5rem]">{quote?.isUpgrade ? `+${quote.label}` : quote?.label}</span>
                                            <span className="font-sans text-sm font-normal leading-snug text-velvet-muted text-pretty">
                                                {differenceNote(quote, currentPlan)}
                                            </span>
                                        </span>
                                    )}
                                    cta={ctaFor(plan, { full: true })}
                                />
                            </motion.div>
                        );
                    }

                    return (
                        <motion.article
                            key={plan}
                            layout={reduce ? false : 'position'}
                            transition={SPRING.snappy}
                            data-plan={plan}
                            className="rounded-2xl border border-velvet-line bg-velvet-2 p-4"
                        >
                            <button
                                type="button"
                                aria-expanded={false}
                                onClick={() => choose(plan)}
                                className="press -m-1 flex w-[calc(100%+0.5rem)] items-start gap-3 rounded-xl p-1 text-left"
                            >
                                <span className="min-w-0 flex-1">
                                    <span className="flex items-center gap-2">
                                        <span className="font-display text-xl font-bold leading-tight tracking-[-0.02em] text-velvet-ink">{p.name}</span>
                                        <PlanGlyph plan={plan} className={p.icon === 'flame' ? 'text-flame' : 'text-gold-300'} />
                                    </span>
                                    <span className="mt-0.5 block text-sm leading-snug text-velvet-muted">{p.tagline}</span>
                                    {HIGHLIGHTS[plan] ? (
                                        <span className="mt-1.5 block text-sm leading-snug text-velvet-ink/90 text-pretty">{HIGHLIGHTS[plan]}</span>
                                    ) : null}
                                    {plan === 'group' ? (
                                        <span className="mt-1 block text-sm leading-snug text-velvet-muted tabular-nums">{splitLine(quote)}</span>
                                    ) : null}
                                </span>
                                <span className="flex shrink-0 items-center gap-1.5">
                                    <span className="font-display text-2xl font-extrabold tabular-nums leading-none text-velvet-ink">
                                        {quote?.isUpgrade ? `+${quote.label}` : quote?.label}
                                    </span>
                                    <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" className="text-velvet-muted" />
                                    <span className="sr-only">, see what&apos;s included</span>
                                </span>
                            </button>
                            <div className="mt-3">{ctaFor(plan, { full: false })}</div>
                        </motion.article>
                    );
                })}

                {included.map((plan) => (
                    <motion.div
                        key={plan}
                        layout={reduce ? false : 'position'}
                        transition={SPRING.snappy}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-velvet-line px-4 py-3"
                    >
                        <span className="flex items-center gap-2">
                            <span className="font-display text-lg font-bold text-velvet-ink">{PLANS[plan].name}</span>
                            <PlanGlyph plan={plan} className={PLANS[plan].icon === 'flame' ? 'text-flame' : 'text-gold-300'} />
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-400/50 bg-gold-400/10 px-3 py-1 text-sm font-semibold text-gold-300">
                            <Check size={14} strokeWidth={1.75} aria-hidden="true" />
                            Included
                        </span>
                    </motion.div>
                ))}
            </LayoutGroup>

            <div className="mt-2 flex flex-col gap-1">
                <TrustRow tone="velvet" />
                <PriceToggle tone="velvet" className="self-start" />
                <ReceiptEmail
                    contact={contact}
                    onContactChange={onContactChange}
                    error={checkout.emailError}
                    onClearError={checkout.clearEmailError}
                />
            </div>
            <span className="sr-only" aria-live="polite">{region === 'INTL' ? 'Prices shown in US dollars.' : ''}</span>
        </div>
    );
}

export { PlanPicker };
