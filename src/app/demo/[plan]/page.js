import { notFound } from 'next/navigation';
import AudioPlayer from '@/components/AudioPlayer';
import BirthdayExperience from '@/components/BirthdayExperience';
import ClientOnly from '@/components/ClientOnly';
import GiftGateStatic from '@/components/card/GiftGateStatic';
import DemoFooter, { DemoStaticBadge, DemoViewTracker } from '@/components/card/DemoFooter';
import { DEMO_PLANS, DEMO_TITLES, getDemoCard } from '@/lib/demoCards';
// The card experience styles (.bgc-*): only routes that render a card load them.
import '@/components/card/card-experience.css';

/**
 * /demo/vip and /demo/premiere: a sample card anyone can open, with fixed
 * data (src/lib/demoCards.js). Static: nothing is read from the database.
 * Anything else under /demo 404s. Out of the index (a sample is not content
 * worth ranking, and the card routes are noindex too), links still followed.
 */
export const dynamicParams = false;

export function generateStaticParams() {
    return DEMO_PLANS.map((plan) => ({ plan }));
}

export async function generateMetadata({ params }) {
    const { plan } = await params;
    const title = DEMO_TITLES[plan];
    if (!title) return { title: 'Not found', robots: { index: false, follow: false } };
    return {
        title,
        description: 'A sample BirthdayGen card with made-up names. Open the gift, blow out the candles, then make your own.',
        alternates: { canonical: `/demo/${plan}` },
        robots: { index: false, follow: true },
    };
}

export default async function DemoPage({ params }) {
    const { plan } = await params;
    const demo = getDemoCard(plan);
    if (!demo) notFound();

    const { clientPage, photos } = demo;

    return (
        <main className="bgc-main" data-theme={clientPage.theme} data-demo={plan}>
            <DemoViewTracker plan={plan} />
            {/* First paint only: once React takes over, the card's own demo ribbon
                replaces this bar, so the page says "Demo" from the very first frame. */}
            <ClientOnly fallback={<><DemoStaticBadge /><GiftGateStatic page={clientPage} sealed={false} /></>}>
                <BirthdayExperience
                    demo
                    page={clientPage}
                    photos={photos}
                    audioSlot={clientPage.music !== 'off' ? <AudioPlayer track={clientPage.music} placement="top-right" /> : null}
                    shareSlot={<DemoFooter plan={plan} />}
                />
            </ClientOnly>
        </main>
    );
}
