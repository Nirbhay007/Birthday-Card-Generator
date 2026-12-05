'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, LifeBuoy, Mail, RotateCcw } from 'lucide-react';
import Button from '@/components/ui/Button';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { PriceToggle } from '@/components/ui/Price';
import PlanCard from '@/components/pricing/PlanCard';
import PayNote from '@/components/pricing/PayNote';
import InAppHint from '@/components/pricing/InAppHint';
import VelvetHero from '@/components/site/VelvetHero';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import { usePrice } from '@/hooks/usePrice';
import { useInView } from '@/hooks/useInView';
import { loadBuyerContact, preloadRazorpay } from '@/lib/payments';
import { PASS_CARD_LIMIT, PASS_DAYS, REFUND_LIVE, REFUND_POLICY, priceOf } from '@/lib/pricing';
import { supportWhatsAppUrl } from '@/lib/supportContact';
import { cn } from '@/lib/utils';
import PassPrice from './PassPrice';
import { usePassCheckout } from './usePassCheckout';

const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'Birthday Pass', url: '/pass' },
];

const STEPS = [
    {
        title: 'Pay once',
        body: 'One payment on Razorpay: UPI, cards or netbanking. We email you a private link. There is no account to make.',
    },
    {
        title: 'Use it on a card',
        body: 'Open the upgrade step on any card you made and tap Use my Birthday Pass. Premiere switches on in a moment, on the same link.',
    },
    {
        title: 'Keep your birthdays in one place',
        body: 'Your pass page lists every card with its birthday. Add them all to your phone calendar, with a reminder 3 days before.',
    },
];

function ordinal(n) {
    const rest = n % 100;
    if (rest >= 11 && rest <= 13) return `${n}th`;
    return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
}

/** 'Premiere is ₹99 for one card, so the pass costs less from your 4th card.' Maths from pricing.js, not typed. */
function breakEvenLine(region) {
    const pass = priceOf('pass', region);
    const premiere = priceOf('card_premiere', region);
    if (!pass || !premiere || premiere.minor <= 0) return '';
    const n = Math.ceil(pass.minor / premiere.minor);
    return `Premiere is ${premiere.label} for one card, so the pass costs less from your ${ordinal(n)} card.`;
}

