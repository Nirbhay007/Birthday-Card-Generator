import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { listOccasionEntries } from '@/content/occasions/index';
import { wishCount } from '@/content/schema';
import { OCCASION_CARDS_ENABLED } from '@/lib/features';
import { LOCALES, OCCASIONS_INDEX_PATH, landingPath, occasionPath } from '@/lib/i18n/locales';
import { OCCASIONS, nextOccurrence } from '@/lib/occasions';
import { alternatesFor } from '@/lib/seoRoutes';
import { getBreadcrumbSchema, getCollectionSchema, getItemListSchema } from '@/lib/seo';
import { SITE_NAME, SITE_URL, absoluteUrl } from '@/lib/site';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import { Ribbon } from '@/components/site/HubCta';
import PageTransition from '@/components/ui/PageTransition';
import Countdown from '@/components/hubs/Countdown';
import JsonLd from '@/components/hubs/JsonLd';
import { formatHubDate } from '@/components/hubs/hubCopy';
import { ui } from '@/lib/i18n/ui';

export const revalidate = 86400;

const PATH = OCCASIONS_INDEX_PATH;
const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'Occasions', url: PATH },
];
const GROUPS = [
    { id: 'festivals', title: 'Festivals', kinds: ['festival'] },
    { id: 'days', title: 'Special days', kinds: ['day'] },
    { id: 'life', title: 'Life moments', kinds: ['life'] },
];
const SOON = 3;

const description = (cards) => (cards
    ? 'Wishes and messages to copy for Christmas, New Year, Diwali, Holi, Eid, weddings and more, each with a free card you can send.'
    : 'Wishes and messages to copy for Christmas, New Year, Diwali, Holi, Eid, weddings, farewells and more. Copy one and send it.');

export function generateMetadata() {
    const { canonical, languages } = alternatesFor(PATH);
    const title = `Festival & Occasion Wishes (${new Date().getFullYear()}): Messages to Copy`;
    const desc = description(OCCASION_CARDS_ENABLED);
    return {
        title,
        description: desc,
        alternates: languages ? { canonical, languages } : { canonical },
        openGraph: {
            title: `${title} | ${SITE_NAME}`,
            description: desc,
            url: absoluteUrl(canonical),
            siteName: SITE_NAME,
            type: 'website',
            locale: LOCALES.en.ogLocale,
        },
        twitter: { card: 'summary_large_image', title: `${title} | ${SITE_NAME}`, description: desc },
    };
}

/** The approved English occasion hubs with their next date: [{ entry, occasion, next, href, n }]. */
function liveOccasions() {
    return listOccasionEntries('en', { live: true }).map((entry) => ({
        entry,
        occasion: OCCASIONS[entry.slug],
        next: OCCASIONS[entry.slug]?.when ? nextOccurrence(entry.slug) : null,
        href: occasionPath('en', entry.slug),
        n: wishCount(entry),
    }));
}

function OccasionCard({ item }) {
    const { entry, occasion, next, href, n } = item;
    return (
        <li className="min-w-0">
            <Link href={href} className="hover-lift group/tile flex h-full min-h-[120px] flex-col rounded-2xl border border-line bg-surface p-5">
                <span className="flex items-start justify-between gap-2">
                    <span className="text-lg font-semibold leading-snug text-ink text-balance">
                        {occasion ? <span aria-hidden="true">{occasion.emoji} </span> : null}
                        {entry.nav}
                    </span>
                    <ArrowRight
                        size={16}
                        strokeWidth={1.75}
                        aria-hidden="true"
                        className="mt-1.5 shrink-0 text-subtle transition-transform duration-160 ease-expo fine:group-hover/tile:translate-x-0.5 fine:group-hover/tile:text-brand-700"
                    />
                </span>
                <span className="mt-2 line-clamp-3 text-sm leading-snug text-muted">{entry.short || entry.description}</span>
                <span className="mt-auto flex items-center justify-between gap-2 pt-3 text-sm tabular-nums text-subtle">
                    <span>{n} wishes</span>
                    {next ? <time dateTime={next.date}>{formatHubDate(next.date, 'en').replace(/^\w+,?\s+/, '')}</time> : null}
                </span>
            </Link>
        </li>
    );
}

