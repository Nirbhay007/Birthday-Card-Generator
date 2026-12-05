import Link from 'next/link';
import { ArrowRight, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { GROUP_RELATIONSHIPS, PLANS, PREMIERE_ENABLED, PREMIERE_RELATIONSHIPS, TRUST } from '@/lib/pricing';
import PlanCard from '@/components/pricing/PlanCard';
import TrustRow from '@/components/pricing/TrustRow';
import { Price, PriceToggle } from '@/components/ui/Price';
import { InViewMark, PrefillLink } from '@/app/wishes/[slug]/WishCard';

/*
 * The light mini-ladder for the SEO hubs (pricing.md §5.3): three compact
 * paper PlanCards (Free, VIP, Premiere) with real, region-aware <Price>s.
 * Honest by construction: every number comes from pricing.js, no ratings, no
 * MRP, no "unlimited". Premiere is marked "Recommended" only for the
 * relationships it is built for, and disappears when PREMIERE_ENABLED is off.
 */

const BTN = 'press inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full px-5 text-[15px] font-semibold leading-none';

function inList(list, relationship) {
    if (typeof relationship !== 'string' || !relationship.trim()) return false;
    const v = relationship.trim().toLowerCase();
    return list.some((r) => r.toLowerCase() === v);
}

/**
 * PremiumComparisonBanner({ relationship?, source?, title?, id? })
 *   relationship: a generator relationship ('Mom', 'Best Friend', …) or nothing
 *   source:       analytics bucket for the tier links, e.g. 'wishes/mom' or 'ages/21'
 *   title:        optional h2 copy (defaults to 'Make their birthday unforgettable')
 */
export default function PremiumComparisonBanner({ relationship, source, title, id = 'plans' }) {
    const recommendPremiere = PREMIERE_ENABLED && inList(PREMIERE_RELATIONSHIPS, relationship);
    const groupFit = inList(GROUP_RELATIONSHIPS, relationship);
    const rel = typeof relationship === 'string' && relationship.trim() ? relationship.trim() : null;
    const trackPath = `/${(source || 'hub').replace(/^\/+/, '')}`;
    const prefillBase = { source: 'hub', ...(rel ? { relationship: rel } : {}) };
    const heading = title || 'Make their birthday unforgettable';

    const plans = [
        {
            plan: 'free',
            priceSlot: 'Free',
            cta: (
                <PrefillLink
                    href="/#create"
                    prefill={prefillBase}
                    trackEvent="cta_click"
                    trackLabel="compare_free"
                    className={cn(BTN, 'bg-brand-600 text-white hover:bg-brand-700')}
                >
                    Create a free card
                </PrefillLink>
            ),
            span: 'lg:col-span-3',
        },
        {
            plan: 'vip',
            priceSlot: <Price tier="card_vip" />,
            cta: (
                <PrefillLink
                    href="/?plan=vip#create"
                    prefill={{ ...prefillBase, plan: 'vip' }}
                    trackEvent="pricing_tier_click"
                    trackPath={`${trackPath}#vip`}
                    className={cn(BTN, 'border border-line-strong bg-surface text-ink hover:bg-paper-2')}
                >
                    Start with VIP looks
                </PrefillLink>
            ),
            span: PREMIERE_ENABLED ? 'lg:col-span-4' : 'lg:col-span-9',
        },
    ];
    if (PREMIERE_ENABLED) {
        plans.push({
            plan: 'premiere',
            priceSlot: <Price tier="card_premiere" />,
            badge: recommendPremiere ? `Recommended for ${rel}` : undefined,
            emphasis: recommendPremiere,
            cta: (
                <PrefillLink
                    href="/?plan=premiere#create"
                    prefill={{ ...prefillBase, plan: 'premiere' }}
                    trackEvent="pricing_tier_click"
                    trackPath={`${trackPath}#premiere`}
                    className={cn(BTN, 'border border-line-strong bg-surface text-ink hover:bg-paper-2')}
                >
                    Start a Premiere card
                </PrefillLink>
            ),
            span: 'lg:col-span-5',
        });
    }

    return (
        <section aria-labelledby={`${id}-title`} id={id} className="scroll-mt-24">
            <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div className="max-w-2xl">
                    <h2 id={`${id}-title`} className="font-display text-[clamp(1.75rem,1.25rem+2vw,2.5rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink text-balance">
                        {heading}
                    </h2>
                    <p className="mt-3 text-body-l text-muted text-pretty">
                        Every card starts free. Add looks, songs and photos with VIP
                        {PREMIERE_ENABLED ? ', or make it a midnight surprise with Premiere.' : '.'}
                    </p>
                </div>
                <Link
                    href="/#pricing"
                    className="group/cmp inline-flex min-h-[44px] shrink-0 items-center gap-1.5 self-start text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline md:self-auto"
                >
                    Compare plans
                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/cmp:translate-x-0.5" />
                </Link>
            </div>

            <InViewMark className="mt-8 grid grid-cols-1 gap-4 sm:gap-5 lg:grid-cols-12">
                {plans.map((p) => (
                    <div key={p.plan} className={cn('min-w-0', p.span)}>
                        <PlanCard
                            plan={p.plan}
                            tone="paper"
                            compact
                            headingLevel={3}
                            badge={p.badge}
                            emphasis={p.emphasis}
                            priceSlot={p.priceSlot}
                            cta={p.cta}
                            className={p.emphasis ? 'border-gold-600/40' : undefined}
                        />
                    </div>
                ))}
            </InViewMark>

            {groupFit ? (
                <PrefillLink
                    href="/?plan=group#create"
                    prefill={{ ...prefillBase, plan: 'group' }}
                    trackEvent="pricing_tier_click"
                    trackPath={`${trackPath}#group`}
                    className="press group/grp mt-4 flex min-h-[64px] items-center gap-4 rounded-card border border-line bg-surface px-5 py-4 shadow-soft hover:bg-paper-2/60 sm:px-6"
                >
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                        <Users size={20} strokeWidth={1.75} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold text-ink">
                            Signing as a team? {PLANS.group.name} · <Price tier="group_card" />
                        </span>
                        <span className="block text-sm text-muted">One link everyone signs, their wishes on a wall inside the card.</span>
                    </span>
                    <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-brand-700 transition-transform duration-160 ease-expo fine:group-hover/grp:translate-x-0.5" />
                </PrefillLink>
            ) : null}

            <div className="mt-6 flex flex-col gap-4 rounded-card border border-line bg-paper-2/60 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-ink">You make the card first, then unlock in one tap.</p>
                    <p className="mt-1 text-sm text-muted">{TRUST.sameLink}</p>
                    <PriceToggle className="mt-1" />
                </div>
                <TrustRow tone="paper" compact className="lg:items-end" />
            </div>
        </section>
    );
}
