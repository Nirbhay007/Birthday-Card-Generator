import React from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowDown, ArrowRight, ChevronDown } from 'lucide-react';
import { WISH_CATEGORIES, getCategoryBySlug, getAllCategories, getGroupForSlug, getRelationshipForSlug, withCurrentYear } from '@/lib/wishesData';
import { getBreadcrumbSchema, getItemListSchema, getCollectionSchema, getFAQSchema, serializeJsonLd } from '@/lib/seo';
import WishCard, { PrefillLink } from './WishCard';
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
    return WISH_CATEGORIES.map((cat) => ({
        slug: cat.slug,
    }));
}

// Personalized share preview per category (e.g. "Mom!" on a princess theme)
const OG_THEMES = {
    'mom': 'princess', 'dad': 'elegant', 'sister': 'princess', 'brother': 'retro',
    'husband': 'royal', 'wife': 'royal', 'boyfriend': 'midnight', 'girlfriend': 'princess',
    'son': 'unicorn', 'daughter': 'unicorn', 'grandma': 'elegant', 'grandpa': 'elegant',
    'coworker': 'minimal', 'teacher': 'elegant', 'belated': 'fun', 'romantic': 'royal',
    'milestones': 'royal',
};
const OG_NAME_OVERRIDES = { 'milestones': 'Milestones', 'short-sweet': 'Friends' };

export async function generateMetadata({ params }) {
    const { slug } = await params;
    const category = getCategoryBySlug(slug);

    if (!category) {
        return {
            title: 'Birthday Wishes Category Not Found',
            description: 'The requested birthday wishes category could not be found.',
        };
    }

    const ogName = OG_NAME_OVERRIDES[slug] || category.navTitle;
    const ogImage = `/api/og?name=${encodeURIComponent(ogName)}&theme=${OG_THEMES[slug] || 'fun'}`;
    const title = withCurrentYear(category.metaTitle);

    return {
        title,
        description: category.metaDescription,
        alternates: {
            canonical: `/wishes/${slug}`,
        },
        openGraph: {
            title,
            description: category.metaDescription,
            url: `${baseUrl}/wishes/${slug}`,
            siteName: 'BirthdayGen',
            type: 'article',
            images: [{ url: ogImage, width: 1200, height: 630, alt: `Birthday wishes for ${ogName}` }],
        },
        twitter: {
            card: 'summary_large_image',
            title,
            description: category.metaDescription,
            images: [ogImage],
        },
    };
}

// The name on the mini card previews: what this person is actually called.
const PREVIEW_NAMES = {
    'best-friend': 'Bestie', 'friend': 'Rohan', 'romantic': 'My Love', 'crush': 'Meera',
    'husband': 'Arjun', 'wife': 'Priya', 'boyfriend': 'Kabir', 'girlfriend': 'Riya',
    'mom': 'Mom', 'dad': 'Dad', 'sister': 'Sis', 'brother': 'Bro', 'son': 'Aarav', 'daughter': 'Anaya',
    'grandma': 'Grandma', 'grandpa': 'Grandpa', 'uncle': 'Uncle', 'aunt': 'Aunty', 'cousin': 'Ishaan',
    'nephew': 'Vihaan', 'niece': 'Myra', 'coworker': 'Neha', 'boss': 'Vikram', 'teacher': 'Ma’am',
};
// Free looks only (the preview shows what a free card really looks like).
const CALM_SLUGS = new Set(['dad', 'grandma', 'grandpa', 'teacher', 'boss', 'coworker', 'family', 'quotes', 'uncle', 'aunt']);

const LAZY = '[content-visibility:auto] [contain-intrinsic-size:auto_700px]';

// Sibling-collection labels per WISH_GROUPS id ("More in in your language" read badly).
const MORE_LABELS = {
    love: 'More love and romance',
    friends: 'More for friends',
    family: 'More for family',
    languages: 'More languages',
    work: 'More for work and school',
    moments: 'More captions and quotes',
};

