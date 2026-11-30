import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import prisma from '@/lib/prisma';

/**
 * Group-card wishes.
 *
 * GET   /api/group-wishes?pageId=...   public list (only for group cards)
 *       Hidden wishes are left out. With a valid `x-edit-token` header (the
 *       card owner) every wish is returned, each with `hidden`, plus
 *       { isOwner:true, hiddenCount }.
 * POST  /api/group-wishes { pageId, name, message, emoji? }
 * PATCH /api/group-wishes { pageId, wishId, hidden }   header x-edit-token
 *       → 200 { success, wish:{ id, hidden } } · 403 bad token · 404 unknown
 *
 * Wishes are plain text and rendered through React, which escapes them.
 * Contributors can only append (rate-limited per IP); they can never edit or
 * remove someone else's message. Only the card owner can hide or unhide one.
 */

const MAX_PER_WINDOW = 12;
const WINDOW_MS = 60_000;
const hits = new Map();

function throttled(ip) {
    const now = Date.now();
    const arr = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
    arr.push(now);
    hits.set(ip, arr);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return arr.length > MAX_PER_WINDOW;
}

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
            const [wishes, count, hiddenCount] = await Promise.all([
                prisma.groupWish.findMany({
                    where: { pageId },
                    orderBy: { createdAt: 'asc' },
                    take: 200,
                    select: { ...WISH_SELECT, hidden: true },
                }),
                prisma.groupWish.count({ where: { pageId, hidden: false } }),
                prisma.groupWish.count({ where: { pageId, hidden: true } }),
            ]);
            return NextResponse.json(
                { success: true, recipientName: page.recipientName, count, hiddenCount, isOwner: true, wishes },
                { headers: { 'Cache-Control': 'private, no-store', Vary: 'x-edit-token' } }
            );
        }

        const [wishes, count] = await Promise.all([
            prisma.groupWish.findMany({
                where: { pageId, hidden: false },
                orderBy: { createdAt: 'asc' },
                take: 200,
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
        if (ip && throttled(ip)) {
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

        const page = await prisma.birthdayPage.findUnique({
            where: { id: pageId },
            select: { id: true, isGroup: true },
        });
        if (!page) return NextResponse.json({ success: false, error: 'Card not found.' }, { status: 404 });
        if (!page.isGroup) return NextResponse.json({ success: false, error: 'This is not a group card.' }, { status: 404 });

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

        if (!pageId || !wishId) return NextResponse.json({ success: false, error: 'Missing wish.' }, { status: 400 });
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
