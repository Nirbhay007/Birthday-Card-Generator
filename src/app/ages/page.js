import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getAllAgePages, getAgePagesSorted, getTotalAgeWishCount, ordinal } from '@/lib/ageWishesData';
import { getAllCategories } from '@/lib/wishesData';
import { getBreadcrumbSchema, getCollectionSchema, getItemListSchema, serializeJsonLd } from '@/lib/seo';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import HubCta, { Ribbon } from '@/components/site/HubCta';
import PageTransition from '@/components/ui/PageTransition';
import CardPreview from '@/components/card-preview/CardPreview';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

export const revalidate = 86400;

export const metadata = {
    title: 'Birthday Wishes by Age: 1st, 16th, 18th, 21st, 30th, 50th, 80th & More',
    description: 'Find the perfect birthday wish for every milestone age: 1st, 5th, 13th, 15th, 16th, 18th, 21st, 25th, 30th, 40th, 50th, 60th, 70th, 80th and 100th. Copy a message or send an interactive card with candles!',
    alternates: {
        canonical: '/ages',
    },
    openGraph: {
        title: 'Birthday Wishes by Milestone Age | BirthdayGen',
        description: 'Milestone-age birthday wishes from a first birthday to a hundredth. Turn any wish into an interactive surprise card!',
        url: `${baseUrl}/ages`,
        siteName: 'BirthdayGen',
        type: 'website',
        images: [{ url: '/api/og?name=Milestones&theme=royal', width: 1200, height: 630, alt: 'Birthday wishes by age' }],
    },
    twitter: {
        card: 'summary_large_image',
        title: 'Birthday Wishes by Milestone Age | BirthdayGen',
        description: 'Milestone-age birthday wishes from a first birthday to a hundredth.',
        images: ['/api/og?name=Milestones&theme=royal'],
    },
};

const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'Wishes by Age', url: '/ages' },
];

/** "18th Birthday Wishes: Welcome to Adulthood" → "Welcome to Adulthood"; "Sweet 16th Birthday Wishes" → "Sweet 16th". */
function tagline(page) {
    const title = String(page.title || '');
    if (title.includes(':')) return title.split(':').slice(1).join(':').trim();
    return title.replace(/\s*Birthday Wishes\s*$/i, '').trim() || page.navTitle;
}

const chip = 'press inline-flex min-h-[44px] items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:border-brand-200 hover:bg-brand-50';

