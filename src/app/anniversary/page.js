import React from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowRight, ChevronDown, Film, Heart, Mail } from 'lucide-react';
import { getBreadcrumbSchema, getFAQSchema, serializeJsonLd } from '@/lib/seo';
import { priceOf, REFUND_LIVE, REFUND_POLICY } from '@/lib/pricing';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import VelvetHero from '@/components/site/VelvetHero';
import PageTransition from '@/components/ui/PageTransition';
import { Price } from '@/components/ui/Price';
import PlanCard from '@/components/pricing/PlanCard';
import TrustRow from '@/components/pricing/TrustRow';
import TrackedLink from '@/components/site/TrackedLink';
import { CopyTextButton } from '@/app/wishes/[slug]/WishCard';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

// Every price on this page is derived from pricing.js (never typed by hand).
const UNIVERSE_IN = priceOf('universe', 'IN').label;
const UNIVERSE_INTL = priceOf('universe', 'INTL').label;

const LETTER_URL = '/premium?occasion=anniversary&for=partner';
const MAX_MSG = 300;
const letterUrlWith = (text) => `${LETTER_URL}&msg=${encodeURIComponent(String(text || '').slice(0, MAX_MSG))}`;

const TITLE = 'Anniversary Surprise Maker: Free Messages and a Cinematic Love Letter';
const DESCRIPTION = `Free anniversary messages to copy, plus the Love Letter Universe: a cinematic love letter with your photos, reasons and promises. Preview it free, then unlock it for ${UNIVERSE_IN} once.`;

export const metadata = {
    title: TITLE,
    description: DESCRIPTION,
    alternates: {
        canonical: '/anniversary',
    },
    openGraph: {
        title: `${TITLE} | BirthdayGen`,
        description: DESCRIPTION,
        url: `${baseUrl}/anniversary`,
        siteName: 'BirthdayGen',
        type: 'website',
        images: [{ url: '/api/og?name=Our+Anniversary&theme=royal', width: 1200, height: 630, alt: 'Anniversary Surprise Maker' }],
    },
    twitter: {
        card: 'summary_large_image',
        title: `${TITLE} | BirthdayGen`,
        description: DESCRIPTION,
        images: ['/api/og?name=Our+Anniversary&theme=royal'],
    },
};

const ANNIVERSARY_WISHES = [
    {
        year: '1st Anniversary',
        text: "One full year down, and I still look forward to coming home to you every day. Happy first anniversary. Let's keep building this life together.",
        tag: 'Paper Anniversary',
    },
    {
        year: '5th Anniversary',
        text: 'Five years flew by so fast. Thank you for keeping me grounded, laughing with me through the chaos, and being my absolute favorite person. Happy anniversary.',
        tag: 'Wood Anniversary',
    },
    {
        year: '10th Anniversary',
        text: 'Ten years together. We built a home, made a million memories, and got through every hard day together. I would choose you all over again. Happy tenth anniversary.',
        tag: 'Tin Anniversary',
    },
    {
        year: '25th Silver Anniversary',
        text: 'Twenty-five years of showing up for each other every single day. Thank you for being my rock through everything. Happy 25th anniversary.',
        tag: 'Silver Jubilee',
    },
    {
        year: 'For Husband',
        text: 'Happy anniversary to the man who still makes me laugh harder than anyone else. Thank you for your patience, your steady heart, and always being in my corner.',
        tag: 'Husband',
    },
    {
        year: 'For Wife',
        text: 'Happy anniversary to the woman who makes our home feel like home. You do so much for us, and I appreciate you more than you know.',
        tag: 'Wife',
    },
];

// Visible FAQ text and the FAQPage JSON-LD come from this one array.
const FAQS = [
    {
        question: 'How do I create a digital anniversary surprise?',
        answer: 'Add your names, write your letter, and upload photos of your favourite memories together. You get a private link that opens like a sealed envelope, with your letter, reasons, promises, photos and music.',
    },
    {
        question: 'Can I preview the anniversary experience before paying?',
        answer: `Yes. You can write and preview the whole love letter free. When it looks right, unlock the permanent link for ${UNIVERSE_IN} (${UNIVERSE_INTL} outside India). It is a one-time payment, not a subscription.`,
    },
    {
        question: 'Does the recipient need to download an app?',
        answer: 'No app needed. It opens right inside WhatsApp, Safari or Chrome with music and animations ready to play.',
    },
    {
        question: 'Are these anniversary messages free to use?',
        answer: 'Yes. Copy any message for WhatsApp or a card, or put it straight into a love letter with one tap.',
    },
    ...(REFUND_LIVE
        ? [{
            question: 'What if the love letter is not right after I pay?',
            answer: `Message us within ${REFUND_POLICY.days} days of paying and we will refund you in full. The refund policy page has the details.`,
        }]
        : []),
];

