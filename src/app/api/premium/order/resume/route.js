import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { TIERS, formatMoney, isTierId, priceOf } from '@/lib/pricing';
import { expectedPollToken, pollTokensAvailable, safeEqual } from '@/lib/premiumTokens';
import { resolveRazorpayKeys } from '@/lib/razorpayKeys';
import { inferFromPlan, orderFreshness, regionForCurrency } from '@/lib/razorpayOrders';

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
 */

/** The universe this order was made for, as `/premium?…` (never a key). */
function relativeSnapshot(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
        const u = new URL(value.trim(), 'https://birthdaygen.local');
        if (u.pathname !== '/premium') return null;
        for (const k of ['key', 'gift', 'resume', 'rt', 'fresh']) u.searchParams.delete(k);
        if (!u.searchParams.get('to')) return null;
        return `/premium?${u.searchParams.toString()}`;
    } catch {
        return null;
    }
}
export async function GET(request) {
    if (!pollTokensAvailable()) {
        return NextResponse.json({ success: false, error: 'Payments are not configured.' }, { status: 503 });
    }
    try {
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
            },
        });

        if (!order) {
            return NextResponse.json({ success: false, error: 'Order not found.' }, { status: 404 });
        }

        const tier = isTierId(order.tier) ? order.tier : 'universe';
        const region = regionForCurrency(order.currency);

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
