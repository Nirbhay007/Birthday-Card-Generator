import React from 'react';
import Link from 'next/link';
import {
    Sparkles, Heart, Laugh, Users, Award, MessageCircle, ArrowRight, HeartHandshake, Glasses, Flower2, Gamepad2,
    Crown, Gem, Flame, Smile, Rocket, Rainbow, Cake, Coffee, Briefcase, GraduationCap, Clock, Languages, Camera, Quote,
} from 'lucide-react';
import { isLive } from '@/content/schema';
import { getLanding } from '@/content/landing/index';
import { listOccasionEntries } from '@/content/occasions/index';
import { LOCALES, OCCASIONS_INDEX_PATH, landingPath, occasionPath } from '@/lib/i18n/locales';
import { alternatesFor } from '@/lib/seoRoutes';
import { SITE_NAME, SITE_URL, absoluteUrl } from '@/lib/site';
import { TOOL_LABELS } from '@/components/hubs/hubCopy';
import { CHIP } from '@/components/hubs/wishStyles';
import { getAllCategories, getGroupedCategories, getTotalWishCount, WISH_CATEGORIES } from '@/lib/wishesData';
import { getAgePagesSorted, ordinal } from '@/lib/ageWishesData';
import { getBreadcrumbSchema, getCollectionSchema, getItemListSchema, serializeJsonLd } from '@/lib/seo';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import HubCta, { Ribbon } from '@/components/site/HubCta';
import PageTransition from '@/components/ui/PageTransition';
import CardPreview from '@/components/card-preview/CardPreview';
import WishCard from './[slug]/WishCard';

const baseUrl = SITE_URL;

export const revalidate = 86400;

const TOTAL_WISHES = getTotalWishCount();
const TOTAL_COLLECTIONS = WISH_CATEGORIES.length;

const FEATURED_WISHES = [
    {
        category: 'Best Friend',
        source: 'wishes/best-friend',
        wish: {
            id: 'feat-bf',
            text: "Happy Birthday to my favorite human! Thank you for being the calm in my storm, the soundtrack to my joy, and my absolute ride-or-die. Let's make this year legendary!",
            tags: ['Best Friend', 'Ride-or-Die'],
        },
    },
    {
        category: 'Romantic & Partner',
        source: 'wishes/romantic',
        wish: {
            id: 'feat-rom',
            text: 'To the love of my life: every day with you is a gift, but today is the most special of all. Happy Birthday to my favorite person in the entire world. I love you more than words can express!',
            tags: ['Romantic', 'Heartfelt'],
        },
    },
    {
        category: 'Mom',
        source: 'wishes/mom',
        wish: {
            id: 'feat-mom',
            text: 'Happy Birthday, Mom! Thank you for your unconditional love, endless patience, and for always being my biggest cheerleader. You deserve the world and so much more today!',
            tags: ['Mom', 'Gratitude'],
        },
    },
    {
        category: 'Funny & Playful',
        source: 'wishes/funny',
        wish: {
            id: 'feat-fun',
            text: "Happy Birthday! Don't think of it as getting older, think of it as leveling up in life with bonus cake privileges. May your candles cost less than your cake this year!",
            tags: ['Funny', 'Humor'],
        },
    },
];

// Asymmetric spans (DESIGN.md §12: no rows of equal cards).
// Equal halves on tablets (a 5/12 card is too narrow for the action row at
// 768px); the 7/5 asymmetry starts at lg.
const FEATURED_SPANS = ['md:col-span-6 lg:col-span-7', 'md:col-span-6 lg:col-span-5', 'md:col-span-6 lg:col-span-5', 'md:col-span-6 lg:col-span-7'];

const JUMP_TO = ['best-friend', 'mom', 'romantic', 'funny', 'dad', 'husband', 'wife', 'sister'];

const DESCRIPTION = `Explore ${TOTAL_WISHES} curated birthday wishes in ${TOTAL_COLLECTIONS} collections for best friends, partners, family, regional languages and milestones. Copy a quote or turn it into an interactive birthday card with candles.`;