function otherCollections(all, slug, exclude, count = 6) {
    const start = Math.max(0, all.findIndex((c) => c.slug === slug));
    const out = [];
    for (let k = 1; k < all.length && out.length < count; k++) {
        const c = all[(start + k) % all.length];
        if (!exclude.has(c.slug)) out.push(c);
    }
    return out;
}

const chip = 'press inline-flex min-h-[44px] items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:border-brand-200 hover:bg-brand-50';

export default async function CategoryWishesPage({ params }) {
    const { slug } = await params;
    const category = getCategoryBySlug(slug);

    if (!category) {
        notFound();
    }

    const allCategories = getAllCategories();
    const group = getGroupForSlug(slug);
    const siblings = (group?.categories || []).filter((c) => c.slug !== slug);
    const exclude = new Set([slug, ...siblings.map((c) => c.slug)]);
    const others = otherCollections(allCategories, slug, exclude);
    const relationship = getRelationshipForSlug(slug);
    const previewName = PREVIEW_NAMES[slug] || 'Ananya';
    const previewTheme = CALM_SLUGS.has(slug) ? 'elegant' : 'fun';
    const source = `wishes/${category.slug}`;

    const crumbs = [
        { name: 'Home', url: '/' },
        { name: 'Wishes Hub', url: '/wishes' },
        { name: category.navTitle, url: `/wishes/${category.slug}` },
    ];
    const breadcrumbs = getBreadcrumbSchema(baseUrl, crumbs);

    const collectionSchema = getCollectionSchema(baseUrl, { ...category, metaTitle: withCurrentYear(category.metaTitle) });
    const itemListSchema = getItemListSchema(baseUrl, withCurrentYear(category.title), category.wishes);
    const faqSchema = category.faqs && category.faqs.length > 0 ? getFAQSchema(category.faqs) : null;

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionSchema) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemListSchema) }} />
            {faqSchema && (
                <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqSchema) }} />
            )}

            <div className="min-h-screen text-ink">
                <SiteNav current="wishes" />

                <PageTransition>
                    <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
                        <Breadcrumbs items={crumbs} className="pt-2 sm:pt-4" />

                        {/* Hero */}
                        <header className="grid items-center gap-10 pb-10 pt-4 sm:pb-14 sm:pt-8 lg:grid-cols-12">
                            <div className="lg:col-span-7">
                                <p className="eyebrow">
                                    {category.wishes.length} wishes{group ? ` · ${group.title}` : ''}
                                </p>
                                <h1 className="mt-4 font-display text-display-l text-ink text-balance">
                                    {withCurrentYear(category.title)}
                                </h1>
                                <Ribbon className="mt-6 w-16" />
                                <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted text-pretty sm:text-body-l">
                                    {withCurrentYear(category.intro)}
                                </p>
                                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                                    <PrefillLink
                                        href="/#create"
                                        trackEvent="cta_click"
                                        trackLabel="wish_create"
                                        prefill={{ source: 'hub', ...(relationship ? { relationship } : {}) }}
                                        className="press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-base font-semibold text-white hover:bg-brand-700 fine:hover:shadow-glow-flame"
                                    >
                                        Create a free card
                                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </PrefillLink>
                                    <a
                                        href="#wishes"
                                        className="press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-7 text-base font-semibold text-ink hover:bg-paper-2"
                                    >
                                        Read the {category.wishes.length} wishes
                                        <ArrowDown size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </a>
                                </div>
                            </div>

                            <div aria-hidden="true" className="relative hidden h-[340px] lg:col-span-5 lg:block">
                                <span
                                    className="pointer-events-none absolute inset-0"
                                    style={{ background: 'radial-gradient(closest-side, rgba(255,178,62,0.14), transparent 75%)' }}
                                />
                                <div className="absolute left-6 top-14 -rotate-6">
                                    <CardPreview theme={previewTheme} mode="gift" size="tile" name={previewName} className="shadow-lift" />
                                </div>
                                <div className="absolute right-6 top-2 z-10 rotate-[3deg]">
                                    <CardPreview
                                        theme={previewTheme}
                                        mode="reveal"
                                        size="sm"
                                        name={previewName}
                                        message={category.wishes[0]?.text}
                                        className="shadow-lift"
                                    />
                                </div>
                            </div>
                        </header>

                        {/* CLS-safe non-intrusive monetization slot placeholder (inactive by default) */}
                        <MonetizationSlot slotId="wishes-top" className="my-4" />

                        {/* Wishes */}
                        <section id="wishes" aria-labelledby="wishes-title" className="scroll-mt-24 border-t border-line pb-12 pt-10 sm:pb-16 sm:pt-14">
                            <h2 id="wishes-title" className="font-display text-display-m text-ink text-balance">
                                {/^best\b/i.test(category.navTitle) ? '' : 'Best '}{category.navTitle} Birthday Messages
                            </h2>
                            <p className="mt-2 text-[15px] text-muted">Copy one, or tap Use In Card to start their card with it.</p>
                            <div className="mt-8 md:columns-2 md:gap-5">
                                {category.wishes.map((wish, i) => (
                                    <WishCard key={wish.id} wish={wish} source={source} revealIndex={i < Math.ceil(category.wishes.length / 2) ? 0 : 1} />
                                ))}
                            </div>
                        </section>

                        {/* Mini plan ladder */}
                        <div className="border-t border-line py-12 sm:py-16">
                            <PremiumComparisonBanner
                                relationship={relationship}
                                source={source}
                                title={relationship ? `Going all out for your ${relationship.toLowerCase()}?` : undefined}
                            />
                        </div>

                        {/* Expert tips */}
                        {category.tips && category.tips.length > 0 && (
                            <section aria-labelledby="tips-title" className="border-t border-line py-12 sm:py-16">
                                <div className="grid gap-8 lg:grid-cols-12">
                                    <h2 id="tips-title" className="font-display text-display-m text-ink text-balance lg:col-span-4">
                                        Tips for the Perfect {category.navTitle} Birthday Wish
                                    </h2>
                                    <ol className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:col-span-8">
                                        {category.tips.map((tip, idx) => (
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
                        {category.faqs && category.faqs.length > 0 && (
                            <section aria-labelledby="faq-title" className={`border-t border-line py-12 sm:py-16 ${LAZY}`}>
                                <div className="grid gap-8 lg:grid-cols-12">
                                    <h2 id="faq-title" className="font-display text-display-m text-ink lg:col-span-4">
                                        Frequently Asked Questions
                                    </h2>
                                    <div className="divide-y divide-line rounded-card border border-line bg-surface lg:col-span-8">
                                        {category.faqs.map((faq, idx) => (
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
                            <HubCta relationship={relationship} previewName={previewName} theme={previewTheme} />
                        </div>

                        {/* Internal links */}
                        <section aria-labelledby="explore-title" className="py-12 sm:py-16">
                            <h2 id="explore-title" className="font-display text-xl font-bold tracking-[-0.02em] text-ink">
                                Explore More Birthday Wish Collections
                            </h2>
                            {siblings.length > 0 ? (
                                <>
                                    <p className="mt-5 text-sm font-medium text-muted">{MORE_LABELS[group.id] || `More in ${group.title.toLowerCase()}`}</p>
                                    <ul className="mt-3 flex flex-wrap gap-2">
                                        {siblings.map((c) => (
                                            <li key={c.slug}>
                                                <Link href={`/wishes/${c.slug}`} className={chip}>{c.navTitle}</Link>
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            ) : null}
                            {others.length > 0 ? (
                                <>
                                    <p className="mt-6 text-sm font-medium text-muted">Other collections</p>
                                    <ul className="mt-3 flex flex-wrap gap-2">
                                        {others.map((c) => (
                                            <li key={c.slug}>
                                                <Link href={`/wishes/${c.slug}`} className={chip}>{c.navTitle}</Link>
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            ) : null}
                            <div className="mt-6 flex flex-wrap gap-x-6">
                                <Link
                                    href="/wishes"
                                    className="group/all inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
                                >
                                    All {allCategories.length} collections
                                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/all:translate-x-0.5" />
                                </Link>
                                <Link
                                    href="/ages"
                                    className="group/age inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
                                >
                                    Wishes by milestone age
                                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/age:translate-x-0.5" />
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
