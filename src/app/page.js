/* eslint-disable @next/next/no-img-element -- small decorative demo images in the bento */
import Link from 'next/link';
import {
    ArrowRight, Check, ChevronDown, Crown, EyeOff, HardDrive, Lock, Mic, ShieldCheck, Sparkles, Trash2, Zap,
} from 'lucide-react';
import MonetizationSlot from '@/components/MonetizationSlot';
import CinemaShowcase from '@/components/premium/CinemaShowcase';
import PageTransition from '@/components/ui/PageTransition';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import HeroNameForm from '@/components/site/HeroNameForm';
import HeroStage from '@/components/site/HeroStage';
import ProofStrip from '@/components/site/ProofStrip';
import CreateIsland from '@/components/site/CreateIsland';
import GeneratorSkeleton from '@/components/site/GeneratorSkeleton';
import ThemesRail from '@/components/site/ThemesRail';
import JourneyPin from '@/components/site/JourneyPin';
import PricingLadder from '@/components/site/PricingLadder';
import WishLibrary from '@/components/site/WishLibrary';
import ComparisonTable from '@/components/site/ComparisonTable';
import FinalCta from '@/components/site/FinalCta';
import StickyCreateBar from '@/components/site/StickyCreateBar';
import InViewMark from '@/components/site/InViewMark';
import OccasionSwitcher from '@/components/site/OccasionSwitcher';
import { cn } from '@/lib/utils';
import { getSiteSchemas, getSoftwareApplicationSchema, getFAQSchema, serializeJsonLd } from '@/lib/seo';
import { COUNTS, PLANS, PREMIERE_ENABLED, REFUND_LIVE, REFUND_POLICY, priceOf } from '@/lib/pricing';
import { OCCASION_CARDS_ENABLED } from '@/lib/features';
import { SITE_URL } from '@/lib/site';
import { WISH_CATEGORIES } from '@/lib/wishesData';
import styles from './page.module.css';

export const revalidate = 86400;

// The homepage's own canonical and hreflang (deliberately not in the root
// layout, which every route inherits).
export const metadata = {
    alternates: {
        canonical: '/',
        languages: {
            'en-IN': '/',
            en: '/',
            'x-default': '/',
        },
    },
};

const baseUrl = SITE_URL;

// Every price below comes from pricing.js (server HTML is INR-first).
const P = {
    vip: priceOf('card_vip', 'IN').label,
    premiere: priceOf('card_premiere', 'IN').label,
    group: priceOf('group_card', 'IN').label,
};

const PAID_LADDER = PREMIERE_ENABLED
    ? `VIP (${P.vip}), Premiere (${P.premiere}) and the Group card (${P.group})`
    : `VIP (${P.vip}) and the Group card (${P.group})`;

/*
 * FAQs: the visible answers and the FAQPage JSON-LD are built from this ONE
 * array, so they are always identical. `link` turns an exact substring of
 * the answer into a link without changing the text.
 */