const ACTS = [
    {
        icon: Mail,
        label: 'Act 1',
        title: 'A wax-sealed letter',
        body: 'An envelope with their name on it. It breaks open to your letter, as long as you need it to be.',
        span: 'md:col-span-7',
    },
    {
        icon: Heart,
        label: 'Act 2',
        title: 'Reasons and promises',
        body: 'Up to six reasons you love them and three promises you mean, beside photos from your favourite days.',
        span: 'md:col-span-5',
    },
    {
        icon: Film,
        label: 'Act 3',
        title: 'A film and a keepsake',
        body: 'Your photos and words play as a short film with music, and they get a keepsake image to save.',
        span: 'md:col-span-12',
    },
];

const STEPS = [
    'Write your letter and add your photos',
    'Watch the whole thing play, free',
    'Unlock once and send the link',
];

const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'Anniversary Surprise', url: '/anniversary' },
];

/** The hero illustration: a sealed letter on an envelope, lit by one candle. Decorative. */
function LoveLetterArt() {
    return (
        <div aria-hidden="true" className="relative mx-auto h-[270px] w-full max-w-[380px] select-none sm:h-[340px]">
            <span
                className="pointer-events-none absolute inset-[-10%]"
                style={{ background: 'radial-gradient(closest-side, rgba(244,114,133,0.22), rgba(255,178,62,0.06) 55%, transparent 75%)' }}
            />
            {/* Envelope */}
            <div className="absolute left-[8%] top-[30%] h-[60%] w-[84%] rotate-[8deg] overflow-hidden rounded-[18px] bg-[#EADBD0] shadow-lift">
                <span className="absolute inset-x-0 top-0 h-[62%] bg-[#E2CDBF]" style={{ clipPath: 'polygon(0 0, 100% 0, 50% 100%)' }} />
            </div>
            {/* Letter */}
            <div className="absolute left-[14%] top-[4%] w-[72%] -rotate-[4deg] rounded-[14px] bg-[#FFFCF7] px-5 pb-6 pt-5 text-ink shadow-lift sm:px-6">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">Our 5th anniversary</p>
                <p className="mt-3 font-display text-lg font-bold leading-tight sm:text-xl">To my favourite person,</p>
                <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-muted sm:line-clamp-4">
                    Five years flew by so fast. Thank you for keeping me grounded, laughing with me through the chaos, and being my absolute favorite person.
                </p>
                <span className="mt-3 block h-px w-full bg-line-strong" />
                <span className="mt-3 block h-px w-4/5 bg-line-strong" />
                <p className="mt-3 text-right font-display text-sm font-semibold">Always yours</p>
            </div>
            {/* Wax seal */}
            <span className="absolute bottom-[13%] left-[12%] grid h-14 w-14 place-items-center rounded-full bg-brand-800 shadow-[inset_0_-3px_0_rgba(0,0,0,0.25),0_6px_14px_-6px_rgba(0,0,0,0.6)] ring-4 ring-brand-800/40">
                <Heart size={22} strokeWidth={1.75} className="fill-velvet-ink/90 text-velvet-ink/90" />
            </span>
            {/* One candle (the only loop on this page; static under reduced motion) */}
            <span className="absolute bottom-[4%] right-[6%] flex flex-col items-center">
                <span className="absolute -top-6 h-14 w-14 rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(255,178,62,0.45), transparent)' }} />
                <span className="animate-flame relative h-5 w-3 origin-bottom rounded-[50%_50%_50%_50%/60%_60%_40%_40%] bg-flame" />
                <span className="mt-0.5 h-12 w-4 rounded-t-[3px] bg-[#F6EFE6]" />
            </span>
        </div>
    );
}

const LAZY = '[content-visibility:auto] [contain-intrinsic-size:auto_800px]';

