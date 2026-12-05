import { notFound } from 'next/navigation';
import { Disc3, FileText, MessageSquareText } from 'lucide-react';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import PageTransition from '@/components/ui/PageTransition';
import { Price } from '@/components/ui/Price';
import Vinyl from '@/components/song/Vinyl';
import SongStart from '@/components/song/SongStart';
import SampleStrip from '@/components/song/SampleStrip';
import { getCopy } from '@/lib/songs/copy';
import { SAMPLES, hasSamples, sampleFor } from '@/lib/songs/samples';
import { GENRES, enabledLanguages } from '@/lib/songs/validate';
import { REFUND_LIVE, SONG, priceOf } from '@/lib/pricing';
import { SONGS_LIVE } from '@/lib/features';
import { getBreadcrumbSchema, getFAQSchema, serializeJsonLd } from '@/lib/seo';
import { SITE_URL } from '@/lib/site';
import '@/components/song/song-player.css';
import '@/components/song/landing.css';

// Visitor-independent on purpose: the edge caches this page for a few minutes,
// so nothing here reads a cookie, a header or a card. Prices are INR in the
// markup and switch to the buyer's region in the <Price> island, like every
// other price on the site.

const baseUrl = SITE_URL;
const TITLE = 'Their song: an AI-written birthday song with their name in it';
const OG_IMAGE = '/api/og?name=A+Song+For+You&theme=elegant';

const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'Their song', url: '/songs' },
];

function pageDescription() {
    const inr = priceOf('song', 'IN').label;
    const usd = priceOf('song', 'INTL').label;
    return `Tell us a few true things about them. An AI writes the lyrics and sings a ${SONG.lengthSec}-second birthday song with their name, and their card plays it when they open it. ${inr} per song (${usd} outside India). Writing the lyrics is free.`;
}

export function generateMetadata() {
    const description = pageDescription();
    return {
        title: { absolute: `${TITLE} | BirthdayGen` },
        description,
        alternates: { canonical: '/songs' },
        robots: { index: true, follow: true },
        openGraph: {
            title: `${TITLE} | BirthdayGen`,
            description,
            url: `${baseUrl}/songs`,
            siteName: 'BirthdayGen',
            type: 'website',
            images: [{ url: OG_IMAGE, width: 1200, height: 630, alt: 'Their song, a birthday song by BirthdayGen' }],
        },
        twitter: { card: 'summary_large_image', title: `${TITLE} | BirthdayGen`, description, images: [OG_IMAGE] },
    };
}

const STEPS = [
    {
        icon: MessageSquareText,
        title: 'Tell us about them',
        body: 'Five quick questions: their name, how you know them, three things only you know, the style and the language.',
    },
    {
        icon: FileText,
        title: 'Read the lyrics, free',
        body: 'Change any line yourself, or ask for a rewrite in a direction: funnier, more emotional, simpler. Three drafts are free.',
    },
    {
        icon: Disc3,
        title: 'Record it',
        body: 'One payment records the song. You get two takes and keep the one you love. It plays on their card, with lyrics to sing along.',
    },
];

const INCLUDES = [
    `About ${SONG.lengthSec} seconds, sung with their name`,
    'Two takes, so one miss is never the end',
    'An MP3 to keep and a 30-second status video',
    'Sing-along lyrics on their card, in time with the music',
    'Delete it whenever you like and everything is erased',
];

const EXAMPLE = [
    { kind: 'Verse', lines: ['Dancing in the rain like no one’s there', 'A cup of chai gone cold, you never care', 'Midnight calls with news you can’t hold in', 'Saanvi, this is where your year begins'] },
    { kind: 'Chorus', chorus: true, lines: ['Happy birthday, Saanvi, this one’s for you', 'Saanvi, Saanvi, may every wish come true', 'Candles glowing, everyone sings along', 'Happy birthday, Saanvi, this is your song'] },
];