const FAQS = [
    {
        question: 'What is BirthdayGen?',
        answer: 'BirthdayGen is a free birthday website maker. It turns their name, your message, photos and music into an interactive birthday page with a gift reveal and candles they blow out with the microphone. Share it on WhatsApp in one tap, with no signup.',
    },
    {
        question: 'How does the virtual candle blowing work?',
        answer: 'With their permission, the page listens to the microphone and detects the sound of a breath, so they can blow out the candles on their screen. If the mic is off or unavailable, a tap blows them out instead.',
    },
    {
        question: 'Is BirthdayGen free to use?',
        answer: `Yes. Making, previewing and sharing a birthday website is free, with no signup and nothing to download. Optional one-time upgrades are ${PAID_LADDER}, shown in US dollars outside India. There is no subscription.`,
    },
    {
        question: PREMIERE_ENABLED ? 'What do VIP and Premiere add?' : 'What does VIP add?',
        answer: [
            `VIP (${P.vip}) makes the card gorgeous: all ${COUNTS.looks} looks, ${COUNTS.songs} background songs, all ${COUNTS.maxPhotos} photos kept forever, a keepsake image and no BirthdayGen promos on their card.`,
            PREMIERE_ENABLED
                ? `Premiere (${P.premiere}) is the midnight surprise: everything in VIP, plus it opens at 12:00 AM on their birthday (in your time zone), plays your voice note, ends with a birthday film and hides a secret gift they scratch to reveal.`
                : null,
            `The Group card (${P.group}) adds one link the whole gang can sign, with their wishes on a wall inside the card.`,
        ].filter(Boolean).join(' '),
    },
    {
        question: 'Can I upgrade after I’ve sent the link?',
        answer: 'Yes. Upgrades apply to the same link instantly, and you only pay the difference.',
    },
    {
        question: 'Can I customize the design themes and add photos?',
        answer: `Yes. A free card includes ${COUNTS.freeLooks} looks (Fun & Colorful and Classic Ivory), the classic background song and ${COUNTS.freePhotos} photos. VIP adds ${COUNTS.vipLooks} more looks, ${COUNTS.extraSongs} more background songs and up to ${COUNTS.maxPhotos} photos. You can preview every look before you pay.`,
    },
    {
        question: 'Can I make a birthday website for free?',
        answer: `Yes. Pick a free look, add their name, your message and up to ${COUNTS.freePhotos} photos, choose the classic background song or none, and share the link. You only pay if you want more, from ${P.vip}.`,
    },
    {
        question: 'How long does a created birthday page stay active?',
        answer: 'Your link keeps working. On a free card, photos are removed 7 days after the birthday unless you turn on the yearly reminder. VIP, Premiere and Group cards keep every photo.',
    },
    {
        question: 'Does BirthdayGen remind me before the next birthday?',
        answer: 'Yes, if you want it. After you create a card, you can turn on a yearly reminder with your email. We send one email in the week before their birthday, every year, with no account and no subscription, and you can unsubscribe with one click.',
    },
    {
        question: 'Birthday website or birthday card: which is better?',
        answer: 'A card is read once; a birthday website is an experience. Your link opens a gift reveal, candles they blow out, a photo gallery and your message, and they can replay it for years. If you only need words, start from our free birthday wishes collection.',
        link: { text: 'free birthday wishes collection', href: '/wishes' },
    },
    {
        question: 'Are user photos and data private?',
        answer: 'Yes. Your card lives at a private link that is kept out of search engines. Photos are stored in Cloudflare R2, and on free cards they are removed 7 days after the birthday unless the yearly reminder is on. We never sell your data, and payments run through Razorpay.',
    },
    ...(REFUND_LIVE
        ? [{
            question: 'What’s your refund policy?',
            answer: `${REFUND_POLICY.line} Read the full refund policy.`,
            link: { text: 'Read the full refund policy', href: '/refund-policy' },
        }]
        : []),
];

function FaqAnswer({ faq }) {
    const { answer, link } = faq;
    if (!link || !answer.includes(link.text)) return answer;
    const [before, after] = answer.split(link.text);
    return (
        <>
            {before}
            <Link href={link.href} className="font-medium text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink">
                {link.text}
            </Link>
            {after}
        </>
    );
}

const PRIVACY_FACTS = [
    { icon: EyeOff, text: 'Your card lives at a private link, kept out of search engines.' },
    { icon: HardDrive, text: 'Photos are stored in Cloudflare R2.' },
    { icon: Trash2, text: 'On free cards, photos are removed 7 days after the birthday, unless the yearly reminder is on.' },
    { icon: ShieldCheck, text: 'We never sell your data. Payments run through Razorpay, and our analytics never include names.' },
];

const BARS = [0.35, 0.6, 0.9, 0.5, 0.75, 1, 0.55, 0.8, 0.4, 0.95, 0.65, 0.3, 0.7, 0.9, 0.45, 0.85, 0.55, 0.35, 0.75, 0.5, 0.95, 0.6, 0.4, 0.7];

function Tag({ tone = 'paper', children }) {
    return (
        <span
            className={cn(
                'inline-flex h-6 items-center gap-1 rounded-full px-2 text-xs font-semibold',
                tone === 'velvet' && 'border border-gold-400/50 bg-gold-400/10 text-gold-300',
                tone === 'gold' && 'border border-gold-600/40 bg-surface/70 text-gold-800',
                tone === 'paper' && 'bg-brand-50 text-brand-700',
            )}
        >
            {children}
        </span>
    );
}

