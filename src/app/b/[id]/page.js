import { cache } from 'react';
import prisma from '@/lib/prisma';
import { notFound } from 'next/navigation';
import AudioPlayer from '@/components/AudioPlayer';
import BirthdayExperience from '@/components/BirthdayExperience';
import ClientOnly from '@/components/ClientOnly';
import GiftGateStatic from '@/components/card/GiftGateStatic';
import CardFooter from '@/components/card/CardFooter';
import { EditionPoster, firstPhotoUrl } from '@/components/editions/posters';
import { EDITION_HINTS, editionId } from '@/components/editions/registry';
import { buildOgPath, ogOccasion, OG_OCCASION_HEADING, THEME_BG } from '@/lib/og';
import { buildClientPage, getEntitlements, resolveActiveTheme } from '@/lib/entitlements';
import { getLook } from '@/lib/cardLooks';
import { OCCASIONS } from '@/lib/occasions';
// The card experience styles (.bgc-*): only routes that render a card load them.
import '@/components/card/card-experience.css';
import { SITE_URL } from '@/lib/site';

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

const baseUrl = SITE_URL;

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
// into the page instead of sitting on it as a band. Every look's colour is in
// src/lib/cardLooks.js (getLook(id).chrome); the legacy ids map to their
// successor there, except 'minimal', which kept its own near-white.
const LEGACY_CHROME = { minimal: '#fbfbfb' };

// The browser chrome (Android address bar) takes the card's own background.
export async function generateViewport({ params }) {
    const { id } = await params;
    const page = await getBirthdayPage(id);
    if (!page) return {};
    const theme = resolveActiveTheme(page, getEntitlements(page));
    return { themeColor: LEGACY_CHROME[theme] || getLook(theme).chrome || (THEME_BG[theme] || THEME_BG.fun)[0] };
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
        occasion: page.occasion,
    });
    const absoluteOgImage = `${baseUrl}${ogImage}`;

    // Birthday cards keep their wording. An occasion card says its own line
    // (the same one its preview image prints) and never mentions candles.
    const occasion = ogOccasion(page.occasion);
    const heading = occasion ? OG_OCCASION_HEADING[occasion] : 'Happy Birthday';
    const title = `${heading} ${page.recipientName}! ${occasion ? OCCASIONS[occasion].emoji : '🎂'}`;
    const description = occasion
        ? `A special surprise for ${page.recipientName} - open it on your phone! ✨`
        : `A special birthday surprise for ${page.recipientName} - open on your phone to blow out the candles! ✨`;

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
                    alt: `${heading} ${page.recipientName} - tap to open surprise`,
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

    // The single gating rule set (src/lib/entitlements.js). clientPage is an
    // explicit allowlist: editToken, reminder fields, ipAddress, source,
    // firstViewedAt and candleBlownAt never reach the browser. A Premiere
    // card before its midnight reveal is `sealed`: message, photos, voice
    // note and secret gift stay on the server (the client fetches them when
    // the countdown ends), so view-source spoils nothing.
    const { clientPage, clientPhotos, ent } = buildClientPage(page);

    // No JSON-LD on a personal card: the page is noindex, and the usual
    // CreativeWork markup would print the message and the view count in the HTML.
    const activeTheme = clientPage.theme;
    const activeMusic = clientPage.music;
    // What the browser needs from each photo: { id, url }, plus the memory-lane
    // year, month and caption on VIP and up (never on a free card).
    const photos = clientPhotos;
    // Server-side guess for the first paint only; the client decides with its own clock.
    const sealed = isStillSealed(clientPage.revealAt);

    // How it opens: the server paints the opening's poster at the gate (a tap
    // before hydration plays it once it is ready). The Gift box has no poster,
    // and a sealed card shows the countdown, never a poster.
    const openingId = sealed ? null : editionId(clientPage.edition);
    const opening = openingId
        ? {
            id: openingId,
            art: <EditionPoster id={openingId} page={clientPage} photoUrl={openingId === 'stardust' ? firstPhotoUrl(photos) : ''} />,
            hint: EDITION_HINTS[openingId],
        }
        : null;

    // "Their song" replaces the background track, even when the card's own
    // music is off (the chip still mutes it).
    const song = clientPage.song;
    const audioSlot = song?.url
        ? <AudioPlayer track="custom" src={song.url} customName={song.title || null} placement="top-right" />
        : activeMusic !== 'off' ? <AudioPlayer track={activeMusic} placement="top-right" /> : null;

    return (
        <main className="bgc-main" data-theme={activeTheme}>
            <ClientOnly fallback={<GiftGateStatic page={clientPage} sealed={sealed} opening={opening} />}>
                <BirthdayExperience
                    page={clientPage}
                    photos={photos}
                    audioSlot={audioSlot}
                    shareSlot={<CardFooter page={clientPage} ent={ent} />}
                />
            </ClientOnly>
        </main>
    );
}
