import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import prisma from '@/lib/prisma';
import { PREMIERE_ENABLED, TIERS, formatMoney, isTierId, priceOf } from '@/lib/pricing';
import { expectedPollToken, pollTokensAvailable, safeEqual } from '@/lib/premiumTokens';
import { resolveRazorpayKeys } from '@/lib/razorpayKeys';
import { inferFromPlan, orderFreshness, regionForCurrency, universeSnapshotParams } from '@/lib/razorpayOrders';
import { findSupersededOrderIds } from '@/lib/recovery';

/**
 * GET /api/premium/order/resume?orderId=order_...&rt=<pollToken>
 *
 * Resolves a signed recovery link back to the exact checkout. The token is the
 * same per-order HMAC used by the status poller, so a bare order id cannot be
 * used to enumerate orders. Returns only what the checkout needs — never the
 * buyer's contact string, unlock token, or payment id.
 *
 * A resumed order keeps its original Razorpay amount, so the buyer pays what
 * they saw: order.amount / order.label. Additive fields:
 *   order.label    what this order charges, e.g. '₹50'
 *   order.price    today's full list price for the tier (priceOf)
 *   order.fromPlan the plan an upgrade started from (inferred from the amount)
 *   order.plan     the card's current plan, order.included when it already
 *                  has this tier's plan (do not charge again)
 *   order.repriced the card moved up a plan after this order was made, so
 *                  reopening it would overcharge: start a fresh order instead
 *   order.quote    what a fresh order would charge now { minor, label, currency }
 *   order.snapshotUrl  universe orders only: the /premium link the order was
 *                  made for, as a same-origin relative path with any key
 *                  removed, so the paid universe reopens for the bound name
 *
 * Not resumable → 200 { success:false, code, error } (both clients then show
 * their normal checkout, never "finish my saved checkout"):
 *   code 'superseded'   the buyer already paid for the same letter (a paid
 *                       order for the same buyer email and recipient within 24
 *                       hours, before or after this one): never a second payment
 *   code 'refunded'     the order was paid and refunded
 *   code 'unavailable'  a Premiere order while PREMIERE_ENABLED is off
 */

function notResumable(code, error) {
    return NextResponse.json({ success: false, paid: false, code, error });
}

/** The universe this order was made for, as `/premium?…` (studio parameters only, never a key). */
function relativeSnapshot(value) {
    const q = universeSnapshotParams(value);
    return q ? `/premium?${q}` : null;
}

export async function GET(request) {
    if (!pollTokensAvailable()) {
        return NextResponse.json({ success: false, error: 'Payments are not configured.' }, { status: 503 });
    }
    try {
        // Resume is public (the token is the credential): keep it cheap to
        // hammer-proof. Shares the order limit, keyed apart from creation.
        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_ORDER', `resume:${ipBucket(ip)}`))) {
            return NextResponse.json({ success: false, error: 'Slow down' }, { status: 429 });
        }

        const { searchParams } = new URL(request.url);
        const orderId = String(searchParams.get('orderId') || '').trim();
        const token = String(searchParams.get('rt') || '').trim();

        if (!orderId || orderId.length < 10) {
            return NextResponse.json({ success: false, error: 'Missing order.' }, { status: 400 });
        }

        const expected = expectedPollToken(orderId);
        if (!safeEqual(expected, token)) {
            return NextResponse.json({ success: false, error: 'This recovery link is invalid.' }, { status: 403 });
        }

        const order = await prisma.premiumOrder.findUnique({
            where: { orderId },
            select: {
                orderId: true,
                tier: true,
                pageId: true,
                amount: true,
                currency: true,
                status: true,
                createdAt: true,
                buyerContact: true,
                snapshotUrl: true,
                boundTo: true,
            },
        });

        if (!order) {
            return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
        }

        const tier = isTierId(order.tier) ? order.tier : 'universe';
        const region = regionForCurrency(order.currency);

        if (order.status === 'refunded') {
            return notResumable('refunded', 'This order was refunded. Start a new checkout if you would like it again.');
        }
        if (tier === 'card_premiere' && !PREMIERE_ENABLED && order.status !== 'paid') {
            return notResumable('unavailable', 'Premiere is not available right now.');
        }
        if (tier === 'universe' && order.status !== 'paid') {
            const superseded = await findSupersededOrderIds([{ ...order, tier }]);
            if (superseded.has(order.orderId)) {
                return notResumable('superseded', 'You already paid for this love letter. Open the magic link in your receipt email.');
            }
        }

        let fresh = orderFreshness(tier, order.amount, order.currency, null);
        if (order.pageId && TIERS[tier].plan) {
            const page = await prisma.birthdayPage
                .findUnique({ where: { id: order.pageId }, select: { plan: true, isVip: true, isVipPro: true, isGroup: true } })
                .catch(() => null);
            fresh = orderFreshness(tier, order.amount, order.currency, page);
        }

        return NextResponse.json({
            success: true,
            paid: order.status === 'paid',
            keyId: resolveRazorpayKeys().keyId,
            order: {
                orderId: order.orderId,
                tier,
                pageId: order.pageId || null,
                amount: order.amount,
                currency: order.currency,
                status: order.status,
                createdAt: order.createdAt,
                hasEmail: /@/.test(String(order.buyerContact || '')),
                label: formatMoney(order.amount, order.currency),
                price: priceOf(tier, region),
                fromPlan: inferFromPlan(tier, order.amount, order.currency),
                plan: fresh.plan,
                included: fresh.included,
                repriced: fresh.repriced,
                quote: fresh.quote,
                snapshotUrl: tier === 'universe' ? relativeSnapshot(order.snapshotUrl) : null,
            },
        });
    } catch (error) {
        console.error('Order resume error:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Could not load this checkout.' }, { status: 500 });
    }
}