export default function OccasionsIndexPage() {
    const cards = OCCASION_CARDS_ENABLED;
    const s = ui('en');
    const all = liveOccasions();
    const soon = all.filter((item) => item.next).sort((a, b) => (a.next.date < b.next.date ? -1 : 1)).slice(0, SOON);
    const groups = GROUPS
        .map((g) => ({ ...g, items: all.filter((item) => g.kinds.includes(item.occasion?.kind)) }))
        .filter((g) => g.items.length > 0);

    const schemas = [
        getBreadcrumbSchema(SITE_URL, CRUMBS),
        getCollectionSchema(SITE_URL, {
            title: 'Festival and occasion wishes',
            metaTitle: 'Festival & Occasion Wishes: Messages to Copy',
            metaDescription: description(cards),
            canonicalUrl: absoluteUrl(PATH),
            inLanguage: 'en',
            dateModified: '2026-12-05',
        }),
        getItemListSchema(SITE_URL, 'Festival and occasion wishes', all.map((item) => ({
            name: `${item.entry.nav} wishes`,
            description: item.entry.short || item.entry.description,
            url: absoluteUrl(item.href),
        }))),
    ];

    return (
        <>
            <JsonLd schemas={schemas} />

            <div className="min-h-screen text-ink">
                <SiteNav current="occasions" />

                <PageTransition>
                    <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
                        <Breadcrumbs items={CRUMBS} className="pt-2 sm:pt-4" />

                        <header className="pb-10 pt-4 sm:pb-14 sm:pt-8">
                            <div className="max-w-3xl">
                                <p className="eyebrow">{all.length} {all.length === 1 ? 'occasion' : 'occasions'}</p>
                                <h1 className="mt-4 font-display text-display-l text-ink text-balance">Wishes for Festivals and Special Occasions</h1>
                                <Ribbon className="mt-6 w-16" />
                                <p className="mt-6 text-base leading-relaxed text-muted text-pretty sm:text-body-l">
                                    {cards
                                        ? 'Pick the occasion, copy a message, or turn it into a free card they open. Dates are worked out for you, with the days to go.'
                                        : 'Pick the occasion and copy a message to send. Dates are worked out for you, with the days to go.'}
                                </p>
                            </div>
                        </header>

                        {soon.length > 0 ? (
                            <section aria-labelledby="soon-title" className="border-t border-line py-12 sm:py-16">
                                <h2 id="soon-title" className="font-display text-display-m text-ink text-balance">Coming up</h2>
                                <ul className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3">
                                    {soon.map((item) => (
                                        <li key={item.entry.slug} className="min-w-0">
                                            <Link href={item.href} className="hover-lift flex h-full flex-col gap-3 rounded-2xl border border-line bg-surface p-5">
                                                <span className="text-lg font-semibold leading-snug text-ink">
                                                    <span aria-hidden="true">{item.occasion.emoji} </span>
                                                    {item.entry.nav}
                                                </span>
                                                <Countdown
                                                    date={item.next.date}
                                                    dateText={formatHubDate(item.next.date, 'en')}
                                                    approx={item.next.approx}
                                                    strings={{
                                                        days: s.countdownDays,
                                                        today: s.countdownToday,
                                                        tomorrow: s.countdownTomorrow,
                                                        expected: s.dateExpected,
                                                    }}
                                                />
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ) : null}

                        {groups.map((g) => (
                            <section key={g.id} aria-labelledby={`${g.id}-title`} className="border-t border-line py-12 sm:py-16">
                                <h2 id={`${g.id}-title`} className="font-display text-display-m text-ink text-balance">
                                    {g.title}
                                    <span className="ml-2 align-middle text-sm font-medium tracking-normal text-subtle">{g.items.length}</span>
                                </h2>
                                <ul className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                                    {g.items.map((item) => <OccasionCard key={item.entry.slug} item={item} />)}
                                </ul>
                            </section>
                        ))}

                        <section aria-labelledby="more-title" className="border-t border-line py-12 sm:py-16">
                            <h2 id="more-title" className="font-display text-xl font-bold tracking-[-0.02em] text-ink">More ways to find the words</h2>
                            <div className="mt-4 flex flex-wrap gap-x-6">
                                <Link href={landingPath('en')} className="inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline">
                                    Birthday wishes for every person
                                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
                                </Link>
                                <Link href="/tools/birthday-countdown" className="inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline">
                                    Birthday countdown
                                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
                                </Link>
                            </div>
                        </section>
                    </main>
                </PageTransition>

                <SiteFooter />
            </div>
        </>
    );
}