export default function AgesIndexPage() {
    const ages = getAllAgePages();
    const sorted = getAgePagesSorted();
    const allCategories = getAllCategories();
    const categories = allCategories.slice(0, 8);
    const totalWishes = getTotalAgeWishCount();

    const breadcrumbs = getBreadcrumbSchema(baseUrl, CRUMBS);

    const collectionSchema = getCollectionSchema(baseUrl, {
        title: 'Birthday Wishes by Milestone Age',
        shortDescription: 'Milestone-age birthday wishes from a first birthday to a hundredth.',
        canonicalUrl: `${baseUrl}/ages`,
    });

    const itemListSchema = getItemListSchema(
        baseUrl,
        'Milestone Age Birthday Wishes',
        ages.map((a) => ({
            name: `${a.navTitle} Birthday Wishes`,
            description: a.metaDescription || a.title,
            url: `${baseUrl}/ages/${a.age}`,
        }))
    );

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionSchema) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemListSchema) }} />

            <div className="min-h-screen text-ink">
                <SiteNav current="ages" />

                <PageTransition>
                    <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
                        <Breadcrumbs items={CRUMBS} className="pt-2 sm:pt-4" />

                        <header className="grid items-center gap-10 pb-10 pt-4 sm:pb-14 sm:pt-8 lg:grid-cols-12">
                            <div className="lg:col-span-7">
                                <p className="eyebrow">Milestone ages</p>
                                <h1 className="mt-4 font-display text-display-l leading-[1.08] text-ink text-balance sm:leading-[1.02]">
                                    Birthday Wishes for Every{' '}
                                    <span className="relative inline-block whitespace-nowrap">
                                        Milestone Age
                                        <Ribbon className="absolute bottom-[-0.02em] left-0 right-0 w-full" />
                                    </span>
                                </h1>
                                <p className="mt-6 max-w-xl text-body-l text-muted text-pretty">
                                    From a first birthday to a hundredth: {totalWishes} wishes written for the exact age. Pick an age, copy a wish, send a surprise.
                                </p>
                            </div>

                            {/* Real previews, desktop only. */}
                            <div aria-hidden="true" className="relative hidden h-[300px] lg:col-span-5 lg:block">
                                <span
                                    className="pointer-events-none absolute inset-0"
                                    style={{ background: 'radial-gradient(closest-side, rgba(255,178,62,0.14), transparent 75%)' }}
                                />
                                <div className="absolute left-8 top-12 -rotate-6">
                                    <CardPreview theme="elegant" mode="gift" size="tile" name="Nani" className="shadow-lift" />
                                </div>
                                <div className="absolute right-8 top-0 z-10 rotate-[3deg]">
                                    <CardPreview theme="fun" mode="cake" size="sm" name="Aarav" className="shadow-lift" />
                                </div>
                            </div>
                        </header>

                        <section aria-labelledby="ages-title" className="border-t border-line pb-12 pt-10 sm:pb-16 sm:pt-14">
                            <h2 id="ages-title" className="sr-only">Browse by age</h2>
                            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-5">
                                {sorted.map((a, i) => {
                                    const nth = ordinal(a.age);
                                    const suffix = nth.replace(/^\d+/, '');
                                    return (
                                        <li key={a.age} data-reveal="" style={{ '--i': i % 5 }} className="min-w-0">
                                            <Link
                                                href={`/ages/${a.age}`}
                                                className="hover-lift group/age flex h-full min-h-[156px] flex-col rounded-2xl border border-line bg-surface p-4 sm:p-5"
                                            >
                                                <span className="flex items-start justify-between gap-2">
                                                    <span className="font-display text-[clamp(2.5rem,1.9rem+2.2vw,3.5rem)] font-extrabold leading-[0.9] tracking-[-0.05em] text-ink tabular-nums">
                                                        {a.age}
                                                        <span className="ml-0.5 align-top text-base font-bold tracking-normal text-brand-600">{suffix}</span>
                                                    </span>
                                                    <ArrowRight
                                                        size={16}
                                                        strokeWidth={1.75}
                                                        aria-hidden="true"
                                                        className="mt-1 shrink-0 text-subtle transition-transform duration-160 ease-expo fine:group-hover/age:translate-x-0.5 fine:group-hover/age:text-brand-700"
                                                    />
                                                </span>
                                                <span className="mt-3 text-[15px] font-semibold leading-snug text-ink text-balance">
                                                    <span className="sr-only">{nth} birthday: </span>
                                                    {tagline(a)}
                                                </span>
                                                <span className="mt-auto pt-2 text-sm tabular-nums text-subtle">{a.wishes.length} wishes</span>
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>

                        <div className="pb-4 sm:pb-8">
                            <HubCta
                                title="Turn their milestone into a moment"
                                sub="Their age on the candles, your favourite photos and their song. Free, in about a minute."
                                previewName="Ananya"
                            />
                        </div>

                        <section aria-labelledby="rel-title" className="py-12 sm:py-16">
                            <div className="grid gap-6 lg:grid-cols-12">
                                <div className="lg:col-span-4">
                                    <h2 id="rel-title" className="font-display text-display-m text-ink text-balance">
                                        Or Browse by Relationship
                                    </h2>
                                    <p className="mt-2 text-[15px] text-muted">Know who it is for but not the vibe? Start here.</p>
                                </div>
                                <div className="lg:col-span-8">
                                    <ul className="flex flex-wrap gap-2">
                                        {categories.map((c) => (
                                            <li key={c.slug}>
                                                <Link href={`/wishes/${c.slug}`} className={chip}>{c.navTitle}</Link>
                                            </li>
                                        ))}
                                    </ul>
                                    <Link
                                        href="/wishes"
                                        className="group/all mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
                                    >
                                        All {allCategories.length} collections
                                        <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/all:translate-x-0.5" />
                                    </Link>
                                </div>
                            </div>
                        </section>
                    </main>
                </PageTransition>

                <SiteFooter />
            </div>
        </>
    );
}
