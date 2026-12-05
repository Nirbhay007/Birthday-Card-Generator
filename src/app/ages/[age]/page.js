import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowDown, ArrowRight, ChevronDown } from 'lucide-react';
import { AGE_PAGES, getAgePage, getAgePagesSorted, ordinal } from '@/lib/ageWishesData';
import { getAllCategories, withCurrentYear } from '@/lib/wishesData';
import { getBreadcrumbSchema, getItemListSchema, getCollectionSchema, getFAQSchema, serializeJsonLd } from '@/lib/seo';
import WishCard, { PrefillLink } from '@/app/wishes/[slug]/WishCard';
import MonetizationSlot from '@/components/MonetizationSlot';
import PremiumComparisonBanner from '@/components/PremiumComparisonBanner';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import HubCta, { Ribbon } from '@/components/site/HubCta';
import PageTransition from '@/components/ui/PageTransition';
import CardPreview from '@/components/card-preview/CardPreview';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

export const revalidate = 86400;

export async function generateStaticParams() {
    return AGE_PAGES.map((a) => ({
        age: a.age,
    }));
}

export async function generateMetadata({ params }) {
    const { age } = await params;
    const page = getAgePage(age);

    if (!page) {
        return {
            title: 'Birthday Wishes by Age Not Found',
            description: 'The requested milestone-age birthday wishes could not be found.',
        };
    }

    const ogImage = `/api/og?name=${encodeURIComponent(page.navTitle)}&age=${page.age}&theme=${page.theme || 'fun'}`;
    const title = withCurrentYear(page.metaTitle);

    return {
        title,
        description: page.metaDescription,
        alternates: {
            canonical: `/ages/${page.age}`,
        },
        openGraph: {
            title,
            description: page.metaDescription,
            url: `${baseUrl}/ages/${page.age}`,
            siteName: 'BirthdayGen',
            type: 'article',
            images: [{ url: ogImage, width: 1200, height: 630, alt: `${page.navTitle} birthday wishes` }],
        },
        twitter: {
            card: 'summary_large_image',
            title,
            description: page.metaDescription,
            images: [ogImage],
        },
    };
}

const LAZY = '[content-visibility:auto] [contain-intrinsic-size:auto_700px]';
const chip = 'press inline-flex min-h-[44px] items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:border-brand-200 hover:bg-brand-50';