function PassCheckoutStatus({ checkout }) {
    const { state, returnWait, pendingCopy, error, notice, paymentId } = checkout;

    if (state === 'failed' && error) {
        const test = error.reason === 'Test activation failed';
        return (
            <div role="alert" className="mt-3 rounded-2xl border border-danger/40 bg-[#2a1412] p-4 text-left">
                <p className="text-[15px] leading-snug text-velvet-ink text-pretty">
                    {test ? 'Test activation failed. Nothing was charged.' : `Payment didn't go through: ${error.reason}. Nothing was charged.`}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                    <Button variant="vip" onClick={checkout.start} leading={<RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />}>
                        Try again
                    </Button>
                    {!test ? <span className="text-sm leading-snug text-velvet-muted text-pretty">UPI, cards and netbanking are all in checkout.</span> : null}
                </div>
            </div>
        );
    }

    if (state === 'stuck') {
        const help = supportWhatsAppUrl(`Hi! I paid for the Birthday Pass but my pass has not shown up.${paymentId ? ` Payment ID: ${paymentId}` : ''}`);
        return (
            <div role="alert" className="mt-3 rounded-2xl border border-gold-400/40 bg-velvet-2 p-4 text-left">
                <p className="text-[15px] font-semibold leading-snug text-velvet-ink text-pretty">Your payment reached us. Getting your pass needs a hand from us.</p>
                <p className="mt-1.5 text-sm leading-snug text-velvet-muted text-pretty">
                    Please don&apos;t pay again.{' '}
                    {paymentId ? <>Your payment ID is <span className="select-all font-mono text-velvet-ink">{paymentId}</span>. </> : null}
                    Send it to us and we&apos;ll send your pass. Opening this page again later also picks it up.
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
                <p className="flex items-center gap-2 text-[15px] font-semibold text-velvet-ink">
                    <FlameSpinner size={16} tone="gold" />
                    Confirming with your bank…
                </p>
                <p className="mt-1 text-sm leading-snug text-velvet-muted text-pretty">If money left your account, your pass shows up here by itself. You can close this; we keep checking.</p>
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

    if (state === 'idle' && notice) {
        return <p role="status" className="mt-3 text-center text-sm leading-snug text-velvet-muted text-pretty">{notice}</p>;
    }

    let line = '';
    if (state === 'creating') line = 'Opening secure checkout…';
    else if (state === 'checkout') line = 'Checkout is open. Finish paying there; this page waits for you.';
    else if (state === 'verifying') line = 'Getting your pass…';
    if (!line) return null;
    return <p role="status" className="mt-3 text-center text-sm leading-snug text-velvet-muted">{line}</p>;
}

function EmailField({ value, onChange, error, onClearError }) {
    const inputId = useId();
    const hintId = useId();
    return (
        <div className="flex flex-col gap-1.5 text-left">
            <label htmlFor={inputId} className="flex items-center gap-2 text-sm font-medium text-velvet-ink">
                <Mail size={16} strokeWidth={1.75} aria-hidden="true" className="text-velvet-muted" />
                Email for your pass link
            </label>
            <input
                id={inputId}
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
                value={value}
                aria-invalid={error ? true : undefined}
                aria-describedby={hintId}
                onChange={(e) => {
                    onChange(e.target.value);
                    if (error) onClearError?.();
                }}
                className={cn(
                    'h-[52px] w-full rounded-xl border bg-velvet-3 px-4 text-base text-velvet-ink placeholder:text-velvet-muted/70',
                    'focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300',
                    error ? 'border-danger' : 'border-velvet-line',
                )}
            />
            <p id={hintId} className={cn('text-sm leading-snug', error ? 'text-[#F4A29A]' : 'text-velvet-muted')} role={error ? 'alert' : undefined}>
                {error || 'Your pass is a private link. We email it here so you can get back to it on any phone. No newsletters.'}
            </p>
        </div>
    );
}

/**
 * BuyBox({ onSuccess }): the pass card with its email field, pay button,
 * reassurance and in-app hint. Mounted only after hydration (it prefills the
 * buyer's saved email from this browser, which the server cannot know).
 */
export function BuyBox({ onSuccess, headingLevel = 2, emphasis = true }) {
    const { region } = usePrice();
    const rootRef = useRef(null);
    const inView = useInView(rootRef, { threshold: 0.2 });
    const [contact, setContact] = useState(() => loadBuyerContact());
    const contactRef = useRef(contact);
    useEffect(() => {
        contactRef.current = contact;
    }, [contact]);

    const checkout = usePassCheckout({ region, getContact: () => contactRef.current, onSuccess });

    // Warm Razorpay once the box is on screen, so the tap that matters does not wait for the script.
    const warmedRef = useRef(false);
    useEffect(() => {
        if (!inView || warmedRef.current) return;
        warmedRef.current = true;
        preloadRazorpay();
    }, [inView]);

    return (
        <div ref={rootRef} className="mx-auto w-full max-w-md">
            <PlanCard
                plan="pass"
                tone="velvet"
                headingLevel={headingLevel}
                emphasis={emphasis}
                footnote={breakEvenLine(region)}
                priceSlot={(
                    <span className="flex flex-col gap-2">
                        <span className="text-[2.5rem]"><PassPrice /></span>
                        <span className="font-sans text-sm font-normal leading-snug text-velvet-muted text-pretty">
                            One-time, for up to {PASS_CARD_LIMIT} cards over {PASS_DAYS} days
                        </span>
                    </span>
                )}
                cta={(
                    <div className="flex flex-col gap-4">
                        <InAppHint context="pass" />
                        <EmailField value={contact.email} onChange={(email) => setContact((c) => ({ ...c, email }))} error={checkout.emailError} onClearError={checkout.clearEmailError} />
                        <div>
                            <Button
                                variant="vip"
                                size="lg"
                                fullWidth
                                loading={checkout.busy}
                                disabled={checkout.locked}
                                onPointerDown={preloadRazorpay}
                                onClick={checkout.start}
                            >
                                <span>Get the Birthday Pass · <PassPrice /></span>
                            </Button>
                            <PayNote region={region} tone="velvet" oneTime topic="the Birthday Pass" />
                            <PassCheckoutStatus checkout={checkout} />
                            <div className="mt-1 flex justify-center">
                                <PriceToggle tone="velvet" />
                            </div>
                        </div>
                    </div>
                )}
            />
        </div>
    );
}

/**
 * PassBuyer({ notice, onSuccess }): the /pass page for someone without a pass:
 * the offer, how it works and the fair-use terms in plain words.
 */
export default function PassBuyer({ notice = '', onSuccess }) {
    const { region, ready } = usePrice();
    const help = supportWhatsAppUrl('Hi! I have a question about the Birthday Pass.');

    return (
        <>
            <VelvetHero
                headingId="pass-title"
                glow="candle"
                breadcrumbs={<Breadcrumbs items={CRUMBS} tone="velvet" />}
                eyebrow="Birthday Pass"
                title="Premiere on every card you make, for a year"
                lede={`One payment covers up to ${PASS_CARD_LIMIT} cards: your voice, a film, a secret gift and a midnight opening on each one. No account, no subscription.`}
                actions={(
                    <>
                        <Button as="a" href="#get-pass" variant="vip" size="lg" trailing={<ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />}>
                            Get the Birthday Pass · <PassPrice />
                        </Button>
                        <Button as="link" href="/#create" variant="velvet" size="lg">
                            Make a card first
                        </Button>
                    </>
                )}
                footnote={<p>{breakEvenLine(region)}</p>}
            >
                {notice ? (
                    <p role="status" className="mt-5 max-w-xl rounded-2xl border border-gold-400/40 bg-velvet-2 px-4 py-3 text-[15px] leading-snug text-velvet-ink text-pretty">
                        {notice}
                    </p>
                ) : null}
            </VelvetHero>

            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <section id="get-pass" aria-label="Get the Birthday Pass" className="scroll-mt-24 py-12 sm:py-16">
                    {ready ? (
                        <BuyBox onSuccess={onSuccess} />
                    ) : (
                        <div className="mx-auto h-[640px] w-full max-w-md rounded-2xl border border-velvet-line bg-velvet-3" aria-hidden="true" />
                    )}
                </section>

                <section aria-labelledby="pass-how" className="border-t border-line py-12 sm:py-16">
                    <h2 id="pass-how" className="font-display text-display-m text-ink text-balance">How it works</h2>
                    <ol className="mt-8 grid gap-4 sm:gap-5 md:grid-cols-3">
                        {STEPS.map((step, i) => (
                            <li key={step.title} className="flex h-full flex-col gap-2 rounded-card border border-line bg-surface p-6 shadow-soft">
                                <p className="text-sm font-semibold text-subtle">Step {i + 1}</p>
                                <h3 className="font-display text-display-m text-ink">{step.title}</h3>
                                <p className="text-[15px] leading-relaxed text-muted text-pretty">{step.body}</p>
                            </li>
                        ))}
                    </ol>
                </section>

                <section aria-labelledby="pass-terms" className="border-t border-line py-12 sm:py-16">
                    <h2 id="pass-terms" className="font-display text-display-m text-ink text-balance">The small print, in plain words</h2>
                    <ul className="mt-6 grid max-w-3xl list-disc gap-3 pl-5 text-[15px] leading-relaxed text-muted marker:text-subtle">
                        <li>Up to {PASS_CARD_LIMIT} cards, for {PASS_DAYS} days from the day you pay.</li>
                        <li>Use it from the phone where you made the card. That is how we know the card is yours.</li>
                        <li>A card keeps Premiere after the pass ends. The pass only decides which new cards you can switch on.</li>
                        <li>Want a Group card too? Upgrade a Premiere card and pay just the difference.</li>
                        <li>There is no account. Your private link is the key, so keep it to yourself.</li>
                        {REFUND_LIVE ? <li>{REFUND_POLICY.line}</li> : null}
                        <li>
                            Lost your link, or something looks off?{' '}
                            {help ? (
                                <a href={help} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline underline-offset-4">Message us on WhatsApp</a>
                            ) : (
                                <Link href="/contact" className="font-semibold text-ink underline underline-offset-4">Contact us</Link>
                            )}{' '}
                            with your payment ID or the email you paid with.
                        </li>
                    </ul>
                </section>
            </div>
        </>
    );
}

export { PassBuyer };
