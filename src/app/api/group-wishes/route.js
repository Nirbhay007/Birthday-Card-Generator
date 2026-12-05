import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import prisma from '@/lib/prisma';

/**
 * Group-card wishes.
 *
 * GET   /api/group-wishes?pageId=...   public list (only for group cards)
 *       Newest 300 visible wishes. Hidden wishes are left out. With a valid
 *       `x-edit-token` header (the card owner) every wish is returned, newest
 *       first and each with `hidden`, in pages: `limit` (default 60, max 100)
 *       and `cursor` (the previous page's `nextCursor`), plus
 *       { isOwner:true, count, hiddenCount, nextCursor }.
 * POST  /api/group-wishes { pageId, name, message, emoji? }
 *       → 409 { code:'wall_full' } once a card holds 300 visible wishes (1000
 *       counting hidden ones); an identical name + message already on the card
 *       answers 200 { duplicate:true } instead of adding a second copy.
 * PATCH /api/group-wishes { pageId, hidden, wishId | wishIds[≤200] | name }
 *       header x-edit-token. wishId → { success, wish:{ id, hidden } };
 *       wishIds / name (every wish by that exact name) bulk-hide or show →
 *       { success, updated, hidden, wishIds }. 403 bad token · 404 unknown.
 *
 * Wishes are plain text and rendered through React, which escapes them.
 * Contributors can only append (rate-limited per network by Workers Rate
 * Limiting bindings); they can never edit or remove someone else's message.
 * Only the card owner can hide or unhide one.
 */

// Per card. The owner can hide spam but not delete it, so hidden rows still
// count toward the hard cap; visible ones have their own, lower cap.
const MAX_VISIBLE_WISHES = 300;
const MAX_TOTAL_WISHES = 1000;
const OWNER_PAGE_DEFAULT = 60;
const OWNER_PAGE_MAX = 100;
const BULK_MAX = 200;

function cleanLine(value, max) {
    if (typeof value !== 'string') return '';
    let clean = value
        .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
    if (typeof clean.toWellFormed === 'function') {
        clean = clean.toWellFormed().replace(/�/g, '');
    } else {
        clean = clean.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
    }
    return clean.trim();
}

/** Constant-time comparison for the card's edit token. */
function tokensMatch(expected, provided) {
    if (typeof expected !== 'string' || !expected) return false;
    if (typeof provided !== 'string' || provided.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    return diff === 0;
}

const WISH_SELECT = { id: true, name: true, message: true, emoji: true, createdAt: true };

export async function GET(request) {
    try {
        const { searchParams } = new URL(request.url);
        const pageId = String(searchParams.get('pageId') || '').trim();
        if (!pageId) return NextResponse.json({ success: false, error: 'Missing card.' }, { status: 400 });

        const page = await prisma.birthdayPage.findUnique({
            where: { id: pageId },
            select: { id: true, isGroup: true, recipientName: true, editToken: true },
        });
        if (!page) return NextResponse.json({ success: false, error: 'Card not found.' }, { status: 404 });
        if (!page.isGroup) return NextResponse.json({ success: false, error: 'This is not a group card.' }, { status: 404 });

        const isOwner = tokensMatch(page.editToken, request.headers.get('x-edit-token') || '');

        if (isOwner) {
            const requested = parseInt(searchParams.get('limit') || '', 10);
            const limit = Number.isFinite(requested) ? Math.min(OWNER_PAGE_MAX, Math.max(1, requested)) : OWNER_PAGE_DEFAULT;
            const cursor = String(searchParams.get('cursor') || '').trim().slice(0, 64);

            const [rows, count, hiddenCount] = await Promise.all([
                prisma.groupWish.findMany({
                    where: { pageId },
                    // id breaks createdAt ties so a cursor never skips or repeats a row.
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                    take: limit + 1,
                    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
                    select: { ...WISH_SELECT, hidden: true },
                }),
                prisma.groupWish.count({ where: { pageId, hidden: false } }),
                prisma.groupWish.count({ where: { pageId, hidden: true } }),
            ]);
            const wishes = rows.slice(0, limit);
            const nextCursor = rows.length > limit ? wishes[wishes.length - 1].id : null;
            return NextResponse.json(
                { success: true, recipientName: page.recipientName, count, hiddenCount, isOwner: true, nextCursor, wishes },
                { headers: { 'Cache-Control': 'private, no-store', Vary: 'x-edit-token' } }
            );
        }

        const [wishes, count] = await Promise.all([
            prisma.groupWish.findMany({
                where: { pageId, hidden: false },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                take: MAX_VISIBLE_WISHES,
                select: WISH_SELECT,
            }),
            prisma.groupWish.count({ where: { pageId, hidden: false } }),
        ]);

        return NextResponse.json(
            { success: true, recipientName: page.recipientName, count, wishes },
            { headers: { Vary: 'x-edit-token' } }
        );
    } catch (error) {
        console.error('Group wishes read error:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Could not load wishes.' }, { status: 500 });
    }
}

