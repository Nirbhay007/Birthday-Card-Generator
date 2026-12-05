'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, Copy, Crown, Link2, Palette, Sparkles, Ticket } from 'lucide-react';
import Button from '@/components/ui/Button';
import CardPreview from '@/components/card-preview/CardPreview';
import PassPrice from '@/components/pass/PassPrice';
import { readPassUse } from '@/lib/passClient';
import { COUNTS, PASS_CARD_LIMIT, PLANS, midnightAvailable } from '@/lib/pricing';
import { track } from '@/lib/track';
import { EASE, SPRING, celebrate, haptic } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { LOOK_NAMES, PlanOverlay, pickedVipLook } from './BeforeAfterCard';

/** '{Plan} Activated Successfully!' — VIP must read exactly 'VIP Activated Successfully!'. */
export function activatedLine(plan) {
    return `${PLANS[plan]?.name || 'VIP'} Activated Successfully!`;
}

function GroupLink({ cardId, origin }) {
    const [copied, setCopied] = useState(false);
    const url = `${origin}/b/${cardId}/add`;
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2200);
        } catch { }
    };
    return (
        <div className="rounded-2xl border border-velvet-line bg-velvet-2 p-4 text-left">
            <p className="flex items-center gap-2 text-[15px] font-semibold text-velvet-ink">
                <Link2 size={16} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" />
                Contributor link for the gang
            </p>
            <p className="mt-1 text-sm leading-snug text-velvet-muted">Everyone adds a wish before the big day. Share this in the group chat.</p>
            <p className="mt-3 truncate rounded-xl border border-velvet-line bg-velvet-3 px-3.5 py-2.5 font-mono text-[13px] text-velvet-muted" title={url}>{url}</p>
            <Button
                variant="velvet"
                className="mt-2"
                onClick={copy}
                leading={copied ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={16} strokeWidth={1.75} aria-hidden="true" />}
            >
                {copied ? 'Contributor link copied' : 'Copy contributor link'}
            </Button>
        </div>
    );
}

/**
 * One quiet line for someone who just paid for a single card: a Birthday Pass
 * covers the next ones. Opens in a new tab so the Premiere setup below is never
 * lost. Not shown for a card the pass itself paid for, or in test mode.
 */
function PassNudge() {
    useEffect(() => {
        track('pass_view', { path: '/b/[id]', label: 'activation' });
    }, []);
    return (
        <p className="mx-auto flex max-w-[34ch] items-start gap-2 text-center text-sm leading-snug text-velvet-muted text-pretty">
            <Ticket size={16} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 text-gold-300" />
            <span>
                Making cards for more people? The{' '}
                <a
                    href="/pass"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => track('cta_click', { label: 'pass_activation', path: '/b/[id]' })}
                    className="relative font-semibold text-velvet-ink underline decoration-velvet-muted/60 underline-offset-4 before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] hover:decoration-velvet-ink"
                >
                    Birthday Pass
                </a>{' '}
                covers up to {PASS_CARD_LIMIT} cards for <PassPrice className="font-semibold text-velvet-ink" />.
            </span>
        </p>
    );
}

/**
 * ActivationCelebration({ card, plan, theme, testMode, receiptEmail, origin, onCustomize, onViewCard, share, children })
 *
 * "Lights up": their free preview cross-fades into the paid card, one 900ms
 * gold sweep passes, the crown drops on SPRING.celebrate, gold confetti and a
 * success haptic. Reduced motion: everything is instant, confetti becomes a
 * static sparkle badge. Next steps: VIP → `share` first (the card is ready to
 * send), then 'Change look & background song'; Premiere and Group → `children`
 * (PremiereSetup) first, Group also gets the contributor link, then `share`.
 * 'View card' is a quiet text button at the end, so sending stays the lead.
 *
 * A card a Birthday Pass switched on (lib/passClient readPassUse: set by the
 * redeem a moment ago) says so and drops the receipt line (no receipt: no
 * payment happened here). Other VIP and Premiere buyers get one quiet line
 * about the pass.
 */