function faqs() {
    const inr = priceOf('song', 'IN').label;
    const usd = priceOf('song', 'INTL').label;
    const hindi = enabledLanguages().includes('hi');
    return [
        {
            q: 'How much does a song cost?',
            a: `${inr} per song (${usd} outside India), on a card of any plan. Writing and rewriting the lyrics is free, and you pay only when you choose to record. The payment covers two takes of the same song.`,
        },
        {
            q: 'Who sings it?',
            a: 'An AI. The lyrics are written by an AI from your answers and the voice is an AI voice, not a real person and not a copy of any singer. The card says the song was made with AI.',
        },
        {
            q: 'Can I change the lyrics?',
            a: 'Yes. Tap any line to change it, as often as you like. You can also ask for a rewrite in a direction, three times for free and three more once the song is paid for. Changing the style needs no rewrite.',
        },
        {
            q: 'What if it does not sound right?',
            a: REFUND_LIVE
                ? `You get two takes, so you can fix a name or change a line and record again. ${SONG.refundLine}`
                : 'You get two takes, so you can fix a name or change a line and record again. If something is wrong with your song, message us.',
        },
        {
            q: 'Which languages can it sing?',
            a: hindi
                ? 'English, Hinglish (Hindi and English mixed, in English letters) and Hindi in Devanagari. Hindi singing is newer and can come out uneven, and take 2 can fix a miss.'
                : 'English and Hinglish (Hindi and English mixed, in English letters) today. Hindi in Devanagari will come once the voice is good enough.',
        },
        {
            q: 'Is it fine for a child’s birthday?',
            a: 'Yes. When the birthday person is under 18 the song stays wholesome, with no romantic words and no lo-fi style, and a guardian’s permission is part of the consent step.',
        },
        {
            q: 'What happens to what I type?',
            a: `It is used to write and sing the song and nothing else. A draft you never record is removed after ${SONG.draftDays} days, and you can delete a recorded song at any time: its audio, lyrics and answers are erased.`,
        },
    ];
}

