'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { Price } from '@/components/ui/Price';
import { track } from '@/lib/track';

/**
 * Demo page pieces (src/app/demo/[plan]/page.js).
 *
 * DemoFooter is the card's shareSlot on a demo: it tells the visitor plainly
 * that this was a sample, and where to go next. Visitors here are prospective
 * creators (never a real recipient), so naming the price is fine.
 * DemoViewTracker records one demo_card_open per visit.
 */

const OTHER = {
    vip: { plan: 'premiere', label: 'See the Premiere demo' },
    premiere: { plan: 'vip', label: 'See the VIP demo' },
};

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

export default function DemoFooter({ plan = 'premiere' }) {
    const other = OTHER[plan] || OTHER.premiere;
    const tier = plan === 'vip' ? 'card_vip' : 'card_premiere';
    const planName = plan === 'vip' ? 'VIP' : 'Premiere';

    return (
        <footer className="mx-auto w-full max-w-xl pb-8 pt-4 text-center">
            <div className="bgc-panel rounded-3xl p-5 sm:p-6">
                <p className="bgc-heading m-0 text-xl font-bold leading-snug">That was a demo card</p>
                <p className="bgc-muted m-0 mx-auto mt-1.5 max-w-sm text-[15px]">
                    Riya and Aman are made up. Yours opens with their name, your words and your photos.
                </p>
                <Link
                    href={plan === 'vip' ? '/?plan=vip#create' : '/?plan=premiere#create'}
                    onClick={() => track('cta_click', { label: `demo_${plan}_make`, path: `/demo/${plan}` })}
                    className="bgc-btn bgc-btn-accent mt-4 h-12 px-6 text-[15px]"
                >
                    Make one like this
                    <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                </Link>
                <p className="bgc-muted m-0 mt-3 text-sm">
                    Free to make. {planName} is <Price tier={tier} />, once, only if you want it.
                </p>
            </div>
            <nav aria-label="More demos" className="mt-4">
                <Link
                    href={`/demo/${other.plan}`}
                    className="bgc-focus bgc-muted inline-flex min-h-[44px] items-center rounded px-2 text-sm font-semibold underline decoration-1 underline-offset-4"
                >
                    {other.label}
                </Link>
            </nav>
        </footer>
    );
}