export default function AnniversaryPage() {
    const breadcrumbs = getBreadcrumbSchema(baseUrl, CRUMBS);
    const faqSchema = getFAQSchema(FAQS);

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqSchema) }} />

            <div className="min-h-screen text-ink">
                <SiteNav current="anniversary" />

                <PageTransition>
                    <main id="main">
                        <VelvetHero
                            headingId="anniversary-title"
                            glow="rose"
                            breadcrumbs={<Breadcrumbs items={CRUMBS} tone="velvet" />}
                            eyebrow="Love Letter Universe"
                            title="An Anniversary Surprise They Will Actually Keep"
                            lede="A text gets lost in the chat. Send a letter they open, read and keep: your words, your photos and real promises."
                            actions={
                                <>
                                    <TrackedLink
                                        href={LETTER_URL}
                                        event="cta_click"
                                        eventData={{ label: 'anniv_letter_hero' }}
                                        prefetch={false}
                                        className="press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-gold-400 px-7 text-base font-semibold text-ink hover:bg-gold-300"
                                    >
                                        Make a love letter for them
                                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </TrackedLink>
                                    <a
                                        href="#messages"
                                        className="press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full border border-velvet-ink/40 px-7 text-base font-semibold text-velvet-ink hover:bg-velvet-ink/10"
                                    >
                                        Free messages to copy
                                        <ArrowDown size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </a>
                                </>
                            }
                            footnote={
                                <p>
                                    Write and preview free. <Price tier="universe" className="font-semibold text-velvet-ink" /> once to keep the link. No subscription.
                                </p>
                            }
                            aside={<LoveLetterArt />}
                        />

                        <div className="mx-auto max-w-6xl px-4 sm:px-6">
                            {/* What they open */}
                            <section aria-labelledby="acts-title" className="py-12 sm:py-20">
                                <div className="max-w-2xl">
                                    <h2 id="acts-title" className="font-display text-[clamp(1.75rem,1.25rem+2vw,2.5rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink text-balance">
                                        What they open
                                    </h2>
                                    <p className="mt-3 text-body-l text-muted text-pretty">
                                        Three short acts at their own private link. It plays on any phone, no app.
                                    </p>
                                </div>
                                <ol className="mt-8 grid gap-4 sm:gap-5 md:grid-cols-12">
                                    {ACTS.map((act, i) => {
                                        const Icon = act.icon;
                                        return (
                                            <li key={act.title} data-reveal="" style={{ '--i': i }} className={act.span}>
                                                <div className="flex h-full flex-col gap-4 rounded-card border border-line bg-surface p-6 shadow-soft sm:flex-row sm:items-start sm:p-7">
                                                    <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                                                        <Icon size={22} strokeWidth={1.75} aria-hidden="true" />
                                                    </span>
                                                    <div>
                                                        <p className="text-sm font-semibold text-subtle">{act.label}</p>
                                                        <h3 className="mt-1 font-display text-display-m text-ink">{act.title}</h3>
                                                        <p className="mt-2 max-w-prose text-[15px] leading-relaxed text-muted text-pretty">{act.body}</p>
                                                    </div>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ol>
                            </section>

                            {/* Messages */}
                            <section id="messages" aria-labelledby="messages-title" className="scroll-mt-24 border-t border-line py-12 sm:py-16">
                                <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
                                    <div className="max-w-2xl">
                                        <h2 id="messages-title" className="font-display text-display-m text-ink text-balance">
                                            Real Anniversary Messages
                                        </h2>
                                        <p className="mt-2 text-[15px] text-muted text-pretty">
                                            Copy one for WhatsApp, or put it in a love letter they can keep.
                                        </p>
                                    </div>
                                </div>
                                <div className="mt-8 md:columns-2 md:gap-5">
                                    {ANNIVERSARY_WISHES.map((w, i) => {
                                        const href = letterUrlWith(w.text);
                                        return (
                                            <div
                                                key={w.year}
                                                data-reveal=""
                                                style={{ '--i': i < 3 ? 0 : 1 }}
                                                className="hover-lift mb-4 break-inside-avoid rounded-card sm:mb-5"
                                            >
                                                <article className="flex flex-col rounded-card border border-line bg-surface px-5 pb-4 pt-5 shadow-soft transition-[scale] duration-90 ease-expo active:[scale:0.99] motion-reduce:active:[scale:1] sm:px-6 sm:pt-6">
                                                    <div className="flex items-center justify-between gap-3">
                                                        <h3 className="font-display text-lg font-bold tracking-[-0.01em] text-ink">{w.year}</h3>
                                                        <span className="rounded-full bg-paper-2 px-2.5 py-1 text-xs font-medium leading-none text-muted">{w.tag}</span>
                                                    </div>
                                                    <blockquote className="mt-3 text-[1.0625rem] leading-[1.6] text-ink text-pretty">
                                                        {w.text}
                                                    </blockquote>
                                                    <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
                                                        <CopyTextButton
                                                            text={w.text}
                                                            ariaLabel={`Copy the ${w.year.toLowerCase()} message`}
                                                            action={{ label: 'Put it in a love letter', href }}
                                                        />
                                                        <TrackedLink
                                                            href={href}
                                                            event="cta_click"
                                                            eventData={{ label: 'anniv_use_message' }}
                                                            prefetch={false}
                                                            className="press group/use inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-brand-50 px-4 text-sm font-semibold text-brand-700 hover:bg-brand-100"
                                                        >
                                                            Use in a love letter
                                                            <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/use:translate-x-0.5" />
                                                        </TrackedLink>
                                                    </div>
                                                </article>
                                            </div>
                                        );
                                    })}
                                </div>
                            </section>

                            {/* Pricing strip (derived from pricing.js) */}
                            <section aria-labelledby="price-title" className="border-t border-line py-12 sm:py-16">
                                <div className="grid items-start gap-10 lg:grid-cols-12">
                                    <div className="lg:col-span-7">
                                        <h2 id="price-title" className="font-display text-[clamp(1.75rem,1.25rem+2vw,2.5rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink text-balance">
                                            Write it free. Keep it for <Price tier="universe" />.
                                        </h2>
                                        <p className="mt-4 max-w-xl text-body-l text-muted text-pretty">
                                            Watch the whole letter play before you pay anything. Unlock it once when it feels right. No subscription, no account.
                                        </p>
                                        <ol className="mt-8 space-y-4">
                                            {STEPS.map((step, i) => (
                                                <li key={step} className="flex items-center gap-4">
                                                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface font-display text-base font-bold tabular-nums text-ink">
                                                        {i + 1}
                                                    </span>
                                                    <span className="text-[17px] font-medium text-ink">{step}</span>
                                                </li>
                                            ))}
                                        </ol>
                                        <p className="mt-8 text-[15px] text-muted">
                                            A birthday, not an anniversary?{' '}
                                            <TrackedLink event="cta_click" eventData={{ label: 'anniv_birthday_card' }} href="/#create" className="inline-flex min-h-[44px] items-center font-semibold text-brand-700 underline underline-offset-4">
                                                Make a free birthday card
                                            </TrackedLink>
                                        </p>
                                    </div>
                                    <div className="lg:col-span-5">
                                        <PlanCard
                                            plan="universe"
                                            tone="paper"
                                            headingLevel={3}
                                            priceSlot={<Price tier="universe" />}
                                            cta={
                                                <TrackedLink
                                                    href={LETTER_URL}
                                                    event="cta_click"
                                                    eventData={{ label: 'anniv_preview' }}
                                                    prefetch={false}
                                                    className="press inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-base font-semibold text-white hover:bg-brand-700 fine:hover:shadow-glow-flame"
                                                >
                                                    Start your free preview
                                                    <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                                                </TrackedLink>
                                            }
                                        />
                                        <TrustRow tone="paper" className="mt-5" />
                                    </div>
                                </div>
                            </section>

                            {/* FAQ (visible text === FAQPage JSON-LD text) */}
                            <section aria-labelledby="faq-title" className={`border-t border-line py-12 sm:py-16 ${LAZY}`}>
                                <div className="grid gap-8 lg:grid-cols-12">
                                    <h2 id="faq-title" className="font-display text-display-m text-ink lg:col-span-4">
                                        Frequently Asked Questions
                                    </h2>
                                    <div className="divide-y divide-line rounded-card border border-line bg-surface lg:col-span-8">
                                        {FAQS.map((faq, idx) => (
                                            <details key={faq.question} open={idx === 0} className="group/faq [&_summary::-webkit-details-marker]:hidden">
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
                        </div>
                    </main>
                </PageTransition>

                <SiteFooter />
            </div>
        </>
    );
}