export default function SongsPage() {
    if (!SONGS_LIVE) notFound();

    const copy = getCopy('en');
    const questions = faqs();
    const sampleItems = GENRES.map((genre) => {
        const clip = sampleFor(genre, SAMPLES);
        return clip ? { id: clip.id, genre, name: copy.genres[genre].name, desc: copy.genres[genre].desc, src: clip.src } : null;
    }).filter(Boolean);

    const product = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: 'BirthdayGen Song',
        description: pageDescription(),
        url: `${baseUrl}/songs`,
        brand: { '@type': 'Brand', name: 'BirthdayGen' },
        image: `${baseUrl}${OG_IMAGE}`,
        category: 'Digital Greeting & Celebration',
        offers: ['IN', 'INTL'].map((region) => {
            const quote = priceOf('song', region);
            return {
                '@type': 'Offer',
                priceCurrency: quote.currency,
                price: String(quote.major),
                availability: 'https://schema.org/InStock',
                url: `${baseUrl}/songs`,
            };
        }),
    };

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(getBreadcrumbSchema(baseUrl, CRUMBS)) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(product) }} />
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(getFAQSchema(questions)) }} />

            <div className="min-h-screen text-ink">
                <SiteNav />

                <PageTransition>
                    <main id="main">
                        <div className="px-2 pt-2 sm:px-4 sm:pt-4">
                            <section aria-labelledby="songs-title" className="sg-root sg-hero">
                                <div className="sg-hero-inner">
                                    <div className="sg-hero-crumbs">
                                        <Breadcrumbs items={CRUMBS} tone="velvet" />
                                    </div>
                                    <div className="sg-hero-grid">
                                        <div>
                                            <p className="sg-eyebrow">Their song, made with AI</p>
                                            <h1 id="songs-title" className="sg-hero-title">A birthday song with their name in it</h1>
                                            <p className="sg-hero-lede">
                                                Tell us a few true things about them. An AI writes the lyrics and sings the song, and their card plays it the moment they open it.
                                            </p>
                                            <div className="sg-hero-actions">
                                                <SongStart tone="room" />
                                                <a href="#how" className="sg-btn sg-btn-quiet">How it works</a>
                                            </div>
                                            <p className="sg-hero-price">
                                                <strong><Price tier="song" /></strong> per song, on a card of any plan. Writing the lyrics is free, and you pay only when you choose to record.
                                            </p>
                                        </div>
                                        <div className="sg-hero-vinyl" aria-hidden="true">
                                            <Vinyl size={340} playing arm="down" />
                                        </div>
                                    </div>
                                </div>
                            </section>
                        </div>

                        <div className="mx-auto max-w-6xl px-4 sm:px-6">
                            <section id="how" aria-labelledby="songs-how" className="scroll-mt-24 py-12 sm:py-20">
                                <div className="max-w-2xl">
                                    <h2 id="songs-how" className="font-display text-[clamp(1.75rem,1.25rem+2vw,2.5rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink text-balance">
                                        From a few true things to a song
                                    </h2>
                                    <p className="mt-3 text-body-l text-muted text-pretty">
                                        You see the words before you pay anything.
                                    </p>
                                </div>
                                <ol className="mt-8 grid gap-4 sm:gap-5 md:grid-cols-3">
                                    {STEPS.map((step, i) => {
                                        const Icon = step.icon;
                                        return (
                                            <li key={step.title} className="flex h-full flex-col gap-4 rounded-card border border-line bg-surface p-6 shadow-soft">
                                                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                                                    <Icon size={22} strokeWidth={1.75} aria-hidden="true" />
                                                </span>
                                                <div>
                                                    <p className="text-sm font-semibold text-subtle">Step {i + 1}</p>
                                                    <h3 className="mt-1 font-display text-display-m text-ink">{step.title}</h3>
                                                    <p className="mt-2 text-[15px] leading-relaxed text-muted text-pretty">{step.body}</p>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ol>
                            </section>

                            <section aria-labelledby="songs-example" className="border-t border-line py-12 sm:py-16">
                                <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-14">
                                    <div className="lg:col-span-6">
                                        <h2 id="songs-example" className="font-display text-display-m text-ink text-balance">What the lyrics look like</h2>
                                        <p className="mt-4 text-body-l text-ink text-pretty">
                                            Your three things turn into verses, and their name is sung in every chorus. Each line is yours to tap and change.
                                        </p>
                                        <p className="mt-4 max-w-prose text-[15px] leading-relaxed text-muted text-pretty">
                                            This sheet is an example for a made-up Saanvi. Yours comes from what you tell us.
                                        </p>
                                    </div>
                                    <div className="lg:col-span-6">
                                        <article className="sg-ex" aria-label="Example lyrics">
                                            <h3 className="sg-ex-title">Happy birthday, Saanvi</h3>
                                            {EXAMPLE.map((section) => (
                                                <div key={section.kind}>
                                                    <p className="sg-ex-kind" data-chorus={section.chorus ? 'true' : undefined}>{section.kind}</p>
                                                    {section.lines.map((line) => <p key={line} className="sg-ex-line">{line}</p>)}
                                                </div>
                                            ))}
                                            <p className="sg-ex-note">Example lyrics, written for this page.</p>
                                        </article>
                                    </div>
                                </div>
                            </section>

                            {hasSamples() ? (
                                <section aria-labelledby="songs-samples" className="border-t border-line py-12 sm:py-16">
                                    <h2 id="songs-samples" className="font-display text-display-m text-ink text-balance">Hear the styles</h2>
                                    <p className="mt-3 max-w-2xl text-body-l text-muted text-pretty">
                                        Short samples, made the same way as your song. They show a style only: your song has your lyrics and its own tune.
                                    </p>
                                    <div className="sg-root rounded-sheet" style={{ background: 'var(--sg-base)', padding: '4px 16px 20px', marginTop: 20 }}>
                                        <SampleStrip items={sampleItems} />
                                    </div>
                                </section>
                            ) : null}

                            <section aria-labelledby="songs-price" className="border-t border-line py-12 sm:py-16">
                                <div className="grid items-start gap-8 lg:grid-cols-12">
                                    <div className="lg:col-span-6">
                                        <h2 id="songs-price" className="font-display text-display-m text-ink text-balance">What you get</h2>
                                        <p className="mt-4 text-body-l text-ink text-pretty">
                                            <Price tier="song" className="font-semibold" /> per song, paid once, on a card of any plan.
                                        </p>
                                        <ul className="mt-5 flex flex-col gap-3">
                                            {INCLUDES.map((line) => (
                                                <li key={line} className="flex gap-3 text-[15px] leading-relaxed text-ink">
                                                    <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 flex-none rounded-full bg-brand-600" />
                                                    <span>{line}</span>
                                                </li>
                                            ))}
                                        </ul>
                                        <div className="mt-7">
                                            <SongStart tone="paper" />
                                        </div>
                                    </div>
                                    <div className="lg:col-span-6">
                                        <div className="rounded-card border border-line bg-paper-2 p-6">
                                            <h3 className="font-display text-lg font-bold text-ink">Made with AI, and we say so</h3>
                                            <ul className="mt-3 flex flex-col gap-3 text-[15px] leading-relaxed text-muted">
                                                <li>An AI writes the lyrics from your answers and sings the song. The voice is not a real person and not a copy of anyone.</li>
                                                <li>The card tells them it was made with AI, so there are no surprises on their side either.</li>
                                                <li>You read the words first. Nothing is recorded until you say so.</li>
                                            </ul>
                                        </div>
                                    </div>
                                </div>
                            </section>

                            <section aria-labelledby="songs-faq" className="border-t border-line py-12 sm:py-16">
                                <h2 id="songs-faq" className="font-display text-display-m text-ink text-balance">Questions</h2>
                                <div className="sg-faq mt-6 max-w-3xl text-ink">
                                    {questions.map((item) => (
                                        <details key={item.q}>
                                            <summary>{item.q}</summary>
                                            <p className="sg-faq-answer text-muted">{item.a}</p>
                                        </details>
                                    ))}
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
