import Link from 'next/link';
import { ArrowRight, Check, ChevronDown, Heart } from 'lucide-react';
import PlanCard, { PlanGlyph } from '@/components/pricing/PlanCard';
import PlanFeatureMatrix from '@/components/pricing/PlanFeatureMatrix';
import TrustRow from '@/components/pricing/TrustRow';
import CardPreview from '@/components/card-preview/CardPreview';
import Price, { PriceToggle } from '@/components/ui/Price';
import { cn } from '@/lib/utils';
import { PLANS, PREMIERE_ENABLED } from '@/lib/pricing';
import { PARTY_LIVE } from '@/lib/features';
import InViewMark from './InViewMark';
import TrackedLink from './TrackedLink';
import PlanCta, { FreePrice } from './PlanCta';
import GroupSplitStepper from './GroupSplitStepper';
import styles from '@/app/page.module.css';

function OneTime() {
    return <span className="ml-2 align-middle font-sans text-sm font-medium text-velvet-muted">one-time</span>;
}

function MiniChip({ children }) {
    return (
        <span className="inline-flex h-6 items-center whitespace-nowrap rounded-full bg-[rgba(18,14,12,.78)] px-2 text-xs font-semibold text-velvet-ink ring-1 ring-velvet-line">
            {children}
        </span>
    );
}

const WALL = [
    { text: 'Best boss ever!', from: 'Neha', tilt: '-3deg' },
    { text: 'Happy birthday, legend', from: 'Arjun', tilt: '2deg' },
    { text: 'Cake at yours?', from: 'Sara', tilt: '-1deg' },
    { text: 'To many more Fridays', from: 'Vikram', tilt: '3deg' },
    { text: 'Best year yet!', from: 'Isha', tilt: '-2deg' },
    { text: 'Party tonight?', from: 'Dev', tilt: '1deg' },
];

function WishesWallMini() {
    return (
        <div className={styles.wall} aria-hidden="true">
            {WALL.map((w) => (
                <p key={w.from} className={styles.wallNote} style={{ '--tilt': w.tilt }}>
                    {w.text}
                    <b>{w.from}</b>
                </p>
            ))}
        </div>
    );
}

/**
 * #pricing: "Lights down". Server component with small client islands
 * (Price, PlanCta, GroupSplitStepper, InViewMark). Lives inside the velvet
 * band after the Premiere showcase.
 *
 * lg: a 12-column grid, Free 3 · VIP 4 · Premiere 5 (emphasis, Recommended,
 * the gold ring ignites once), then Group as a full-width row with the split
 * stepper, the Love Letter Universe row, trust, and the full comparison.
 * Phones: Premiere, VIP, Group, Free ("Or keep it free"), Universe, trust.
 * Every price comes from pricing.js through <Price>. No MRP, no "most popular".
 */
