import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import PageTransition from '@/components/ui/PageTransition';
import PassExperience from '@/components/pass/PassExperience';
import { isPassKey } from '@/lib/passKey';
import { PASS_CARD_LIMIT, priceOf } from '@/lib/pricing';
import { getBreadcrumbSchema, serializeJsonLd } from '@/lib/seo';

// The page reads a private key and a card id from the query: render per request,
// never from a cache, so a pass link can never meet a stale or shared copy.
export const dynamic = 'force-dynamic';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';
const CARD_ID_RE = /^[a-z0-9]{20,40}$/i;

// A pass link is a credential. Requests from this page send only the origin as
// Referer, so the key never reaches a third party or a request log.
const REFERRER = 'strict-origin';

const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'Birthday Pass', url: '/pass' },
];

const OG_IMAGE = '/api/og?name=Every+Birthday&theme=elegant';

function pickParam(sp, k) {
    const v = sp?.[k];
    return Array.isArray(v) ? v[0] : v;
}

async function resolve(searchParams) {
    return searchParams && typeof searchParams.then === 'function' ? await searchParams : searchParams || {};
}

// Prices from pricing.js only (server HTML is INR-first, like every price line).
function describe() {
    const inr = priceOf('pass', 'IN').label;
    const usd = priceOf('pass', 'INTL').label;
    return `Premiere on up to ${PASS_CARD_LIMIT} birthday cards for a year: your voice, a film, a secret gift and a midnight opening on each one. One payment of ${inr} (${usd} outside India). No account, no subscription.`;
}

export async function generateMetadata({ searchParams }) {
    const sp = await resolve(searchParams);

    // The holder's own page: private, never indexed, never unfurled with a price.
    if (pickParam(sp, 'key')) {
        return {
            title: 'Your Birthday Pass',
            referrer: REFERRER,
            alternates: { canonical: '/pass' },
            robots: { index: false, follow: false },
        };
    }

    const title = 'Birthday Pass: Premiere on every card, for a year';
    const description = describe();
    return {
        title,
        description,
        referrer: REFERRER,
        alternates: { canonical: '/pass' },
        robots: { index: true, follow: true },
        openGraph: {
            title: `${title} | BirthdayGen`,
            description,
            url: `${baseUrl}/pass`,
            siteName: 'BirthdayGen',
            type: 'website',
            images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'BirthdayGen Birthday Pass' }],
        },
        twitter: {
            card: 'summary_large_image',
            title: `${title} | BirthdayGen`,
            description,
            images: [OG_IMAGE],
        },
    };
}

export default async function PassRoute({ searchParams }) {
    const sp = await resolve(searchParams);
    const rawKey = String(pickParam(sp, 'key') || '');
    const rawCard = String(pickParam(sp, 'card') || '');
    const initialKey = isPassKey(rawKey) ? rawKey : '';
    const cardId = CARD_ID_RE.test(rawCard) ? rawCard : '';
    const breadcrumbs = getBreadcrumbSchema(baseUrl, CRUMBS);

    return (
        <>
            {/* The private view carries no structured data. */}
            {rawKey ? null : (
                <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }} />
            )}
            <div className="min-h-screen text-ink">
                <SiteNav />
                <PageTransition>
                    <main id="main">
                        <PassExperience initialKey={initialKey} cardId={cardId} />
                    </main>
                </PageTransition>
                <SiteFooter />
            </div>
        </>
    );
}
