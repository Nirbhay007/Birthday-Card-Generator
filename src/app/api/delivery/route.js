import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { isValidEmail } from '@/lib/utils';
import { getEntitlements } from '@/lib/entitlements';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';

/**
 * Scheduled delivery for a card (Premiere feature; legacy VIP cards keep it).
 *
 * GET    /api/delivery?pageId=...    read the current schedule
 * POST   /api/delivery { pageId, scheduledAt, ... }   create/update
 * DELETE /api/delivery?pageId=...    cancel
 *
 * Ownership is the card's edit token, sent in the `x-edit-token` header like
 * every other owner call (never in a URL: query strings reach access logs).
 * For one release `?token=` (GET/DELETE) and `editToken` in the POST body are
 * still read as a fallback. The public card link cannot schedule or cancel
 * anything, and a card with no edit token (made before edit links existed)
 * answers 403 { code:'legacy_card_locked' } on every method, because nobody
 * can prove they own it.
 *
 * Gate: getEntitlements(page).scheduledDelivery (Premiere and above, plus
 * legacy VIP rows with plan null). Otherwise POST answers
 * 402 { success:false, code:'needs_premiere', error }.
 * GET adds { plan, entitled } so the scheduler can render its locked teaser.
 *
 * Re-sending: a delivery that already went out cannot be re-armed for 24
 * hours (429 { code:'delivery_cooldown' }), and one that is being sent right
 * now cannot be edited (409 { code:'delivery_in_progress' }).
 */

const RESEND_COOLDOWN_MS = 24 * 60 * 60 * 1000;
// Matches releaseStuckDeliveries(): a row 'sending' for longer is abandoned.
const SENDING_STALE_MS = 15 * 60 * 1000;

function tokensMatch(expected, provided) {
    if (typeof expected !== 'string' || !expected) return false;
    if (typeof provided !== 'string' || provided.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    return diff === 0;
}

function cleanEmail(value) {
    if (typeof value !== 'string') return '';
    return value.trim().toLowerCase().slice(0, 255);
}

/** Header first; the legacy query/body value only when no header was sent. */
function pickToken(request, fallback) {
    const header = request.headers.get('x-edit-token');
    if (header) return header;
    return typeof fallback === 'string' ? fallback : '';
}

function fail(status, error, code) {
    return NextResponse.json({ success: false, ...(code ? { code } : {}), error }, { status });
}

async function limited(request, action) {
    const ip = getClientIp(request);
    return !!ip && !(await rateLimit('RL_WRITE', `delivery:${action}:${ipBucket(ip)}`));
}

async function authorize(pageId, token) {
    if (!pageId) return { error: 'Missing card.', status: 400 };
    const page = await prisma.birthdayPage.findUnique({
        where: { id: pageId },
        select: { id: true, editToken: true, isVip: true, isVipPro: true, isGroup: true, plan: true, recipientName: true },
    });
    if (!page) return { error: 'Card not found.', status: 404 };
    if (!page.editToken) {
        return {
            error: 'This card was made before editing links existed, so its delivery cannot be managed from here. Contact support and we will help.',
            code: 'legacy_card_locked',
            status: 403,
        };
    }
    if (!tokensMatch(page.editToken, token)) {
        return { error: 'You are not allowed to manage this card.', status: 403 };
    }
    return { page };
}

function serialize(delivery) {
    if (!delivery) return null;
    return {
        id: delivery.id,
        scheduledAt: delivery.scheduledAt,
        timezone: delivery.timezone,
        recipientEmail: delivery.recipientEmail,
        recipientName: delivery.recipientName,
        creatorEmail: delivery.creatorEmail,
        channel: delivery.channel,
        status: delivery.status,
        sentAt: delivery.sentAt,
        error: delivery.error,
    };
}

export async function GET(request) {
    try {
        const { searchParams } = new URL(request.url);
        const pageId = String(searchParams.get('pageId') || '').trim();
        const token = pickToken(request, searchParams.get('token'));
        const auth = await authorize(pageId, token);
        if (auth.error) return fail(auth.status, auth.error, auth.code);

        const delivery = await prisma.cardDelivery.findUnique({ where: { pageId } });
        const ent = getEntitlements(auth.page);
        return NextResponse.json({
            success: true,
            isVip: !!auth.page.isVip,
            plan: ent.plan,
            entitled: ent.scheduledDelivery,
            delivery: serialize(delivery),
        }, { headers: { 'Cache-Control': 'private, no-store' } });
    } catch (error) {
        console.error('Delivery read error:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Could not load the schedule.' }, { status: 500 });
    }
}