export default function PricingLadder() {
    const premiere = PREMIERE_ENABLED;
    const group = PLANS.group;

    return (
        <section id="pricing" aria-labelledby="pricing-title" className="relative scroll-mt-20 max-md:scroll-mt-0">
            <InViewMark
                event="pricing_view"
                eventPath="/#pricing"
                threshold={0.4}
                mark={false}
                className="mx-auto max-w-6xl px-4 pb-16 pt-12 sm:px-6 lg:pb-24 lg:pt-16"
            >
                <div className="mx-auto max-w-2xl text-center">
                    <h2 id="pricing-title" className="font-display text-display-l text-balance text-velvet-ink">
                        Free to make. Small to make unforgettable.
                    </h2>
                    <p className="mx-auto mt-4 max-w-xl text-body-l text-velvet-muted text-pretty">
                        Preview everything free. Pay once, only if you want more. No subscription, no account.
                    </p>
                </div>

                {/* Drives the Premiere card's one-time gold ignite: it plays once
                    a good part of the plans is actually on screen. */}
                <InViewMark threshold={0.45} className={cn(styles.planStack, 'mt-10 lg:mt-14')}>
                    {premiere ? (
                        <div className="lg:col-span-5 lg:col-start-8 lg:row-start-1">
                            <PlanCard
                                plan="premiere"
                                tone="velvet"
                                emphasis
                                badge="Recommended"
                                priceSlot={<><Price tier="card_premiere" /><OneTime /></>}
                                preview={(
                                    <CardPreview
                                        theme="midnight"
                                        variant="paid"
                                        mode="gift"
                                        size="sm"
                                        name="Ananya"
                                        overlay={<MiniChip>Opens at 12:00 AM</MiniChip>}
                                    />
                                )}
                                cta={<PlanCta plan="premiere" size="lg" />}
                                footnote="Already on VIP? You only pay the difference."
                            />
                        </div>
                    ) : null}

                    <div className={cn(premiere ? 'lg:col-span-4 lg:col-start-4' : 'lg:col-span-7 lg:col-start-6', 'lg:row-start-1')}>
                        <PlanCard
                            plan="vip"
                            tone="velvet"
                            emphasis={!premiere}
                            badge={premiere ? undefined : 'Recommended'}
                            priceSlot={<><Price tier="card_vip" /><OneTime /></>}
                            preview={<CardPreview theme="royal" variant="paid" crown mode="full" size="tile" name="Ananya" />}
                            cta={<PlanCta plan="vip" />}
                        />
                    </div>

                    {/* Group: a full-width row. */}
                    <article data-plan="group" className="card-velvet p-6 md:p-7 lg:col-span-12 lg:row-start-2">
                        <div className="grid gap-6 md:grid-cols-2 md:items-center lg:grid-cols-12 lg:gap-8">
                            <div className="lg:col-span-4">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <h3 className="font-display text-display-m text-velvet-ink">{group.name}</h3>
                                        <p className="mt-1 text-[15px] leading-snug text-velvet-muted">{group.tagline}</p>
                                    </div>
                                    <PlanGlyph plan="group" className="mt-1.5 shrink-0 text-gold-300" />
                                </div>
                                <p className="mt-4 font-display text-price font-extrabold leading-none tabular-nums">
                                    <Price tier="group_card" /><OneTime />
                                </p>
                                <p className="mt-5 border-t border-velvet-line pt-4 text-sm font-semibold">Everything in {premiere ? group.includesPrevious : PLANS.vip.name}, plus:</p>
                                <ul className="mt-3 flex flex-col gap-2.5">
                                    {group.outcomes.filter((o) => !o.startsWith('Everything') && !o.startsWith('≈')).map((line) => (
                                        <li key={line} className="flex items-start gap-2.5 text-[15px] leading-snug">
                                            <Check size={18} strokeWidth={1.75} aria-hidden="true" className="mt-px shrink-0 text-gold-300" />
                                            <span className="text-pretty">{line}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                            <div className="flex justify-center lg:col-span-4">
                                <WishesWallMini />
                            </div>
                            {/* Tablets: the stepper and the CTA share one row under the copy and the wall. */}
                            <div className="flex flex-col gap-4 md:col-span-2 md:max-lg:grid md:max-lg:grid-cols-2 md:max-lg:items-center md:max-lg:gap-6 lg:col-span-4">
                                <GroupSplitStepper />
                                <PlanCta plan="group" />
                            </div>
                        </div>
                    </article>

                    <div className={cn(premiere ? 'lg:col-span-3 lg:col-start-1' : 'lg:col-span-5 lg:col-start-1', 'lg:row-start-1')}>
                        <p className="mb-3 text-center text-sm font-medium text-velvet-muted lg:hidden">Or keep it free</p>
                        <PlanCard
                            plan="free"
                            tone="velvet"
                            compact
                            priceSlot={<FreePrice />}
                            preview={(
                                <div className="hidden lg:block">
                                    <CardPreview theme="fun" variant="free" mode="full" size="tile" name="Ananya" />
                                </div>
                            )}
                            cta={<PlanCta plan="free" className="md:max-lg:w-auto md:max-lg:px-8" />}
                        />
                    </div>
                </InViewMark>

                <p className="mx-auto mt-8 max-w-xl text-center text-[15px] leading-relaxed text-velvet-muted text-pretty">
                    You’ll make the card first, then unlock in one tap. Already sent it? Upgrades apply to the same link.
                </p>

                <Link
                    href="/premium"
                    prefetch={false}
                    className="group mt-8 flex items-center gap-4 rounded-card border border-velvet-line bg-velvet-2/70 p-5 transition-colors duration-160 hover:bg-velvet-3 md:p-6"
                >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-velvet-line text-gold-300">
                        <Heart size={20} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-sm text-velvet-muted">For a partner or anniversary?</span>
                        <span className="mt-0.5 block font-display text-lg font-bold leading-snug text-velvet-ink">
                            {PLANS.universe.name} · <Price tier="universe" /> one-time
                        </span>
                    </span>
                    <ArrowRight size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-velvet-muted transition-transform duration-160 group-hover:translate-x-0.5" />
                </Link>

                {/* Try it, buy it another way, or bring a team. Plain links: no price here. */}
                <nav aria-label="See a demo, the Birthday Pass or Teams" className="mt-6">
                    <ul className="flex flex-wrap gap-x-6 gap-y-0.5">
                        {[
                            ...(premiere ? [{ href: '/demo/premiere', label: 'See a Premiere demo', key: 'demo_premiere' }] : []),
                            { href: '/demo/vip', label: 'See a VIP demo', key: 'demo_vip' },
                            { href: '/demo/popup', label: 'See a pop-up card open', key: 'demo_popup' },
                            ...(premiere ? [{ href: '/demo/plane', label: 'See a paper plane arrive', key: 'demo_plane' }] : []),
                            ...(PARTY_LIVE ? [{ href: '/demo/group', label: 'See a live party', key: 'demo_group' }] : []),
                            { href: '/pass', label: 'Making several cards? Birthday Pass', key: 'pass' },
                            { href: '/teams', label: 'For teams', key: 'teams' },
                        ].map((item) => (
                            <li key={item.key}>
                                <TrackedLink
                                    href={item.href}
                                    prefetch={false}
                                    event="cta_click"
                                    eventData={{ label: `pricing_${item.key}` }}
                                    className="inline-flex min-h-[44px] items-center text-[15px] font-medium text-velvet-ink underline decoration-velvet-muted/60 decoration-1 underline-offset-4 transition-colors duration-160 hover:decoration-velvet-ink"
                                >
                                    {item.label}
                                </TrackedLink>
                            </li>
                        ))}
                    </ul>
                </nav>

                <div className="mt-8 flex flex-col items-start justify-between gap-4 border-t border-velvet-line pt-8 md:flex-row md:items-center">
                    <TrustRow tone="velvet" />
                    <PriceToggle tone="velvet" className="shrink-0" />
                </div>

                <details className={cn(styles.faq, 'mt-8 rounded-card border border-velvet-line bg-velvet-2/60')}>
                    <summary className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4 rounded-card px-5 font-display text-lg font-bold text-velvet-ink md:px-6">
                        Compare every feature
                        <ChevronDown size={20} strokeWidth={1.75} aria-hidden="true" className={cn(styles.faqChevron, 'shrink-0 text-gold-300')} />
                    </summary>
                    <div className={styles.faqBody}>
                        <div className="px-5 pb-6 md:px-6">
                            <PlanFeatureMatrix tone="velvet" />
                        </div>
                    </div>
                </details>
            </InViewMark>
        </section>
    );
}

export { PricingLadder };
