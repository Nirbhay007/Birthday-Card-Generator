import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import prisma from '@/lib/prisma';
import { sendEmailAlert } from '@/lib/alerts';
import { PLAN_RANK, TIERS, isTierId, serverAmount } from '@/lib/pricing';
import { getPlan } from '@/lib/entitlements';
import { pollTokenFor } from '@/lib/premiumTokens';
import { resolveRazorpayKeys } from '@/lib/razorpayKeys';
import { cleanPageId, createRazorpayOrder, normalizeBoundTo } from '@/lib/razorpayOrders';

/**
 * POST /api/premium/order
 *   { region: 'IN'|'INTL', tier: 'card_vip'|'card_premiere'|'group_card'|'universe',
 *     pageId?, snapshotUrl?, buyerContact?, boundTo? }
 *
 * Creates a Razorpay order server-side. The amount is decided HERE, from
 * src/lib/pricing.js and the card's current plan in the database ("you only
 * pay the difference"). The client never decides the amount.
 *
 * 200 { success, orderId, amount, currency, keyId, pollToken, tier, fromPlan }
 *     amount is the charged minor units (the difference for an upgrade)
 * 400 { success:false, code:'already_included', error }   card already has this plan or higher
 * 400 { success:false, error }                             premiere/group without a pageId
 * 404 { success:false, error:'Card not found' }            unknown pageId
 * 503 { success:false, testMode:true, error }              keys missing (checked before the body)
 */

const REQUIRES_PAGE_COPY = {
    group_card: 'Create the card first, then turn it into a group card.',
    card_premiere: 'Create the card first, then upgrade it.',
};

// Best-effort per-IP throttle (mirrors the other counter routes).
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 20;
const hits = new Map();

function throttled(ip) {
    const now = Date.now();
    const arr = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
    arr.push(now);
    hits.set(ip, arr);
    if (hits.size > 5000) hits.delete(hits.keys().next().value);
    return arr.length > MAX_PER_WINDOW;
}

/**
 * Buyer-supplied receipt contact (email and/or phone). Optional, never shown
 * on the card, and only used for support recovery. Control characters are
 * stripped so the value can never forge a second line in an admin view.
 */
function cleanBuyerContact(value) {
    if (typeof value !== 'string') return null;
    const clean = value
        .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 200);
    return clean || null;
}

export async function POST(request) {
    const { keyId, secret } = resolveRazorpayKeys();
    if (!keyId || !secret) {
        // In production this means every checkout is broken. Tell the owner
        // (alerts are throttled to one per 10 minutes per title).
        if (process.env.NODE_ENV === 'production') {
            sendEmailAlert({
                title: 'Checkout is offline: Razorpay keys missing',
                message: 'POST /api/premium/order answered 503 testMode because RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set. No one can pay until they are.',
                level: 'critical',
            }).catch(() => { });
        }
        return NextResponse.json(
            { success: false, testMode: true, error: 'Live payments are not connected yet (missing RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).' },
            { status: 503 }
        );
    }

    try {
        const body = await request.json().catch(() => ({}));
        const region = body?.region === 'INTL' ? 'INTL' : 'IN';
        const tier = isTierId(body?.tier) ? body.tier : 'universe';
        const pageId = cleanPageId(body?.pageId);
        const snapshotUrl = typeof body?.snapshotUrl === 'string' && body.snapshotUrl.trim() ? body.snapshotUrl.trim().slice(0, 2000) : null;
        const buyerContact = cleanBuyerContact(body?.buyerContact);
        // Universe magic links are bound to the recipient they were bought for.
        const boundTo = tier === 'universe' ? normalizeBoundTo(body?.boundTo) : null;
        const cardTier = !!TIERS[tier].plan;

        // Premiere and group upgrades are always attached to an existing card.
        // card_vip without a pageId stays allowed (legacy flow).
        if (TIERS[tier].requiresPage && !pageId) {
            return NextResponse.json(
                { success: false, error: REQUIRES_PAGE_COPY[tier] || 'Create the card first, then upgrade it.' },
                { status: 400 }
            );
        }

        const ip = getClientIp(request);
        if (ip && throttled(ip)) {
            return NextResponse.json({ success: false, error: 'Slow down' }, { status: 429 });
        }

        // Price: the full tier price, or the difference from the card's
        // current plan (same region on both sides).
        let fromPlan = null;
        let quote;
        if (cardTier && pageId) {
            const page = await prisma.birthdayPage.findUnique({
                where: { id: pageId },
                select: { plan: true, isVip: true, isVipPro: true, isGroup: true },
            });
            if (!page) {
                return NextResponse.json({ success: false, error: 'Card not found' }, { status: 404 });
            }
            const currentPlan = getPlan(page);
            quote = serverAmount(tier, region, currentPlan);
            if (quote.included) {
                return NextResponse.json(
                    { success: false, code: 'already_included', error: 'Already included in this card’s plan.' },
                    { status: 400 }
                );
            }
            fromPlan = PLAN_RANK[currentPlan] > 0 ? currentPlan : null;
        } else {
            quote = serverAmount(tier, region);
        }
        const { amount, currency } = quote;

        const order = await createRazorpayOrder({
            keyId,
            secret,
            payload: {
                amount,
                currency,
                receipt: `prem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
                notes: {
                    product: TIERS[tier].notesProduct,
                    region,
                    ...(pageId ? { pageId } : {}),
                    ...(fromPlan ? { fromPlan } : {}),
                },
            },
        });

        // Best-effort receipt (never blocks checkout if the table is missing).
        // The amount stored is what Razorpay will charge: the difference for
        // an upgrade. pageId binds the grant to this card (verify ignores any
        // other pageId the client sends later).
        try {
            await prisma.premiumOrder.create({
                data: {
                    orderId: order.id,
                    amount,
                    currency,
                    status: 'created',
                    pageId,
                    tier,
                    snapshotUrl,
                    buyerContact,
                    ...(boundTo ? { boundTo } : {}),
                },
            });
        } catch (dbError) {
            console.error('PremiumOrder create failed (pending migration?):', dbError?.message || dbError);
        }

        return NextResponse.json({
            success: true,
            orderId: order.id,
            amount,
            currency,
            keyId,
            pollToken: pollTokenFor(order.id, secret),
            tier,
            fromPlan,
        });
    } catch (error) {
        const desc = error?.error?.description || error?.message || String(error);
        const status = error?.statusCode || error?.error?.code || 'unknown';
        const code = error?.code || error?.error?.code || 'none';
        console.error(`Premium order error (status=${status}, code=${code}): ${desc}`);
        // 401 from Razorpay = our key/secret pair is wrong (test/live mixed,
        // typo, or pasted with whitespace). Say so plainly — generic 502s
        // waste everyone's evening.
        if (status === 401 || /authentication|unauthori[sz]ed/i.test(String(desc))) {
            sendEmailAlert({
                title: 'Razorpay rejected our API keys',
                message: `POST /api/premium/order got ${status} from Razorpay: ${String(desc).slice(0, 200)}. Check that RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are a matching live pair.`,
                level: 'critical',
            }).catch(() => { });
            return NextResponse.json(
                { success: false, error: 'Payment gateway rejected our keys. The owner has been notified — please try again in a bit.' },
                { status: 502 }
            );
        }
        if (/currency.*not.*supported|international/i.test(String(desc))) {
            return NextResponse.json(
                { success: false, error: 'International card payments are currently undergoing routine verification with the bank (1 day). Please check back soon!' },
                { status: 502 }
            );
        }
        return NextResponse.json({ success: false, error: 'Could not start checkout. Please try again.' }, { status: 502 });
    }
}