export async function POST(request) {
    try {
        if (await limited(request, 'save')) return fail(429, 'Too many changes at once. Wait a moment and try again.');

        const body = await request.json().catch(() => ({}));
        const pageId = String(body?.pageId || '').trim();
        const token = pickToken(request, body?.editToken);
        const auth = await authorize(pageId, token);
        if (auth.error) return fail(auth.status, auth.error, auth.code);

        // Scheduled delivery is part of Premiere (legacy VIP cards keep it).
        // This is a product gate, not a security boundary: the edit token
        // already proves ownership.
        if (!getEntitlements(auth.page).scheduledDelivery) {
            return fail(402, 'Scheduled delivery is part of Premiere. Upgrade first.', 'needs_premiere');
        }

        const scheduledAt = new Date(body?.scheduledAt);
        if (Number.isNaN(scheduledAt.getTime())) {
            return fail(400, 'Choose a valid delivery date and time.');
        }
        const now = Date.now();
        if (scheduledAt.getTime() < now + 60 * 1000) {
            return fail(400, 'Choose a time at least a minute from now.');
        }
        if (scheduledAt.getTime() > now + 366 * 24 * 60 * 60 * 1000) {
            return fail(400, 'Choose a delivery time within the next year.');
        }

        const recipientEmail = cleanEmail(body?.recipientEmail);
        const creatorEmail = cleanEmail(body?.creatorEmail);
        if (recipientEmail && !isValidEmail(recipientEmail)) {
            return fail(400, 'Enter a valid recipient email, or leave it blank.');
        }
        if (creatorEmail && !isValidEmail(creatorEmail)) {
            return fail(400, 'Enter a valid email for your delivery reminder.');
        }
        if (!recipientEmail && !creatorEmail) {
            return fail(400, 'Add the recipient email for automatic delivery, or your own email for a send reminder.');
        }

        const timezone = typeof body?.timezone === 'string' && body.timezone.trim()
            ? body.timezone.trim().slice(0, 60)
            : 'Asia/Kolkata';
        const channel = recipientEmail ? 'email' : 'whatsapp_assist';
        const recipientName = typeof body?.recipientName === 'string' && body.recipientName.trim()
            ? body.recipientName.trim().slice(0, 80)
            : auth.page.recipientName;

        const fields = {
            scheduledAt,
            timezone,
            recipientEmail: recipientEmail || null,
            recipientName,
            creatorEmail: creatorEmail || null,
            channel,
        };

        const existing = await prisma.cardDelivery.findUnique({ where: { pageId } });
        let delivery;
        if (existing) {
            // Re-arming resets the attempt counter, so without these guards the
            // owner (or anyone holding a leaked token) could re-send the same
            // card every five minutes, or edit a row mid-send and double it.
            if (existing.status === 'sending' && now - new Date(existing.updatedAt).getTime() < SENDING_STALE_MS) {
                return fail(409, 'This delivery is being sent right now. Check back in a minute.', 'delivery_in_progress');
            }
            if (existing.sentAt && now - new Date(existing.sentAt).getTime() < RESEND_COOLDOWN_MS) {
                const hours = Math.max(1, Math.ceil((RESEND_COOLDOWN_MS - (now - new Date(existing.sentAt).getTime())) / 3600000));
                return fail(
                    429,
                    `This card was already delivered. You can schedule another delivery in about ${hours} ${hours === 1 ? 'hour' : 'hours'}.`,
                    'delivery_cooldown'
                );
            }
            // Compare-and-swap on the status we just read: a cron claim between
            // the read and this write turns it into a 409 instead of a reset.
            const swapped = await prisma.cardDelivery.updateMany({
                where: { id: existing.id, status: existing.status },
                data: { ...fields, status: 'scheduled', attempts: 0, sentAt: null, error: null },
            });
            if (swapped.count === 0) {
                return fail(409, 'This delivery just changed. Reload and try again.', 'delivery_in_progress');
            }
            delivery = await prisma.cardDelivery.findUnique({ where: { id: existing.id } });
        } else {
            try {
                delivery = await prisma.cardDelivery.create({ data: { pageId, ...fields } });
            } catch (createError) {
                // Two saves raced to create the one row for this card.
                if (createError?.code === 'P2002') return fail(409, 'This delivery just changed. Reload and try again.', 'delivery_in_progress');
                throw createError;
            }
        }

        return NextResponse.json({ success: true, delivery: serialize(delivery) });
    } catch (error) {
        console.error('Delivery save error:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Could not save the schedule.' }, { status: 500 });
    }
}

export async function DELETE(request) {
    try {
        if (await limited(request, 'cancel')) return fail(429, 'Too many changes at once. Wait a moment and try again.');

        const { searchParams } = new URL(request.url);
        const pageId = String(searchParams.get('pageId') || '').trim();
        const token = pickToken(request, searchParams.get('token'));
        const auth = await authorize(pageId, token);
        if (auth.error) return fail(auth.status, auth.error, auth.code);

        const existing = await prisma.cardDelivery.findUnique({ where: { pageId }, select: { id: true } });
        if (!existing) return NextResponse.json({ success: true, delivery: null });

        const delivery = await prisma.cardDelivery.update({
            where: { pageId },
            data: { status: 'cancelled' },
        });
        return NextResponse.json({ success: true, delivery: serialize(delivery) });
    } catch (error) {
        console.error('Delivery cancel error:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Could not cancel the schedule.' }, { status: 500 });
    }
}