export default async function AgeWishesPage({ params }) {
    const { age } = await params;
    const page = getAgePage(age);

    if (!page) {
        notFound();
    }

    const sortedAges = getAgePagesSorted();
    const otherAges = sortedAges.filter((a) => a.age !== page.age);
    const allCategories = getAllCategories();
    const categories = allCategories.slice(0, 8);
    const nth = ordinal(page.age);
    const n = Number(page.age);
    const previewTheme = n >= 30 ? 'elegant' : 'fun';
    const source = `ages/${page.age}`;
    const half = Math.ceil(page.wishes.length / 2);

    const crumbs = [
        { name: 'Home', url: '/' },
        { name: 'Wishes by Age', url: '/ages' },
        { name: page.navTitle, url: `/ages/${page.age}` },
    ];
    const breadcrumbs = getBreadcrumbSchema(baseUrl, crumbs);

    const collectionSchema = getCollectionSchema(baseUrl, { ...page, metaTitle: withCurrentYear(page.metaTitle), canonicalUrl: `${baseUrl}/ages/${page.age}` });
    const itemListSchema = getItemListSchema(baseUrl, withCurrentYear(page.title), page.wishes);
    const faqSchema = page.faqs && page.faqs.length > 0 ? getFAQSchema(page.faqs) : null;

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionSchema) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemListSchema) }} />
            {faqSchema && (
                <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqSchema) }} />
            )}

            <div className="min-h-screen text-ink">
                <SiteNav current="ages" />

                <PageTransition>
                    <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
                        <Breadcrumbs items={crumbs} className="pt-2 sm:pt-4" />

                        {/* Hero */}
                        <header className="grid items-center gap-10 pb-10 pt-4 sm:pb-14 sm:pt-8 lg:grid-cols-12">
                            <div className="lg:col-span-7">
                                <p className="eyebrow">Turning {page.age} · {page.wishes.length} wishes</p>
                                <h1 className="mt-4 font-display text-display-l text-ink text-balance">
                                    {withCurrentYear(page.title)}
                                </h1>
                                <Ribbon className="mt-6 w-16" />
                                <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted text-pretty sm:text-body-l">
                                    {withCurrentYear(page.intro)}
                                </p>
                                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                                    <PrefillLink
                                        href="/#create"
                                        trackEvent="cta_click"
                                        trackLabel="age_create"
                                        prefill={{ source: 'hub' }}
                                        className="press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-base font-semibold text-white hover:bg-brand-700 fine:hover:shadow-glow-flame"
                                    >
                                        Create a free card
                                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </PrefillLink>
                                    <a
                                        href="#wishes"
                                        className="press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-7 text-base font-semibold text-ink hover:bg-paper-2"
                                    >
                                        Read the {page.wishes.length} wishes
                                        <ArrowDown size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </a>
                                </div>
                            </div>

                            <div aria-hidden="true" className="relative hidden h-[340px] lg:col-span-5 lg:block">
                                <span
                                    className="pointer-events-none absolute inset-0"
                                    style={{ background: 'radial-gradient(closest-side, rgba(255,178,62,0.14), transparent 75%)' }}
                                />
                                <span className="absolute left-2 top-0 select-none font-display text-[11rem] font-extrabold leading-none tracking-[-0.06em] text-ink/[0.06] tabular-nums">
                                    {page.age}
                                </span>
                                <div className="absolute right-6 top-6 z-10 rotate-[3deg]">
                                    <CardPreview theme={previewTheme} mode="cake" size="sm" name="Ananya" className="shadow-lift" />
                                </div>
                                <div className="absolute bottom-6 left-16 -rotate-6">
                                    <CardPreview theme={previewTheme} mode="gift" size="tile" name="Ananya" className="shadow-lift" />
                                </div>
                            </div>
                        </header>

                        <MonetizationSlot slotId="ages-top" className="my-4" />

                        {/* Wishes */}
                        <section id="wishes" aria-labelledby="wishes-title" className="scroll-mt-24 border-t border-line pb-12 pt-10 sm:pb-16 sm:pt-14">
                            <h2 id="wishes-title" className="font-display text-display-m text-ink text-balance">
                                Best {page.navTitle} Birthday Messages
                            </h2>
                            <p className="mt-2 text-[15px] text-muted">Copy one, or tap Use In Card to start their card with it.</p>
                            <div className="mt-8 md:columns-2 md:gap-5">
                                {page.wishes.map((wish, i) => (
                                    <WishCard key={wish.id} wish={wish} source={source} revealIndex={i < half ? 0 : 1} />
                                ))}
                            </div>
                        </section>

                        {/* Mini plan ladder */}
                        <div className="border-t border-line py-12 sm:py-16">
                            <PremiumComparisonBanner source={source} title={`Make their ${nth} birthday unforgettable`} />
                        </div>

                        {page.tips && page.tips.length > 0 && (
                            <section aria-labelledby="tips-title" className="border-t border-line py-12 sm:py-16">
                                <div className="grid gap-8 lg:grid-cols-12">
                                    <h2 id="tips-title" className="font-display text-display-m text-ink text-balance lg:col-span-4">
                                        Tips for a Perfect {page.navTitle} Birthday
                                    </h2>
                                    <ol className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:col-span-8">
                                        {page.tips.map((tip, idx) => (
                                            <li key={idx} className="flex gap-4 border-t border-line-strong pt-4">
                                                <span className="font-display text-sm font-bold tabular-nums text-brand-600">
                                                    {String(idx + 1).padStart(2, '0')}
                                                </span>
                                                <p className="text-[15px] leading-relaxed text-ink-2 text-pretty">{tip}</p>
                                            </li>
                                        ))}
                                    </ol>
                                </div>
                            </section>
                        )}

                        {/* FAQ (visible text === FAQPage JSON-LD text) */}
                        {page.faqs && page.faqs.length > 0 && (
                            <section aria-labelledby="faq-title" className={`border-t border-line py-12 sm:py-16 ${LAZY}`}>
                                <div className="grid gap-8 lg:grid-cols-12">
                                    <h2 id="faq-title" className="font-display text-display-m text-ink lg:col-span-4">
                                        Frequently Asked Questions
                                    </h2>
                                    <div className="divide-y divide-line rounded-card border border-line bg-surface lg:col-span-8">
                                        {page.faqs.map((faq, idx) => (
                                            <details key={idx} open={idx === 0} className="group/faq [&_summary::-webkit-details-marker]:hidden">
                                                <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left text-base font-semibold text-ink sm:px-6">
                                                    <span className="text-pretty">{faq.question}</span>
                                                    <ChevronDown
                                                        size={20}
                                                        strokeWidth={1.75}
                                                        aria-hidden="true"
                                                        className="shrink-0 text-muted transition-transform duration-240 ease-expo group-open/faq:rotate-180"
                                                    />
                                                </summary>
                                                <p className="px-5 pb-5 text-[15px] leading-relaxed text-muted text-pretty sm:px-6">{faq.answer}</p>
                                            </details>
                                        ))}
                                    </div>
                                </div>
                            </section>
                        )}

                        <div className="py-4 sm:py-8">
                            <HubCta
                                title={`Turn these words into their ${nth} birthday surprise`}
                                previewName="Ananya"
                                theme={previewTheme}
                            />
                        </div>

                        {/* Internal links */}
                        <section aria-labelledby="explore-title" className="py-12 sm:py-16">
                            <h2 id="explore-title" className="font-display text-xl font-bold tracking-[-0.02em] text-ink">
                                Explore Other Milestone Ages
                            </h2>
                            <ul className="mt-5 grid grid-cols-5 gap-2 sm:flex sm:flex-wrap">
                                {otherAges.map((a) => (
                                    <li key={a.age}>
                                        <Link
                                            href={`/ages/${a.age}`}
                                            aria-label={`${ordinal(a.age)} birthday wishes`}
                                            className="press flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-line-strong bg-surface px-2 font-display text-base font-bold tabular-nums text-ink hover:border-brand-200 hover:bg-brand-50 sm:px-4"
                                        >
                                            {a.age}
                                        </Link>
                                    </li>
                                ))}
                            </ul>

                            <h2 className="mt-10 font-display text-xl font-bold tracking-[-0.02em] text-ink">
                                Or Browse Wishes by Relationship
                            </h2>
                            <ul className="mt-5 flex flex-wrap gap-2">
                                {categories.map((c) => (
                                    <li key={c.slug}>
                                        <Link href={`/wishes/${c.slug}`} className={chip}>{c.navTitle}</Link>
                                    </li>
                                ))}
                            </ul>
                            <Link
                                href="/wishes"
                                className="group/all mt-5 inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
                            >
                                All {allCategories.length} collections
                                <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/all:translate-x-0.5" />
                            </Link>
                        </section>
                    </main>
                </PageTransition>

                <SiteFooter />
            </div>
        </>
    );
}
