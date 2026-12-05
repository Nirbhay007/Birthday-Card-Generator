'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Price } from '@/components/ui/Price';
import { PLAN_TO_TIER, PLANS } from '@/lib/pricing';
import { SONGS_LIVE } from '@/lib/features';
import { track } from '@/lib/track';

/**
 * Demo page pieces (src/app/demo/[plan]/page.js).
 *
 * DemoFooter is the card's shareSlot on a demo: it tells the visitor plainly
 * that this was a sample, and where to go next. Visitors here are prospective
 * creators (never a real recipient), so naming the price is fine.
 * DemoViewTracker records one demo_card_open per visit.
 *
 *   plan      the demo's slug ('vip', 'premiere', 'popup', 'foil', 'plane', 'stardust', 'group')
 *   makePlan  the plan "Make one like this" starts on ('vip' | 'premiere' | 'group')
 *   links     [{ slug, label }]: the other demos to point at (demoLinks() in lib/demoCards.js)
 */

/** Server-renderable "Demo card" bar for the first paint (matches the card's own demo ribbon). */
export function DemoStaticBadge() {
    return (
        <div
            role="note"
            aria-label="Demo card"
            className="fixed inset-x-0 top-0 z-[60]"
            style={{ background: '#F2C14E', color: '#1C1917', paddingTop: 'env(safe-area-inset-top)', boxShadow: '0 1px 0 rgba(28,25,23,0.18)' }}
        >
            <div className="mx-auto flex h-10 w-full max-w-xl items-center px-3">
                <p className="m-0 text-[13px] font-bold leading-none">Demo card</p>
            </div>
        </div>
    );
}

export function DemoViewTracker({ plan }) {
    useEffect(() => {
        track('demo_card_open', { label: plan, path: `/demo/${plan}` });
    }, [plan]);
    return null;
}

export default function DemoFooter({ plan = 'premiere', makePlan = 'premiere', links = [] }) {
    const tier = PLAN_TO_TIER[makePlan] || PLAN_TO_TIER.premiere;
    const planName = PLANS[makePlan]?.name || PLANS.premiere.name;
    const party = plan === 'group';

    return (
        <footer className="mx-auto w-full max-w-xl pb-8 pt-4 text-center">
            <div className="bgc-panel rounded-3xl p-5 sm:p-6">
                <p className="bgc-heading m-0 text-xl font-bold leading-snug">That was a demo card</p>
                <p className="bgc-muted m-0 mx-auto mt-1.5 max-w-sm text-[15px]">
                    Riya and Aman are made up{party ? ', and so are the friends at the party' : ''}. Yours opens with their name, your words and your photos.
                </p>
                <Link
                    href={`/?plan=${makePlan}#create`}
                    onClick={() => track('cta_click', { label: `demo_${plan}_make`, path: `/demo/${plan}` })}
                    className="bgc-btn bgc-btn-accent mt-4 h-12 px-6 text-[15px]"
                >
                    Make one like this
                    <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                </Link>
                <p className="bgc-muted m-0 mt-3 text-sm">
                    Free to make. {planName} is <Price tier={tier} />, once, only if you want it.
                </p>
                {SONGS_LIVE ? (
                    <p className="bgc-muted m-0 mt-3 text-sm">
                        Want a song sung with their name?{' '}
                        <Link href="/songs" onClick={() => track('cta_click', { label: `demo_${plan}_song`, path: `/demo/${plan}` })} className="bgc-ink font-semibold underline underline-offset-4">
                            Their song
                        </Link>
                        {' '}is <Price tier="song" /> for one card, on any plan.
                    </p>
                ) : null}
            </div>
            {links.length ? (
                <nav aria-label="More demos" className="mt-4 flex flex-wrap justify-center gap-x-4">
                    {links.map((other) => (
                        <Link
                            key={other.slug}
                            href={`/demo/${other.slug}`}
                            className="bgc-focus bgc-muted inline-flex min-h-[44px] items-center rounded px-2 text-sm font-semibold underline decoration-1 underline-offset-4"
                        >
                            See {other.label}
                        </Link>
                    ))}
                </nav>
            ) : null}
        </footer>
    );
}
