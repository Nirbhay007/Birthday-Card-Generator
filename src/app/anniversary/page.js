import React from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowRight, Film, Heart, Mail } from 'lucide-react';
import { getOccasionEntry } from '@/content/occasions/index';
import { fillEntry } from '@/content/schema';
import { hubCrumbs, hubMetadata, hubSchemas } from '@/lib/hubMeta';
import { getFAQSchema } from '@/lib/seo';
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
import HubFaq from '@/components/hubs/HubFaq';
import HubSections from '@/components/hubs/HubSections';
import HubTips from '@/components/hubs/HubTips';
import JsonLd from '@/components/hubs/JsonLd';
import LangSwitcher from '@/components/hubs/LangSwitcher';
import RelatedLinks from '@/components/hubs/RelatedLinks';

export const revalidate = 86400;

// The anniversary hub is a registry entry like every other occasion (its words,
// tips, FAQs and related links live in src/content/occasions/en/anniversary.js);
// this page keeps its own hero and the Love Letter Universe section.
const PATH = '/anniversary';
const entry = getOccasionEntry('en', 'anniversary');

// Every price on this page is derived from pricing.js (never typed by hand).
const UNIVERSE_IN = priceOf('universe', 'IN').label;
const UNIVERSE_INTL = priceOf('universe', 'INTL').label;

const LETTER_URL = '/premium?occasion=anniversary&for=partner';
const MAX_MSG = 300;
const letterUrlWith = (text) => `${LETTER_URL}&msg=${encodeURIComponent(String(text || '').slice(0, MAX_MSG))}`;

export function generateMetadata() {
    return hubMetadata({ type: 'occasions', lang: 'en', entry, path: PATH });
}

// Questions that name the price: kept on this page (derived from pricing.js),
// never in the content file (the content validator forbids prices there).
const PRICE_FAQS = [
    {
        q: 'Can I preview the anniversary experience before paying?',
        a: `Yes. You can write and preview the whole love letter free. When it looks right, unlock the permanent link for ${UNIVERSE_IN} (${UNIVERSE_INTL} outside India). It is a one-time payment, not a subscription.`,
    },
    ...(REFUND_LIVE
        ? [{
            q: 'What if the love letter is not right after I pay?',
            a: `Message us within ${REFUND_POLICY.days} days of paying and we will refund you in full. The refund policy page has the details.`,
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
    const e = fillEntry(entry);
    const faqs = [...e.faqs, ...PRICE_FAQS];
    const crumbs = hubCrumbs({ type: 'occasions', lang: 'en', entry: e });
    // hubSchemas builds the FAQPage from the entry alone; this page shows more
    // questions than the entry holds, so its FAQPage is built from the shown list.
    const schemas = [...hubSchemas({ type: 'occasions', lang: 'en', entry: { ...entry, faqs: [] }, path: PATH }), getFAQSchema(faqs)];

    return (
        <>
            <JsonLd schemas={schemas} />

            <div className="min-h-screen text-ink">
                <SiteNav current="anniversary" />

                <PageTransition>
                    <main id="main">
                        <VelvetHero
                            headingId="anniversary-title"
                            glow="rose"
                            breadcrumbs={<Breadcrumbs items={crumbs} tone="velvet" />}
                            eyebrow="Love Letter Universe"
                            title={e.h1}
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

                            {/* Messages (the registry entry's wishes, sent into a love letter) */}
                            <section id="messages" aria-labelledby="messages-title" className="scroll-mt-24 border-t border-line pt-12 sm:pt-16">
                                <div className="max-w-2xl">
                                    <h2 id="messages-title" className="font-display text-display-m text-ink text-balance">
                                        Real Anniversary Messages
                                    </h2>
                                    <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-muted text-pretty">
                                        {e.intro.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}
                                    </div>
                                </div>
                                <LangSwitcher lang="en" path={PATH} className="mt-5" />
                            </section>
                            <HubSections
                                lang="en"
                                sections={e.sections}
                                source="occasions/anniversary"
                                hrefFor={(wish) => letterUrlWith(wish.text)}
                                trackEvent="cta_click"
                                trackLabel="anniv_use_message"
                                labelOverrides={{ use: 'Use in a love letter', turnIntoCard: 'Put it in a love letter' }}
                                help="Copy one for WhatsApp, or put it in a love letter they can keep."
                                className="scroll-mt-24 pb-4"
                            />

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

                            <HubTips lang="en" tips={e.tips} />

                            {/* FAQ (visible text === FAQPage JSON-LD text) */}
                            <HubFaq lang="en" faqs={faqs} />

                            <RelatedLinks lang="en" related={e.related} />
                        </div>
                    </main>
                </PageTransition>

                <SiteFooter />
            </div>
        </>
    );
}
