import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { secretsMatch } from '@/lib/secretCompare';
import { MAX_PHOTOS } from '@/lib/entitlements';
import { cleanCaption, cleanPhotoMonth, cleanPhotoYear } from '@/lib/photoMeta';

/**
 * The owner's photo list and the memory lane editor's save.
 *
 * GET /api/birthday/[id]/photos
 *   → { success, photos: [{ id, url, order, year, month, caption }] }
 *   Every photo on the card, in order, even the ones past a free card's three
 *   (the card page shows those only to VIP and up). year, month and caption
 *   are null when not set.
 *
 * PUT /api/birthday/[id]/photos  { items: [{ id, year, month, caption }], order?: [ids] }
 *   items  up to 12, each an id of this card (no repeats). An item replaces that
 *          photo's date and caption: year, month or caption null/missing clears
 *          it; a year outside 1900 to this year, a month outside 1 to 12 or a
 *          caption that is not text is a 400. A month without a year is ignored.
 *          Captions are plain text, folded to one line and cut at 80 characters.
 *   order  optional: every id of the card exactly once, in the new order.
 *   Saved in one transaction; the answer is the same list as GET. The card's
 *   page cache is purged so VIP recipients see the change at once.
 *
 * Both are owner only: the x-edit-token header must match (403 for a wrong
 * token, no token and a card without one alike; 404 for an unknown card with a
 * token). Per-owner data, so nothing may store the answer. Never carries the
 * edit token, reminder contacts or the visitor's address.
 */

const HEADERS = {
    'Cache-Control': 'private, no-store',
    Vary: 'x-edit-token',
};

const FORBIDDEN = 'Only the card owner can change the photos.';

function fail(status, error) {
    return NextResponse.json({ success: false, error }, { status, headers: HEADERS });
}

function view(rows) {
    return rows.map((row) => ({
        id: row.id,
        url: row.url,
        order: row.order,
        year: row.takenYear ?? null,
        month: row.takenMonth ?? null,
        caption: row.caption ?? null,
    }));
}

/** → { rows } with the card's photos in order, or { response } to return as is. */
async function authorize(request, id) {
    const token = request.headers.get('x-edit-token') || '';
    if (!token) return { response: fail(403, FORBIDDEN) };
    const page = await prisma.birthdayPage.findUnique({
        where: { id },
        select: { editToken: true, photos: { orderBy: { order: 'asc' } } },
    });
    if (!page) return { response: fail(404, 'Card not found') };
    if (!secretsMatch(page.editToken, token)) return { response: fail(403, FORBIDDEN) };
    return { rows: page.photos };
}

/** One PUT item → { data } for Prisma, or { error }. */
function cleanItem(item) {
    const clearing = (value) => value === undefined || value === null || value === '';

    let year = null;
    if (!clearing(item.year)) {
        year = cleanPhotoYear(item.year);
        if (year === null) return { error: 'Enter a year from 1900 to this year.' };
    }
    let month = null;
    if (year !== null && !clearing(item.month)) {
        month = cleanPhotoMonth(item.month, year);
        if (month === null) return { error: 'The month must be 1 to 12.' };
    }
    let caption = null;
    if (!clearing(item.caption)) {
        if (typeof item.caption !== 'string') return { error: 'A caption must be text.' };
        caption = cleanCaption(item.caption);
    }
    return { data: { takenYear: year, takenMonth: month, caption } };
}

export async function GET(request, { params }) {
    try {
        const { id } = await params;
        if (!id) return fail(400, 'Missing card ID');

        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_PUBLIC', `photos:${ipBucket(ip)}`))) {
            return fail(429, 'Too many requests. Wait a moment and try again.');
        }

        const auth = await authorize(request, id);
        if (auth.response) return auth.response;
        return NextResponse.json({ success: true, photos: view(auth.rows) }, { headers: HEADERS });
    } catch (error) {
        console.error('Card photos error:', error);
        return fail(500, 'Failed to load the photos');
    }
}

export async function PUT(request, { params }) {
    try {
        const { id } = await params;
        if (!id) return fail(400, 'Missing card ID');

        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_WRITE', `photos-put:${ipBucket(ip)}`))) {
            return fail(429, 'Too many changes at once. Wait a moment and try again.');
        }

        const auth = await authorize(request, id);
        if (auth.response) return auth.response;
        const known = new Set(auth.rows.map((row) => row.id));

        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'Invalid request');

        const items = body.items === undefined ? [] : body.items;
        if (!Array.isArray(items) || items.length > MAX_PHOTOS) {
            return fail(400, `Send up to ${MAX_PHOTOS} photos at a time.`);
        }
        const order = body.order === undefined ? null : body.order;
        if (items.length === 0 && order === null) return fail(400, 'Nothing to save.');

        // photo id → the columns to write
        const updates = new Map();
        for (const item of items) {
            if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !known.has(item.id) || updates.has(item.id)) {
                return fail(400, 'Those photos are not all on this card.');
            }
            const cleaned = cleanItem(item);
            if (cleaned.error) return fail(400, cleaned.error);
            updates.set(item.id, cleaned.data);
        }

        if (order !== null) {
            const permutation = Array.isArray(order)
                && order.length === known.size
                && new Set(order).size === order.length
                && order.every((photoId) => known.has(photoId));
            if (!permutation) return fail(400, 'The order must list every photo on the card once.');
            order.forEach((photoId, index) => updates.set(photoId, { ...updates.get(photoId), order: index }));
        }

        await prisma.$transaction(
            [...updates].map(([photoId, data]) => prisma.photo.update({ where: { id: photoId }, data })),
        );

        try { revalidatePath(`/b/${id}`); } catch {}

        const fresh = await prisma.photo.findMany({ where: { pageId: id }, orderBy: { order: 'asc' } });
        return NextResponse.json({ success: true, photos: view(fresh) }, {
            headers: { ...HEADERS, 'x-bgen-purge-card': id },
        });
    } catch (error) {
        console.error('Card photos save error:', error);
        return fail(500, 'Failed to save the photos');
    }
}