export async function POST(request) {
    try {
        const ip = getClientIp(request);
        const bucket = ip ? ipBucket(ip) : null;
        if (bucket && !(await rateLimit('RL_WRITE', `wish:${bucket}`))) {
            return NextResponse.json({ success: false, error: 'Too many wishes at once. Take a breath and try again.' }, { status: 429 });
        }

        const body = await request.json().catch(() => ({}));
        const pageId = String(body?.pageId || '').trim();
        const name = cleanLine(body?.name, 40);
        const message = cleanLine(body?.message, 300);
        const emoji = cleanLine(body?.emoji, 8);

        if (!pageId) return NextResponse.json({ success: false, error: 'Missing card.' }, { status: 400 });
        if (!name) return NextResponse.json({ success: false, error: 'Add your name so they know who it is from.' }, { status: 400 });
        if (!message) return NextResponse.json({ success: false, error: 'Write a short birthday wish first.' }, { status: 400 });

        // One person flooding one card: a tighter per-card budget than the
        // site-wide one above. (RL_CREATE's 10/min, keyed by card + network; a
        // true hourly per-visitor cap would need a stored visitor hash.)
        if (bucket && !(await rateLimit('RL_CREATE', `wish:${pageId}:${bucket}`))) {
            return NextResponse.json({ success: false, error: 'You have added a lot of wishes to this card. Try again in a minute.' }, { status: 429 });
        }

        const page = await prisma.birthdayPage.findUnique({
            where: { id: pageId },
            select: { id: true, isGroup: true },
        });
        if (!page) return NextResponse.json({ success: false, error: 'Card not found.' }, { status: 404 });
        if (!page.isGroup) return NextResponse.json({ success: false, error: 'This is not a group card.' }, { status: 404 });

        // A double tap, a retry, or a bot replaying one message: same name and
        // message on this card is the same wish (hidden ones included, so a
        // moderated message cannot simply be re-posted).
        const duplicate = await prisma.groupWish.findFirst({ where: { pageId, name, message }, select: WISH_SELECT });
        if (duplicate) return NextResponse.json({ success: true, duplicate: true, wish: duplicate });

        const [visible, total] = await Promise.all([
            prisma.groupWish.count({ where: { pageId, hidden: false } }),
            prisma.groupWish.count({ where: { pageId } }),
        ]);
        if (visible >= MAX_VISIBLE_WISHES || total >= MAX_TOTAL_WISHES) {
            return NextResponse.json(
                { success: false, code: 'wall_full', error: `This card already has the maximum of ${MAX_VISIBLE_WISHES} wishes.` },
                { status: 409 }
            );
        }

        const wish = await prisma.groupWish.create({
            data: {
                pageId,
                name,
                message,
                emoji: emoji || null,
            },
            select: WISH_SELECT,
        });

        try {
            await prisma.supportEvent.create({
                data: { event: 'group_wish_submitted', path: '/b/[id]/add' },
            });
        } catch { }

        return NextResponse.json({ success: true, wish });
    } catch (error) {
        console.error('Group wish create error:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Could not add your wish. Please try again.' }, { status: 500 });
    }
}

export async function PATCH(request) {
    try {
        const body = await request.json().catch(() => ({}));
        const pageId = String(body?.pageId || '').trim();
        const wishId = String(body?.wishId || '').trim();
        const token = request.headers.get('x-edit-token') || (typeof body?.editToken === 'string' ? body.editToken : '');
        const wishIds = Array.isArray(body?.wishIds)
            ? [...new Set(body.wishIds.filter((id) => typeof id === 'string' && id && id.length <= 64))]
            : null;
        const byName = typeof body?.name === 'string' ? cleanLine(body.name, 40) : '';

        if (!pageId || (!wishId && !wishIds?.length && !byName)) {
            return NextResponse.json({ success: false, error: 'Missing wish.' }, { status: 400 });
        }
        if (wishIds && wishIds.length > BULK_MAX) {
            return NextResponse.json({ success: false, error: `Pick at most ${BULK_MAX} wishes at a time.` }, { status: 400 });
        }
        if (typeof body?.hidden !== 'boolean') {
            return NextResponse.json({ success: false, error: 'Say whether to hide or show the wish.' }, { status: 400 });
        }

        const page = await prisma.birthdayPage.findUnique({
            where: { id: pageId },
            select: { id: true, editToken: true },
        });
        if (!page) return NextResponse.json({ success: false, error: 'Card not found.' }, { status: 404 });
        // Hiding needs the owner's edit token. Legacy cards without one cannot
        // be moderated through the API.
        if (!tokensMatch(page.editToken, token)) {
            return NextResponse.json({ success: false, error: 'Only the card owner can hide wishes.' }, { status: 403 });
        }

        // Bulk: explicit ids, or every wish by one name (the spam-wave case).
        // The ids come back so the client can offer Undo.
        if (!wishId) {
            let ids = wishIds || [];
            if (byName) {
                const named = await prisma.groupWish.findMany({
                    where: { pageId, name: byName, hidden: !body.hidden },
                    select: { id: true },
                    take: MAX_TOTAL_WISHES,
                });
                ids = named.map((w) => w.id);
            }
            const updated = ids.length
                ? await prisma.groupWish.updateMany({ where: { id: { in: ids }, pageId }, data: { hidden: body.hidden } })
                : { count: 0 };
            return NextResponse.json({ success: true, updated: updated.count, hidden: body.hidden, wishIds: ids });
        }

        const updated = await prisma.groupWish.updateMany({
            where: { id: wishId, pageId },
            data: { hidden: body.hidden },
        });
        if (updated.count === 0) return NextResponse.json({ success: false, error: 'Wish not found.' }, { status: 404 });

        return NextResponse.json({ success: true, wish: { id: wishId, hidden: body.hidden } });
    } catch (error) {
        console.error('Group wish update error:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Could not update the wish. Please try again.' }, { status: 500 });
    }
}