// The share image is wishes/opengraph-image.js (built once, static); no image
// fields here, so the file convention applies. hreflang lists /hi and
// /hinglish once they are approved.
const { canonical: CANONICAL, languages: LANGUAGES } = alternatesFor('/wishes');

export const metadata = {
    title: 'Birthday Wishes, Quotes & Greetings Library',
    description: DESCRIPTION,
    alternates: LANGUAGES ? { canonical: CANONICAL, languages: LANGUAGES } : { canonical: CANONICAL },
    openGraph: {
        title: `Birthday Wishes & Message Library | ${SITE_NAME}`,
        description: 'Find the perfect birthday message and turn it into a personalized birthday page with candles they blow out and music.',
        url: absoluteUrl(CANONICAL),
        siteName: SITE_NAME,
        type: 'website',
        locale: LOCALES.en.ogLocale,
    },
    twitter: {
        card: 'summary_large_image',
        title: `Birthday Wishes & Message Library | ${SITE_NAME}`,
        description: 'Find the perfect birthday message and turn it into a personalized birthday page.',
    },
};

const CATEGORY_ICONS = {
    'best-friend': Users,
    'funny': Laugh,
    'romantic': Heart,
    'family': Heart,
    'milestones': Award,
    'short-sweet': MessageCircle,
    'mom': HeartHandshake,
    'dad': Glasses,
    'sister': Flower2,
    'brother': Gamepad2,
    'husband': Crown,
    'wife': Gem,
    'boyfriend': Flame,
    'girlfriend': Smile,
    'son': Rocket,
    'daughter': Rainbow,
    'grandma': Cake,
    'grandpa': Coffee,
    'coworker': Briefcase,
    'teacher': GraduationCap,
    'belated': Clock,
    'marathi': Languages,
    'tamil': Languages,
    'telugu': Languages,
    'bengali': Languages,
    'punjabi': Languages,
    'kannada': Languages,
    'bhabhi': Flower2,
    'jiju': Gamepad2,
    'sister-in-law': Flower2,
    'brother-in-law': Gamepad2,
    'mother-in-law': HeartHandshake,
    'father-in-law': Glasses,
    'daughter-in-law': Rainbow,
    'employee': Briefcase,
    'kids': Rocket,
    'myself': Smile,
    'with-name': Quote,
    'uncle': Users,
    'aunt': Heart,
    'cousin': Sparkles,
    'nephew': Rocket,
    'niece': Rainbow,
    'boss': Briefcase,
    'friend': Smile,
    'crush': Flame,
    'captions': Camera,
    'whatsapp-status': MessageCircle,
    'quotes': Quote,
};

const TIPS = [
    {
        title: 'Make it personal',
        body: 'Recall a specific funny moment, inside joke or milestone you shared this past year. One real detail beats ten adjectives.',
    },
    {
        title: 'Wish for their future',
        body: 'Say what you hope the year ahead brings them: the trip, the job, the calm. It shows you know what they are working towards.',
    },
    {
        title: 'Pair it with photos and music',
        body: 'A text scrolls away in an hour. Add a few photos and their song in a card and the words become something they replay.',
    },
];

const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'Wishes', url: '/wishes' },
];

// Content-heavy sections below the fold render lazily (DESIGN.md §9).
const LAZY_SECTION = '[content-visibility:auto] [contain-intrinsic-size:auto_2400px]';