export default function Home() {
    const siteSchemas = getSiteSchemas(baseUrl);
    const softwareSchema = getSoftwareApplicationSchema(baseUrl);
    const faqSchema = getFAQSchema(FAQS);
    const wishCount = WISH_CATEGORIES.reduce((n, c) => n + c.wishes.length, 0);

    return (
        <>
            {/* WebSite, Organization and WebApplication live here only, not on every route. */}
            {siteSchemas.map((schema) => (
                <script key={schema['@type']} type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />
            ))}
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(softwareSchema) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqSchema) }} />

            <SiteNav current="home" />

            <PageTransition>
                <main className="bg-paper text-ink">
                    {/* ── 1. Hero ─────────────────────────────────────────── */}
                    <section aria-labelledby="hero-title" className="relative">
                        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-8 px-4 pb-1 pt-4 sm:px-6 sm:pb-10 sm:pt-10 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)] lg:gap-12 lg:pb-16 lg:pt-12">
                            <div>
                                <p className="inline-flex h-8 items-center gap-2 rounded-full border border-line bg-surface px-3.5 text-[13px] font-medium text-muted shadow-soft">
                                    <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" className="text-brand-600" />
                                    Free · No signup · Ready in 30 seconds
                                </p>
                                <h1 id="hero-title" className="mt-4 font-display sm:mt-5 text-display-xl text-balance text-ink">
                                    A free birthday website they’ll open like a <span className={styles.ribbonWord}>gift</span>
                                </h1>
                                <p className="mt-4 max-w-lg text-[17px] leading-relaxed text-muted text-pretty sm:mt-5 sm:text-body-l">
                                    Their name, your words, photos, music and candles they actually blow out. Share it on WhatsApp in seconds.
                                </p>
                                <div className="mt-6 sm:mt-7">
                                    <HeroNameForm />
                                </div>
                                <div className="mt-3 flex flex-col sm:mt-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
                                    <Link
                                        href="/wishes"
                                        className="inline-flex min-h-[44px] w-fit items-center gap-1.5 text-[15px] font-semibold text-ink underline decoration-ink/25 decoration-1 underline-offset-4 transition-colors hover:decoration-ink"
                                    >
                                        Browse {wishCount} birthday wishes
                                        <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
                                    </Link>
                                    <ul className="flex flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-muted sm:gap-x-4 sm:text-sm">
                                        {['Works on any phone', 'Private link', 'Pay only if you upgrade'].map((t) => (
                                            <li key={t} className="inline-flex items-center gap-1.5">
                                                <Check size={14} strokeWidth={2} aria-hidden="true" className="text-brand-600" />
                                                {t}
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                                {OCCASION_CARDS_ENABLED ? <OccasionSwitcher /> : null}
                            </div>
                            <HeroStage />
                        </div>
                        <div id="hero-end" aria-hidden="true" className="h-px" />
                    </section>

                    {/* ── 2. Proof strip ──────────────────────────────────── */}
                    <ProofStrip />

                    {/* ── 3. The generator ────────────────────────────────── */}
                    <section id="create" aria-labelledby="create-title" className="scroll-mt-20 max-md:scroll-mt-0 py-12 lg:py-20">
                        <div className="mx-auto max-w-6xl px-4 sm:px-6">
                            <div className="mb-8 max-w-2xl lg:mb-10">
                                <h2 id="create-title" className="font-display text-display-l text-balance text-ink">Make their surprise</h2>
                                <p className="mt-3 text-body-l text-muted text-pretty">Three short steps. Free to make and share, nothing to install.</p>
                            </div>
                            <CreateIsland>
                                <GeneratorSkeleton />
                            </CreateIsland>
                        </div>
                    </section>

                    {/* ── 4. Looks ────────────────────────────────────────── */}
                    <ThemesRail />

                    {/* ── 5. What they'll experience ──────────────────────── */}
                    <JourneyPin />

                    {/* ── 6. Velvet band: Premiere showcase + pricing room ── */}
                    <div data-sticky-zone="velvet" className={cn('room-velvet text-velvet-ink', styles.velvetBand)}>
                        {PREMIERE_ENABLED ? <CinemaShowcase /> : null}
                        <PricingLadder />
                    </div>

                    {/* ── 7. Features bento ───────────────────────────────── */}
                    <section id="features" aria-labelledby="features-title" className="scroll-mt-20 max-md:scroll-mt-0 py-16 lg:py-24">
                        <div className="mx-auto max-w-6xl px-4 sm:px-6">
                            <h2 id="features-title" className="max-w-2xl font-display text-display-l text-balance text-ink">
                                More than a card. A whole birthday world.
                            </h2>

                            <div className="mt-10 grid grid-cols-1 gap-4 md:grid-cols-6 lg:grid-cols-12">
                                {/* Mic candles */}
                                <InViewMark as="article" className="flex flex-col justify-between gap-8 rounded-card border border-line bg-surface p-6 md:col-span-6 lg:col-span-7 lg:p-8">
                                    <div className="flex h-24 min-w-0 items-end justify-center gap-[5px] overflow-hidden rounded-2xl bg-paper-2 px-5 pb-5 pt-4 sm:gap-1.5" aria-hidden="true">
                                        {BARS.map((h, i) => (
                                            <span key={i} className={styles.bar} style={{ height: '100%', '--h': h, '--i': i }} />
                                        ))}
                                    </div>
                                    <div>
                                        <p className="flex items-center gap-2 text-sm font-semibold text-brand-700">
                                            <Mic size={16} strokeWidth={1.75} aria-hidden="true" /> On every card
                                        </p>
                                        <h3 className="mt-2 font-display text-display-m text-ink">Candles they actually blow out</h3>
                                        <p className="mt-2 max-w-md text-[15px] leading-relaxed text-muted">
                                            They blow into the phone and the flames go out, confetti and all. No mic? A tap works too.
                                        </p>
                                    </div>
                                </InViewMark>

                                {/* Photos */}
                                <InViewMark as="article" className="flex flex-col justify-between gap-6 rounded-card border border-line bg-surface p-6 md:col-span-3 lg:col-span-5 lg:p-8">
                                    <div className={styles.fan} aria-hidden="true">
                                        {[{ fan: '-11deg', fx: '-58px' }, { fan: '11deg', fx: '58px' }, { fan: '0deg', fx: '0px' }].map((f, i) => (
                                            <span key={i} className={styles.fanCard} style={{ '--fan': f.fan, '--fx': f.fx, '--i': i }}>
                                                <img
                                                    src="/sample-memory-240.webp"
                                                    alt=""
                                                    width={84}
                                                    height={84}
                                                    loading="lazy"
                                                    decoding="async"
                                                    style={{ objectPosition: ['20% 50%', '80% 50%', '50% 50%'][i] }}
                                                />
                                            </span>
                                        ))}
                                    </div>
                                    <div>
                                        <h3 className="font-display text-display-m text-ink">Photos that fan out like polaroids</h3>
                                        <p className="mt-2 text-[15px] leading-relaxed text-muted">
                                            {COUNTS.freePhotos} photos on a free card. All {COUNTS.maxPhotos} with VIP, kept forever.
                                        </p>
                                    </div>
                                </InViewMark>

                                {/* WhatsApp */}
                                <InViewMark as="article" className="flex flex-col justify-between gap-6 rounded-card border border-line bg-surface p-6 md:col-span-3 lg:col-span-4 lg:p-8">
                                    <div className="relative h-[148px] rounded-2xl bg-paper-2" aria-hidden="true">
                                        <span className={cn(styles.bubble, styles.typing, 'absolute bottom-3 left-3')}>
                                            <span /><span /><span />
                                        </span>
                                        <span className={cn(styles.bubble, styles.linkCard, 'absolute bottom-3 left-3 w-[78%]')}>
                                            <span className="flex h-14 items-center justify-center bg-[#fff0f5] font-display text-[15px] font-bold text-[#ff69b4]">
                                                Happy Birthday, Ananya
                                            </span>
                                            <span className="block px-3 py-2">
                                                <span className="block truncate text-xs font-semibold text-ink">A birthday surprise for Ananya</span>
                                                <span className="block truncate text-xs text-subtle">Tap to open your gift</span>
                                            </span>
                                        </span>
                                    </div>
                                    <div>
                                        <h3 className="font-display text-display-m text-ink">Made for WhatsApp</h3>
                                        <p className="mt-2 text-[15px] leading-relaxed text-muted">
                                            One link with their name in the preview. No app and no signup; it opens on any phone.
                                        </p>
                                    </div>
                                </InViewMark>

                                {/* Midnight (Premiere) */}
                                {PREMIERE_ENABLED ? (
                                    <InViewMark as="article" className="room-velvet flex flex-col justify-between gap-6 overflow-hidden rounded-card border border-velvet-line p-6 text-velvet-ink md:col-span-3 lg:col-span-5 lg:p-8">
                                        {/* The chip never wraps inside its pill; on narrow phones it drops below the clock instead. */}
                                        <div className="flex flex-wrap items-center gap-x-5 gap-y-3" aria-hidden="true">
                                            <span className={styles.clock}>
                                                {[0, 90, 180, 270].map((deg) => (
                                                    <span key={deg} className={styles.tick} style={{ transform: `rotate(${deg}deg)`, transformOrigin: '50% 40px' }} />
                                                ))}
                                                <span className={cn(styles.hand, styles.handHour)} />
                                                <span className={cn(styles.hand, styles.handMin)} />
                                            </span>
                                            <span className={cn(styles.delivered, 'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-gold-400 px-3 text-sm font-semibold text-ink')}>
                                                <Check size={14} strokeWidth={2} /> Delivered at 12:00 AM
                                            </span>
                                        </div>
                                        <div>
                                            <Tag tone="velvet"><Lock size={11} strokeWidth={2} aria-hidden="true" /> {PLANS.premiere.name}</Tag>
                                            <h3 className="mt-3 font-display text-display-m">Lands at midnight</h3>
                                            <p className="mt-2 text-[15px] leading-relaxed text-velvet-muted">
                                                It opens at 12:00 AM on their birthday, in your time zone, with a live countdown until then.
                                            </p>
                                        </div>
                                    </InViewMark>
                                ) : null}

                                {/* Keepsake (VIP) */}
                                <InViewMark
                                    as="article"
                                    className={cn(
                                        'flex flex-col justify-between gap-6 rounded-card border border-gold-600/30 bg-gold-soft p-6 md:col-span-3 lg:p-8',
                                        PREMIERE_ENABLED ? 'lg:col-span-3' : 'lg:col-span-8',
                                    )}
                                >
                                    <div className={cn(styles.keepsake, 'mx-auto w-[124px] rounded-md border-2 border-gold-600 bg-surface p-2 shadow-soft')} aria-hidden="true">
                                        <img src="/sample-memory-240.webp" alt="" width={104} height={78} loading="lazy" decoding="async" className="block aspect-[4/3] w-full rounded-sm object-cover" />
                                        <span className="mt-1.5 block text-center font-display text-xs font-bold text-gold-800">Happy Birthday, Ananya</span>
                                    </div>
                                    <div>
                                        <Tag tone="gold"><Crown size={11} strokeWidth={2} aria-hidden="true" /> {PLANS.vip.name}</Tag>
                                        <h3 className="mt-3 font-display text-xl font-bold leading-tight text-ink">A keepsake to save</h3>
                                        <p className="mt-2 text-[15px] leading-relaxed text-gold-800">A print-ready image of their card, theirs to keep.</p>
                                    </div>
                                </InViewMark>
                            </div>
                        </div>
                    </section>

                    {/* ── 8. Wish library ─────────────────────────────────── */}
                    <WishLibrary />

                    {/* ── 9. Comparison ───────────────────────────────────── */}
                    <ComparisonTable />

                    {/* ── 10. GEO summary + trust ─────────────────────────── */}
                    <section aria-label="About BirthdayGen" className="pb-16 lg:pb-24">
                        <div className="mx-auto grid max-w-6xl gap-4 px-4 sm:px-6 lg:grid-cols-12">
                            <div className="rounded-card border border-line bg-surface p-6 sm:p-8 lg:col-span-7">
                                <h2 className="flex items-center gap-2 font-display text-xl font-bold tracking-[-0.01em] text-ink">
                                    <Zap size={20} strokeWidth={1.75} aria-hidden="true" className="text-brand-600" />
                                    What is BirthdayGen? (Quick Summary)
                                </h2>
                                <p className="mt-4 text-[15px] leading-relaxed text-muted">
                                    <strong className="font-semibold text-ink">BirthdayGen</strong> is a free, web-based birthday website generator that turns
                                    standard greetings into interactive celebrations. Unlike traditional static e-cards, BirthdayGen websites
                                    offer <strong className="font-semibold text-ink">real-time microphone virtual candle blowing</strong>, custom memory photo
                                    carousels, responsive theme switching, and background birthday music playback, accessible instantly on
                                    mobile and desktop without app downloads. The core website is free to make and share; optional one-time
                                    upgrades are {PAID_LADDER}.
                                </p>
                            </div>
                            <div className="rounded-card border border-line bg-paper-2 p-6 sm:p-8 lg:col-span-5">
                                <h2 className="flex items-center gap-2 font-display text-xl font-bold tracking-[-0.01em] text-ink">
                                    <ShieldCheck size={20} strokeWidth={1.75} aria-hidden="true" className="text-brand-600" />
                                    Private by design
                                </h2>
                                <ul className="mt-4 flex flex-col gap-3">
                                    {PRIVACY_FACTS.map(({ icon: Icon, text }) => (
                                        <li key={text} className="flex items-start gap-3 text-[15px] leading-snug text-muted">
                                            <Icon size={18} strokeWidth={1.75} aria-hidden="true" className="mt-px shrink-0 text-ink" />
                                            <span className="text-pretty">{text}</span>
                                        </li>
                                    ))}
                                </ul>
                                <Link href="/privacy" className="mt-5 inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-ink underline decoration-ink/25 underline-offset-4 hover:decoration-ink">
                                    Read the privacy policy <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
                                </Link>
                            </div>
                        </div>
                    </section>

                    {/* ── 11. FAQs ────────────────────────────────────────── */}
                    <section id="faqs" aria-labelledby="faqs-title" className={cn('scroll-mt-20 max-md:scroll-mt-0 pb-20 lg:pb-28', styles.deferred, styles.deferFaqs)}>
                        <div className="mx-auto max-w-3xl px-4 sm:px-6">
                            <h2 id="faqs-title" className="text-center font-display text-display-l text-balance text-ink">Questions, answered</h2>
                            <p className="mt-3 text-center text-body-l text-muted">Frequently asked questions about BirthdayGen</p>
                            <div className="mt-10 border-t border-line">
                                {FAQS.map((faq) => (
                                    <details key={faq.question} className={cn(styles.faq, 'border-b border-line')}>
                                        <summary className="flex min-h-[60px] cursor-pointer items-center justify-between gap-4 py-4 font-display text-lg font-bold leading-snug tracking-[-0.01em] text-ink">
                                            <span>{faq.question}</span>
                                            <ChevronDown size={20} strokeWidth={1.75} aria-hidden="true" className={cn(styles.faqChevron, 'shrink-0 text-brand-600')} />
                                        </summary>
                                        <div className={styles.faqBody}>
                                            <p className="max-w-2xl pb-5 text-[15px] leading-relaxed text-muted text-pretty">
                                                <FaqAnswer faq={faq} />
                                            </p>
                                        </div>
                                    </details>
                                ))}
                            </div>
                        </div>
                    </section>

                    {/* ── 12. Final CTA (velvet) ──────────────────────────── */}
                    <FinalCta />

                    {/* CLS-safe monetization slot (inactive by default) */}
                    <div className="mx-auto max-w-4xl px-4 sm:px-6">
                        <MonetizationSlot slotId="home-footer" />
                    </div>
                </main>
            </PageTransition>

            <SiteFooter afterVelvet />
            <StickyCreateBar />
        </>
    );
}