export default function ActivationCelebration({
    card,
    plan = 'vip',
    theme,
    testMode = false,
    receiptEmail = '',
    origin = '',
    onCustomize,
    onViewCard,
    share = null,
    children,
}) {
    const reduce = useReducedMotion();
    const stageRef = useRef(null);
    const paidTheme = theme || card.originalTheme || 'royal';
    const premiere = plan === 'premiere' || plan === 'group';
    // Today's or a past birthday has no midnight left: never call it a midnight surprise.
    const midnight = midnightAvailable(card.birthdayDate);
    // Cards left on the pass that just paid for this card, or null (a paid upgrade). Only Premiere is ever a pass.
    const [passLeft] = useState(() => (plan === 'premiere' ? readPassUse(card.id) : null));

    useEffect(() => {
        haptic('success');
        if (reduce) return undefined;
        const t = setTimeout(() => {
            celebrate('paid', { el: stageRef.current });
        }, 1150);
        return () => clearTimeout(t);
    }, [reduce]);

    const preview = (variant) => (
        <CardPreview
            theme={variant === 'paid' ? paidTheme : card.originalTheme}
            variant={variant}
            size="sm"
            name={card.recipientName}
            sender={card.senderName}
            message={card.message}
            photos={card.photos}
            lockedCount={variant === 'free' ? card.lockedPhotosCount : 0}
        />
    );

    const lookName = LOOK_NAMES[paidTheme];

    return (
        <section aria-labelledby="activation-title" className="flex flex-col items-center gap-5 text-center">
            <div ref={stageRef} className="relative mt-6">
                {/* Crown drops in last, on the only overshooting spring. */}
                <motion.span
                    aria-hidden="true"
                    className="absolute -top-7 left-1/2 z-[3] -ml-6 flex h-12 w-12 items-center justify-center rounded-full border border-gold-400/60 bg-velvet text-gold-400 shadow-glow-gold"
                    initial={reduce ? false : { y: -36, opacity: 0, scale: 0.6 }}
                    animate={{ y: 0, opacity: 1, scale: 1 }}
                    transition={reduce ? { duration: 0 } : { ...SPRING.celebrate, delay: 1.05 }}
                >
                    <Crown size={22} strokeWidth={1.75} />
                </motion.span>

                <div className="relative overflow-hidden rounded-[16px]">
                    {reduce ? preview('paid') : (
                        <>
                            {preview('paid')}
                            <motion.div
                                className="absolute inset-0 z-[1]"
                                initial={{ opacity: 1 }}
                                animate={{ opacity: 0 }}
                                transition={{ duration: 0.56, ease: EASE.inOut, delay: 0.15 }}
                            >
                                {preview('free')}
                            </motion.div>
                            {/* One 900ms gold sweep. */}
                            <motion.span
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-y-0 -left-1/2 z-[2] w-[200%]"
                                style={{ background: 'linear-gradient(105deg, transparent 38%, rgba(251,231,176,.55) 50%, transparent 62%)' }}
                                initial={{ x: '-60%', opacity: 0 }}
                                animate={{ x: '60%', opacity: [0, 1, 1, 0] }}
                                transition={{ duration: 0.9, ease: EASE.inOut, delay: 0.5, times: [0, 0.15, 0.8, 1] }}
                            />
                        </>
                    )}
                </div>

                {reduce ? (
                    <span className="absolute -bottom-3 left-1/2 z-[3] inline-flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-gold-400/60 bg-velvet px-3 py-1 text-xs font-semibold text-gold-300">
                        <Sparkles size={13} strokeWidth={1.75} aria-hidden="true" />
                        Unlocked
                    </span>
                ) : null}
            </div>

            {/* The plan's extras as chips under the card: at this size they
                would cover the cake if they sat inside it. */}
            {premiere ? (
                <motion.div
                    aria-hidden="true"
                    className={cn('flex flex-wrap justify-center gap-1.5', reduce && 'mt-2')}
                    initial={reduce ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={reduce ? { duration: 0 } : { duration: 0.32, ease: EASE.out, delay: 1.2 }}
                >
                    <PlanOverlay plan={plan} tone="velvet" midnight={midnight} />
                </motion.div>
            ) : null}

            <div className="flex flex-col items-center gap-2">
                <p id="activation-title" role="status" tabIndex={-1} className="font-display text-display-m text-velvet-ink text-balance outline-none focus-visible:outline-0">
                    {activatedLine(plan)}
                </p>
                <p className="max-w-[34ch] text-[15px] leading-relaxed text-velvet-muted text-pretty">
                    {plan === 'group'
                        ? `${card.recipientName}'s card is ready for the whole gang to sign, with every Premiere touch. Same link, already live.`
                        : premiere
                        ? (midnight
                            ? `${card.recipientName}'s card is now a midnight surprise. Same link, already live.`
                            : `${card.recipientName}'s card now has your voice, a film and a secret gift. Same link, already live.`)
                        : `${card.recipientName}'s card now has the crown, every photo and all ${COUNTS.looks} looks. Same link, already live.`}
                </p>
                {testMode ? (
                    <p className="text-sm text-velvet-muted">Test mode: no money moved.</p>
                ) : passLeft !== null ? (
                    <p className="text-sm text-velvet-muted">Covered by your Birthday Pass. {passLeft} of {PASS_CARD_LIMIT} cards left.</p>
                ) : receiptEmail ? (
                    <p className="text-sm text-velvet-muted">Your receipt is on its way to {receiptEmail}.</p>
                ) : null}
            </div>

            <div className="flex w-full flex-col gap-3 text-left">
                {plan === 'vip' && share ? <div className="pb-4">{share}</div> : null}
                {plan === 'vip' ? (
                    <div className="rounded-2xl border border-velvet-line bg-velvet-2 p-4">
                        <p className="text-[15px] font-semibold text-velvet-ink">Next: pick the look and the background song</p>
                        <p className="mt-1 text-sm leading-snug text-velvet-muted text-pretty">
                            {lookName && pickedVipLook(card.originalTheme) ? `${lookName} is on. ` : ''}Try all {COUNTS.looks} looks and {COUNTS.songs} background songs. Change them any time.
                        </p>
                        <Button
                            variant="vip"
                            size="lg"
                            fullWidth
                            className="mt-3"
                            onClick={onCustomize}
                            leading={<Palette size={18} strokeWidth={1.75} aria-hidden="true" />}
                        >
                            Change look &amp; background song
                        </Button>
                    </div>
                ) : null}
                {plan === 'group' ? <GroupLink cardId={card.id} origin={origin} /> : null}
                {premiere ? children : null}
                {plan !== 'vip' && share ? <div className="pt-4">{share}</div> : null}
                {!testMode && passLeft === null && (plan === 'vip' || plan === 'premiere') ? <PassNudge /> : null}
                <button
                    type="button"
                    onClick={onViewCard}
                    className="press mx-auto inline-flex min-h-[44px] items-center gap-1 px-3 text-[15px] font-semibold text-velvet-ink underline decoration-velvet-muted/60 underline-offset-4 hover:decoration-velvet-ink"
                >
                    View card
                </button>
            </div>
        </section>
    );
}

export { ActivationCelebration };
