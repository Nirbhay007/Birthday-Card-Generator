import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { secretsMatch } from '@/lib/secretCompare';
import { buildPreviewPage } from '@/lib/entitlements';
import { photoTakedownAt } from '@/lib/cardDates';

/**
 * GET /api/birthday/[id]/preview?plan=vip|premiere|group
 *
 * The owner's dress rehearsal: the card as it would look on that plan, with
 * every saved input switched on and nothing sealed (see buildPreviewPage).
 * Owner only: the x-edit-token must match (403 otherwise, for a wrong token,
 * no token and a card without one alike, so the route says nothing about
 * which cards exist beyond the plain 404). Read-only: it counts nothing and
 * writes nothing.
 *
 * → { success, page, photos: [{ id, url, year?, month?, caption? }], status }
 *   photos carry their memory-lane dates and captions (the owner sees them
 *   unsealed, whatever the plan being rehearsed).
 *   status: { openedAt, candleBlownAt, viewCount, photoExpiresAt }, what the
 *   owner dock needs for its nudges. photoExpiresAt is null unless the
 *   cleanup cron will really take this card's photos down (a free card with
 *   photos and no reminder email; src/lib/cardDates.js photoTakedownAt).
 * Never carries editToken, reminder contacts or ip.
 */
const PLANS = ['vip', 'premiere', 'group'];

const HEADERS = {
    // Per-owner and unsealed: nothing may store it (browser, CDN, the worker).
    'Cache-Control': 'private, no-store',
    Vary: 'x-edit-token',
};

export async function GET(request, { params }) {
    try {
        const { id } = await params;
        if (!id) {
            return NextResponse.json({ success: false, error: 'Missing card ID' }, { status: 400, headers: HEADERS });
        }

        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_PUBLIC', `preview:${ipBucket(ip)}`))) {
            return NextResponse.json({ success: false, error: 'Too many requests. Wait a moment and try again.' }, { status: 429, headers: HEADERS });
        }

        const url = new URL(request.url);
        const plan = (url.searchParams.get('plan') || 'vip').trim().toLowerCase();
        if (!PLANS.includes(plan)) {
            return NextResponse.json({ success: false, error: 'Unknown plan' }, { status: 400, headers: HEADERS });
        }

        const token = request.headers.get('x-edit-token') || '';
        if (!token) {
            return NextResponse.json({ success: false, error: 'Only the card owner can preview it.' }, { status: 403, headers: HEADERS });
        }

        const page = await prisma.birthdayPage.findUnique({
            where: { id },
            include: { photos: { orderBy: { order: 'asc' } } },
        });
        if (!page) {
            return NextResponse.json({ success: false, error: 'Card not found' }, { status: 404, headers: HEADERS });
        }
        if (!secretsMatch(page.editToken, token)) {
            return NextResponse.json({ success: false, error: 'Only the card owner can preview it.' }, { status: 403, headers: HEADERS });
        }

        const { clientPage, clientPhotos } = buildPreviewPage(page, plan);
        const takedown = page.photos.length > 0 ? photoTakedownAt(page) : null;

        return NextResponse.json({
            success: true,
            page: clientPage,
            photos: clientPhotos,
            status: {
                openedAt: page.firstViewedAt ? page.firstViewedAt.toISOString() : null,
                candleBlownAt: page.candleBlownAt ? page.candleBlownAt.toISOString() : null,
                viewCount: page.viewCount,
                photoExpiresAt: takedown ? takedown.toISOString() : null,
            },
        }, { headers: HEADERS });
    } catch (error) {
        console.error('Card preview error:', error);
        return NextResponse.json({ success: false, error: 'Failed to load the preview' }, { status: 500, headers: HEADERS });
    }
}
