import { cache } from 'react';
import prisma from '@/lib/prisma';
import { notFound } from 'next/navigation';
import AudioPlayer from '@/components/AudioPlayer';
import BirthdayExperience from '@/components/BirthdayExperience';
import ClientOnly from '@/components/ClientOnly';
import GiftGateStatic from '@/components/card/GiftGateStatic';
import CardFooter from '@/components/card/CardFooter';
import { getBreadcrumbSchema, getGreetingCardSchema, serializeJsonLd } from '@/lib/seo';
import { buildOgPath, THEME_BG } from '@/lib/og';
import { buildClientPage, getEntitlements, resolveActiveTheme } from '@/lib/entitlements';
// The card experience styles (.bgc-*): only routes that render a card load them.
import '@/components/card/card-experience.css';

// ISR: cache each card page for 1 hour at the CDN.
// Card views are the bulk of traffic, and page content only changes through
// the app, which calls revalidatePath() on edits and VIP upgrades. A longer
// window avoids re-rendering healthy cards every 5 minutes while they are
// being viewed. URL flags (?created=1 / ?preview=1 / ?viewer=1) are handled
// client-side in <BirthdayExperience />, so they share this cache entry
// without breaking.
export const revalidate = 3600;
// Classic on-demand ISR opt-in for dynamic segments: prebuild nothing, but
// render-and-cache each /b/[id] the first time it is requested.
export const dynamicParams = true;

export async function generateStaticParams() {
    return [];
}

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

/**
 * Cached per-request fetcher to prevent duplicate Prisma roundtrips
 * across generateMetadata(), generateViewport() and the BirthdayPage component.
 */
const getBirthdayPage = cache(async (id) => {
    return prisma.birthdayPage.findUnique({
        where: { id },
        include: {
            photos: {
                orderBy: {
                    order: 'asc',
                },
            },
        },
    });
});

/**
 * A note on URL flags (?preview=1, ?created=1, ?viewer=1):
 * these are handled entirely inside <BirthdayExperience /> (client component)
 * by reading window.location. The page itself never touches searchParams, so
 * Next.js can statically render each /b/[id] page and cache it at the CDN
 * (see `revalidate` above). Previously this file read searchParams, which
 * silently opted every card view into dynamic rendering — every recipient
 * open hit the server function + database even though the page is ISR.
 */

/** Premiere midnight lock still ahead (first-paint guess; ISR may be up to 1h old). */
function isStillSealed(revealAt) {
    if (!revealAt) return false;
    const t = new Date(revealAt).getTime();
    return Number.isFinite(t) && t > Date.now();
}

// The colour at the top of each card (.bgc-main: --bg-primary under a
// --bg-secondary glow, see themes.css), so the Android address bar blends
// into the page instead of sitting on it as a band.
const THEME_CHROME = {
    elegant: '#f6f3eb',
    fun: '#ffe8e7',
    royal: '#1a0b31',
    neon: '#0c0e21',
    midnight: '#0d1230',
    princess: '#ffe8f0',
    retro: '#181926',
    sunset: '#2c0f33',
    unicorn: '#ffe8f0',
    minimal: '#fbfbfb',
    holo: '#111736',
    aurora: '#e2eefe',
};

// The browser chrome (Android address bar) takes the card's own background.
export async function generateViewport({ params }) {
    const { id } = await params;
    const page = await getBirthdayPage(id);
    if (!page) return {};
    const theme = resolveActiveTheme(page, getEntitlements(page));
    return { themeColor: THEME_CHROME[theme] || (THEME_BG[theme] || THEME_BG.fun)[0] };
}

export async function generateMetadata({ params }) {
    const { id } = await params;
    const page = await getBirthdayPage(id);

    if (!page) {
        return {
            title: 'Birthday Page Not Found',
            description: 'The requested personalized birthday card could not be found.',
        };
    }

    // The preview shows the look the card really opens in: a free card that
    // picked a VIP look previews (and opens) in its free look.
    const ent = getEntitlements(page);
    const ogImage = buildOgPath({
        recipientName: page.recipientName,
        age: page.age,
        theme: resolveActiveTheme(page, ent),
        senderName: page.senderName,
        plan: ent.paid ? ent.plan : undefined,
    });
    const absoluteOgImage = `${baseUrl}${ogImage}`;

    const title = `Happy Birthday ${page.recipientName}! 🎂`;
    const description = `A special birthday surprise for ${page.recipientName} - open on your phone to blow out the candles! ✨`;

    return {
        title,
        description,
        alternates: {
            canonical: `/b/${id}`,
        },
        openGraph: {
            title,
            description,
            url: `${baseUrl}/b/${id}`,
            siteName: 'BirthdayGen',
            type: 'article',
            images: [
                {
                    url: absoluteOgImage,
                    width: 1200,
                    height: 630,
                    alt: `Happy Birthday ${page.recipientName} - tap to open surprise`,
                },
            ],
        },
        twitter: {
            card: 'summary_large_image',
            title,
            description,
            images: [absoluteOgImage],
        },
        robots: {
            // Personal UGC pages stay shareable but out of the index:
            // keeps thin duplicate-prone pages from diluting site quality.
            index: false,
            follow: true,
        },
    };
}

export default async function BirthdayPage({ params }) {
    const { id } = await params;
    const page = await getBirthdayPage(id);

    if (!page) {
        notFound();
    }

    const breadcrumbs = getBreadcrumbSchema(baseUrl, [
        { name: 'Home', url: '/' },
        { name: `Birthday Page for ${page.recipientName}`, url: `/b/${id}` },
    ]);

    // The single gating rule set (src/lib/entitlements.js). clientPage is an
    // explicit allowlist: editToken, reminder fields, ipAddress, source,
    // firstViewedAt and candleBlownAt never reach the browser. A Premiere
    // card before its midnight reveal is `sealed`: message, photos, voice
    // note and secret gift stay on the server (the client fetches them when
    // the countdown ends), so view-source spoils nothing.
    const { clientPage, visiblePhotos, ent } = buildClientPage(page);

    const greetingCardSchema = getGreetingCardSchema(baseUrl, clientPage.sealed ? { ...page, message: '' } : page);
    const activeTheme = clientPage.theme;
    const activeMusic = clientPage.music;
    // Only render what the browser needs from each photo row.
    const photos = visiblePhotos.map((p) => ({ id: p.id, url: p.url }));
    // Server-side guess for the first paint only; the client decides with its own clock.
    const sealed = isStillSealed(clientPage.revealAt);

    return (
        <>
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }}
            />
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: serializeJsonLd(greetingCardSchema) }}
            />

            <main className="bgc-main" data-theme={activeTheme}>
                <ClientOnly fallback={<GiftGateStatic page={clientPage} sealed={sealed} />}>
                    <BirthdayExperience
                        page={clientPage}
                        photos={photos}
                        audioSlot={activeMusic !== 'off' ? <AudioPlayer track={activeMusic} placement="top-right" /> : null}
                        shareSlot={<CardFooter page={clientPage} ent={ent} />}
                    />
                </ClientOnly>
            </main>
        </>
    );
}
