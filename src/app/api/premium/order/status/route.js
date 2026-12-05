import { NextResponse, after } from 'next/server';
import prisma from '@/lib/prisma';
import { expectedPollToken, pollTokensAvailable, safeEqual } from '@/lib/premiumTokens';
import { sendReceiptForOrder } from '@/lib/email';
import { isTierId } from '@/lib/pricing';
import { getPlan } from '@/lib/entitlements';
import { applyOrderGrant, hasOrderGrant, mintUnlockToken } from '@/lib/grants';

/**
 * GET /api/premium/order/status?orderId=order_...&token=<pollToken>
 *
 * Lightweight poller for UPI recovery: returns { paid, unlockKey, pageId,
 * tier, plan } once the webhook (or verify) has marked the order paid, or
 * { paid: false, tier, plan } otherwise. `plan` is the card's CURRENT plan,
 * so a client waiting after verify said grantFailed can poll until it rises.
 *
 * Why this exists: on mobile, UPI payments require switching to another app
 * (PhonePe / GPay / Paytm) to enter the PIN. Mobile browsers frequently kill
 * the background tab, so the Razorpay JS callback never fires. This endpoint
 * lets the client poll until the server-side webhook confirms the payment.
 *
 * A Birthday Pass ('pass') has no card to switch on: the poll simply returns
 * its `pass_…` unlockKey once the order is paid (the receipt email, which
 * carries the pass link, is sent here too if no trigger has claimed it).
 *
 * A song order ('song') is healed the same way: the poll starts the song's
 * first take when the grant has not landed (lib/songs/grant.js), and the
 * response names the `songId`.
 *
 * The unlockKey is a bearer credential, so the poller requires the per-order
 * `pollToken` issued with the order (HMAC of the order id, same derivation as
 * /api/premium/order). An order id alone is not enough to fetch it.
 *
 * Self-healing: a paid card order whose grant has not landed yet
 * (grantedAt null) is granted here, idempotently. That grant happens on a GET,
 * which worker.js never purges the card cache for, so the response carries
 * `x-bgen-purge-card: <pageId>` and the worker purges that card (and strips
 * the header).
 */

const ORDER_SELECT = { status: true, unlockToken: true, pageId: true, receiptSentAt: true, tier: true, grantedAt: true, songId: true };

async function currentPlan(pageId) {
    if (!pageId) return null;
    const page = await prisma.birthdayPage
        .findUnique({ where: { id: pageId }, select: { plan: true, isVip: true, isVipPro: true, isGroup: true } })
        .catch(() => null);
    return page ? getPlan(page) : null;
}

export async function GET(request) {
    if (!pollTokensAvailable()) {
        return NextResponse.json({ paid: false, error: 'Payments are not configured.' }, { status: 503 });
    }
    try {
        const { searchParams } = new URL(request.url);
        const orderId = searchParams.get('orderId');
        const token = searchParams.get('token') || '';
        if (!orderId || typeof orderId !== 'string' || orderId.length < 10) {
            return NextResponse.json({ paid: false });
        }

        const expected = expectedPollToken(orderId);
        if (!safeEqual(expected, token)) {
            return NextResponse.json({ paid: false, error: 'Invalid poll token' }, { status: 403 });
        }

        let row = await prisma.premiumOrder.findUnique({
            where: { orderId },
            select: ORDER_SELECT,
        });
        const tier = row ? (isTierId(row.tier) ? row.tier : 'universe') : null;

        // A paid order always has its key (minted in the write that marks it
        // paid). Should one ever be missing, mint it here (conditionally, so a
        // racing verify/webhook mint wins and nobody overwrites it) instead of
        // leaving the buyer polling "not paid" forever.
        if (row?.status === 'paid' && !row.unlockToken) {
            await prisma.premiumOrder.updateMany({
                where: { orderId, status: 'paid', unlockToken: null },
                data: { unlockToken: mintUnlockToken(tier) },
            });
            row = await prisma.premiumOrder.findUnique({
                where: { orderId },
                select: ORDER_SELECT,
            });
        }

        if (row?.status === 'paid' && row.unlockToken) {
            // UPI recovery path: the webhook may have marked this paid after
            // the browser was killed. Send the receipt here too, but only if
            // no trigger has claimed it yet.
            if (!row.receiptSentAt) {
                try {
                    after(() => sendReceiptForOrder(orderId).catch((err) => {
                        console.error('Receipt send failed (poll):', err?.message || err);
                    }));
                } catch (err) {
                    console.error('Receipt scheduling failed (poll):', err?.message || err);
                }
            }

            let plan = null;
            let healedCardId = null;
            if (row.pageId && !row.grantedAt && hasOrderGrant(tier)) {
                const grant = await applyOrderGrant({ orderId, tier, pageId: row.pageId, songId: row.songId });
                plan = grant.plan ?? null;
                if (grant.changed) healedCardId = row.pageId;
            }
            if (!plan) plan = await currentPlan(row.pageId);

            const res = NextResponse.json({
                paid: true,
                unlockKey: row.unlockToken,
                pageId: row.pageId || null,
                tier,
                plan,
                ...(tier === 'song' && row.songId ? { songId: row.songId } : {}),
            });
            if (healedCardId) res.headers.set('x-bgen-purge-card', healedCardId);
            return res;
        }

        return NextResponse.json({
            paid: false,
            tier,
            plan: row?.pageId ? await currentPlan(row.pageId) : null,
        });
    } catch (e) {
        console.error('Order status poll error:', e?.message || e);
        return NextResponse.json({ paid: false });
    }
}