export default function WishesIndexPage() {
    const categories = getAllCategories();
    const groups = getGroupedCategories();
    const ages = getAgePagesSorted();
    const bySlug = new Map(categories.map((c) => [c.slug, c]));
    const jumpTo = JUMP_TO.map((slug) => bySlug.get(slug)).filter(Boolean);

    const breadcrumbs = getBreadcrumbSchema(baseUrl, CRUMBS);

    // Ways in beside the relationship collections: occasions, other languages, free tools.
    // Only approved hubs are linked (drafts stay unlinked).
    const occasionLinks = listOccasionEntries('en', { live: true }).map((e) => ({
        key: e.slug, href: occasionPath('en', e.slug), label: e.nav, lang: undefined,
    }));
    const languageLinks = ['hi', 'hinglish']
        .filter((lang) => isLive(getLanding(lang)))
        .map((lang) => ({
            key: lang,
            href: landingPath(lang),
            label: lang === 'hi' ? 'हिन्दी शुभकामनाएं' : 'Hinglish wishes',
            lang: LOCALES[lang].htmlLang,
        }));
    const toolLinks = Object.entries(TOOL_LABELS).map(([slug, label]) => ({ key: slug, href: `/tools/${slug}`, label, lang: undefined }));
    const strips = [
        { id: 'strip-occasions', title: 'Festivals and occasions', links: occasionLinks, all: { href: OCCASIONS_INDEX_PATH, label: 'All occasions' } },
        { id: 'strip-languages', title: 'In Hindi and Hinglish', links: languageLinks, all: null },
        { id: 'strip-tools', title: 'Free tools', links: toolLinks, all: null },
    ].filter((strip) => strip.links.length > 0);

    const collectionSchema = getCollectionSchema(baseUrl, {
        title: 'Birthday Wishes, Quotes & Greetings Library',
        shortDescription: `Explore ${TOTAL_WISHES} curated birthday wishes for best friends, lovers, family, regional languages, and milestones.`,
        canonicalUrl: `${baseUrl}/wishes`,
    });

    const itemListSchema = getItemListSchema(
        baseUrl,
        'Birthday Wishes Categories',
        categories.map((c) => ({
            name: `${c.navTitle} Birthday Wishes`,
            description: c.shortDescription || c.title,
            url: `${baseUrl}/wishes/${c.slug}`,
        }))
    );

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(collectionSchema) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemListSchema) }} />

            <div className="min-h-screen text-ink">
                <SiteNav current="wishes" />

                <PageTransition>
                    <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
                        <Breadcrumbs items={CRUMBS} className="pt-2 sm:pt-4" />

                        {/* Hero */}
                        <header className="grid items-center gap-10 pb-12 pt-4 sm:pb-16 sm:pt-8 lg:grid-cols-12 lg:pb-20">
                            <div className="lg:col-span-7">
                                <p className="eyebrow">Wishes library</p>
                                <h1 className="mt-4 font-display text-display-l leading-[1.08] text-ink text-balance sm:leading-[1.02]">
                                    Find the{' '}
                                    <span className="relative inline-block whitespace-nowrap">
                                        Perfect Words
                                        <Ribbon className="absolute bottom-[-0.02em] left-0 right-0 w-full" />
                                    </span>{' '}
                                    for Every Birthday
                                </h1>
                                <p className="mt-6 max-w-xl text-body-l text-muted text-pretty">
                                    {TOTAL_WISHES} hand-picked wishes in {TOTAL_COLLECTIONS} collections. Copy one, or turn it into a card they can open.
                                </p>

                                <dl className="mt-7 grid max-w-md grid-cols-3 divide-x divide-line rounded-2xl border border-line bg-surface/70">
                                    {[
                                        [TOTAL_WISHES, 'wishes'],
                                        [TOTAL_COLLECTIONS, 'collections'],
                                        [ages.length, 'milestone ages'],
                                    ].map(([value, label]) => (
                                        <div key={label} className="flex flex-col-reverse justify-end px-4 py-3">
                                            <dt className="text-sm leading-tight text-muted">{label}</dt>
                                            <dd className="font-display text-2xl font-extrabold leading-tight tabular-nums text-ink">{value}</dd>
                                        </div>
                                    ))}
                                </dl>

                                <nav aria-label="Jump to a collection" className="mt-8">
                                    <p className="mb-3 text-sm font-medium text-muted">Jump to</p>
                                    <ul className="flex flex-wrap gap-2">
                                        {jumpTo.map((c) => (
                                            <li key={c.slug}>
                                                <Link
                                                    href={`/wishes/${c.slug}`}
                                                    className="press inline-flex min-h-[44px] items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:border-brand-200 hover:bg-brand-50"
                                                >
                                                    {c.navTitle}
                                                </Link>
                                            </li>
                                        ))}
                                    </ul>
                                </nav>
                            </div>

                            {/* Real previews, desktop only (mobile goes straight to content). */}
                            <div aria-hidden="true" className="relative hidden h-[360px] lg:col-span-5 lg:block">
                                <span
                                    className="pointer-events-none absolute inset-0"
                                    style={{ background: 'radial-gradient(closest-side, rgba(255,178,62,0.14), transparent 75%)' }}
                                />
                                <div className="absolute left-0 top-20 -rotate-6">
                                    <CardPreview theme="fun" mode="gift" size="tile" name="Riya" className="shadow-lift" />
                                </div>
                                <div className="absolute left-1/2 top-2 z-10 -translate-x-1/2 rotate-[2deg]">
                                    <CardPreview theme="elegant" mode="reveal" size="sm" name="Maa" message="Thank you for every packed lunch and every late-night call." className="shadow-lift" />
                                </div>
                                <div className="absolute right-4 top-28 rotate-[7deg]">
                                    <CardPreview theme="fun" mode="cake" size="tile" name="Kabir" className="shadow-lift" />
                                </div>
                            </div>
                        </header>

                        {/* Featured wishes */}
                        <section aria-labelledby="featured-title" className="border-t border-line py-12 sm:py-16">
                            <div className="max-w-2xl">
                                <h2 id="featured-title" className="font-display text-display-m text-ink text-balance">
                                    Start with one of these
                                </h2>
                                <p className="mt-2 text-[15px] text-muted text-pretty">
                                    Copy it, or tap Use in card to drop it straight into a new card.
                                </p>
                            </div>
                            <div className="mt-8 grid grid-cols-1 gap-x-5 md:grid-cols-12">
                                {FEATURED_WISHES.map((item, i) => (
                                    <div key={item.wish.id} className={`flex flex-col ${FEATURED_SPANS[i]}`}>
                                        <WishCard wish={item.wish} source={item.source} revealIndex={i} fill />
                                    </div>
                                ))}
                            </div>
                        </section>

                        {/* Ways in beyond a person: occasions, languages, tools */}
                        {strips.length > 0 ? (
                            <section aria-labelledby="strips-title" className="border-t border-line py-12 sm:py-16">
                                <h2 id="strips-title" className="font-display text-display-m text-ink text-balance">
                                    Looking for something else?
                                </h2>
                                <div className="mt-6 space-y-6">
                                    {strips.map((strip) => (
                                        <div key={strip.id} role="group" aria-labelledby={strip.id}>
                                            <p id={strip.id} className="text-sm font-medium text-muted">{strip.title}</p>
                                            <ul className="mt-3 flex flex-wrap gap-2">
                                                {strip.links.map((link) => (
                                                    <li key={link.key}>
                                                        <Link href={link.href} lang={link.lang} className={CHIP}>{link.label}</Link>
                                                    </li>
                                                ))}
                                                {strip.all ? (
                                                    <li>
                                                        <Link href={strip.all.href} className="inline-flex min-h-[44px] items-center gap-1.5 px-2 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline">
                                                            {strip.all.label}
                                                            <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
                                                        </Link>
                                                    </li>
                                                ) : null}
                                            </ul>
                                        </div>
                                    ))}
                                </div>
                            </section>
                        ) : null}

                        {/* Every collection, grouped */}
                        <section aria-labelledby="collections-title" className={`border-t border-line py-12 sm:py-16 ${LAZY_SECTION}`}>
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                                <h2 id="collections-title" className="font-display text-[clamp(1.75rem,1.25rem+2vw,2.5rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink">
                                    All {TOTAL_COLLECTIONS} collections
                                </h2>
                                <p className="text-[15px] text-muted">Pick who it is for. Every wish copies in one tap.</p>
                            </div>

                            <div className="mt-10 space-y-12">
                                {groups.map((group) => (
                                    <div key={group.id} aria-labelledby={`group-${group.id}`} role="group">
                                        <h3 id={`group-${group.id}`} className="font-display text-xl font-bold tracking-[-0.02em] text-ink">
                                            {group.title}
                                            <span className="ml-2 align-middle text-sm font-medium tracking-normal text-subtle">{group.categories.length}</span>
                                        </h3>
                                        <ul className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                                            {group.categories.map((category, i) => {
                                                const Icon = CATEGORY_ICONS[category.slug] || Sparkles;
                                                return (
                                                    <li key={category.slug} data-reveal="" style={{ '--i': Math.min(i, 5) }} className="min-w-0">
                                                        <Link
                                                            href={`/wishes/${category.slug}`}
                                                            className="hover-lift group/tile flex h-full min-h-[120px] flex-col rounded-2xl border border-line bg-surface p-4 sm:p-5"
                                                        >
                                                            <span className="flex items-start justify-between gap-2">
                                                                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                                                                    <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                                                                </span>
                                                                <ArrowRight
                                                                    size={16}
                                                                    strokeWidth={1.75}
                                                                    aria-hidden="true"
                                                                    className="mt-1 text-subtle transition-transform duration-160 ease-expo fine:group-hover/tile:translate-x-0.5 fine:group-hover/tile:text-brand-700"
                                                                />
                                                            </span>
                                                            <span className="mt-4 text-[15px] font-semibold leading-snug text-ink text-balance">
                                                                {category.navTitle}
                                                            </span>
                                                            <span className="mt-1 hidden text-sm leading-snug text-muted sm:line-clamp-2">
                                                                {category.shortDescription}
                                                            </span>
                                                            <span className="mt-auto pt-2 text-sm tabular-nums text-subtle">
                                                                {category.wishes.length} wishes
                                                            </span>
                                                        </Link>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                        </section>

                        <div className="pb-12 sm:pb-16">
                            <HubCta previewName="Ananya" />
                        </div>

                        {/* Milestone ages */}
                        <section aria-labelledby="ages-title" className="border-t border-line py-12 sm:py-16">
                            <div className="grid gap-8 lg:grid-cols-12">
                                <div className="lg:col-span-4">
                                    <h2 id="ages-title" className="font-display text-display-m text-ink text-balance">
                                        Celebrating a milestone age?
                                    </h2>
                                    <p className="mt-3 text-[15px] text-muted text-pretty">
                                        Wishes written for the exact age, from a first birthday to a hundredth.
                                    </p>
                                    <Link
                                        href="/ages"
                                        className="group/ages mt-4 inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
                                    >
                                        Browse wishes by age
                                        <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/ages:translate-x-0.5" />
                                    </Link>
                                </div>
                                <ul className="grid grid-cols-5 gap-2 sm:gap-3 lg:col-span-8">
                                    {ages.map((a) => (
                                        <li key={a.age}>
                                            <Link
                                                href={`/ages/${a.age}`}
                                                aria-label={`${ordinal(a.age)} birthday wishes`}
                                                className="press flex aspect-square min-h-[56px] flex-col items-center justify-center rounded-2xl border border-line bg-surface text-ink hover:border-brand-200 hover:bg-brand-50"
                                            >
                                                <span className="font-display text-[clamp(1.25rem,0.9rem+1.6vw,2rem)] font-extrabold leading-none tabular-nums tracking-[-0.03em]">
                                                    {a.age}
                                                </span>
                                                <span className="mt-1 text-xs text-subtle">{ordinal(a.age).replace(/^\d+/, '')}</span>
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </section>

                        {/* Writing tips */}
                        <section aria-labelledby="tips-title" className="border-t border-line py-12 sm:py-16">
                            <div className="grid gap-8 lg:grid-cols-12">
                                <h2 id="tips-title" className="font-display text-display-m text-ink text-balance lg:col-span-4">
                                    How to write the most memorable birthday message
                                </h2>
                                <ol className="grid gap-6 sm:grid-cols-3 lg:col-span-8">
                                    {TIPS.map((tip, i) => (
                                        <li key={tip.title} className="border-t-2 border-ink pt-4">
                                            <span className="font-display text-sm font-bold tabular-nums text-brand-600">0{i + 1}</span>
                                            <h3 className="mt-2 font-display text-lg font-bold tracking-[-0.01em] text-ink">{tip.title}</h3>
                                            <p className="mt-2 text-[15px] leading-relaxed text-muted text-pretty">{tip.body}</p>
                                        </li>
                                    ))}
                                </ol>
                            </div>
                        </section>
                    </main>
                </PageTransition>

                <SiteFooter />
            </div>
        </>
    );
}
