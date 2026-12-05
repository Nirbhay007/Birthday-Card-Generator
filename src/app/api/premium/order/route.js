import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import prisma from '@/lib/prisma';
import { queueAlert } from '@/lib/alerts';
import { parseBuyerEmail } from '@/lib/email';
import { PLAN_RANK, PREMIERE_ENABLED, TIERS, isTierId, serverAmount } from '@/lib/pricing';
import { getPlan } from '@/lib/entitlements';
import { pollTokenFor } from '@/lib/premiumTokens';
import { prepareSongOrder } from '@/lib/songs/grant';
import { TEST_KEYS_ON_PRODUCTION_ERROR, resolveRazorpayKeys, testKeysOnProductionSite } from '@/lib/razorpayKeys';
import {
    SNAPSHOT_MAX,
    boundToFromSnapshot,
    cleanBuyerContact,
    cleanPageId,
    cleanUniverseSnapshot,
    createRazorpayOrder,
    normalizeBoundTo,
    snapshotHosts,
} from '@/lib/razorpayOrders';

/**
 * POST /api/premium/order
 *   { region: 'IN'|'INTL', tier: 'card_vip'|'card_premiere'|'group_card'|'universe'|'pass'|'song',
 *     pageId?, snapshotUrl?, buyerContact?, boundTo?, songId? }
 *
 * Creates a Razorpay order server-side. The amount is decided HERE, from
 * src/lib/pricing.js and the card's current plan in the database ("you only
 * pay the difference"). The client never decides the amount.
 *
 * The universe needs boundTo (the recipient the magic link is bound to):
 * without it the key would open every universe. It also travels in the
 * Razorpay order notes, so a row rebuilt from Razorpay (webhook, verify) can
 * bind the key too. snapshotUrl is kept only for the universe and only as a
 * /premium link on this site.
 *
 * The Birthday Pass ('pass') is a standalone product like the universe: no
 * card, no recipient, so pageId / snapshotUrl / boundTo are ignored for it.
 * Its key is the product, and the receipt email is how the buyer gets the link
 * on every device, so a valid buyer email is required for it.
 *
 * "Their song" ('song') is an add-on for one card on any plan, at its full price
 * (never a difference). The order names a Song (`songId`): the caller must be
 * the card's owner (header `x-edit-token`), the song must be a draft with
 * lyrics and the consent recorded, and the card is always the song's own (a
 * client pageId is ignored). songId travels in the order notes and on the
 * PremiumOrder row; paying starts the first take. buyerContact is optional
 * (the receipt and "ready" emails only go out when it holds an email).
 *
 * 200 { success, orderId, amount, currency, keyId, pollToken, tier, fromPlan }
 *     amount is the charged minor units (the difference for an upgrade)
 * 400 { success:false, code:'already_included', error }   card already has this plan or higher
 * 400 { success:false, error }                             premiere/group without a pageId
 * 400 { success:false, code:'unavailable', error }         Premiere while PREMIERE_ENABLED is false
 * 400 { success:false, code:'unknown_tier', error }        a tier id we do not sell
 * 400 { success:false, code:'name_required', error }       universe without a recipient name
 * 400 { success:false, code:'email_required', error }      pass without a valid buyer email
 * 400 { success:false, code:'invalid_snapshot', error }    universe snapshotUrl that is not a /premium link here
 * 400 { success:false, code:'snapshot_too_long', error }   snapshotUrl over SNAPSHOT_MAX (32000)
 * 429 { success:false, code:'too_many_orders', error }     10+ orders in 24h for one buyer email
 * 429 { success:false, error:'Slow down' }                 per-IP limit (RL_ORDER)
 * 403 { success:false, code:'test_keys_on_production', error }
 *     a deployed build serving the live site with rzp_test_ keys (the dev
 *     worker shares the production database): nothing may be sold there
 * 400 { success:false, code:'unavailable', error }         song while SONGS_LIVE is off
 * 400 { success:false, code:'song_not_ready'|'already_paid', error }  song without lyrics/consent, or already paid
 * 403 { success:false, code:'not_owner', error }           song: the edit token is missing or wrong
 * 404 { success:false, error:'Card not found' }            unknown pageId (song: code 'not_found')
 * 503 { success:false, code:'fully_booked'|'songs_paused', error }  song limits reached / paused
 * 503 { success:false, testMode:true, error }              keys missing (checked before the body)
 * 503 { success:false, retry:true, error }                 the card lookup failed (database)
 */

const REQUIRES_PAGE_COPY = {
    group_card: 'Create the card first, then turn it into a group card.',
    card_premiere: 'Create the card first, then upgrade it.',
};

// One buyer email may open this many orders per rolling day. Reopening a
// pending order does not count (it makes none), so a real buyer never nears it.
const MAX_ORDERS_PER_EMAIL_PER_DAY = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

export async function POST(request) {
    const { keyId, secret } = resolveRazorpayKeys();
    if (!keyId || !secret) {
        // In production this means every checkout is broken. Tell the owner
        // (alerts are throttled to one per 10 minutes per title).
        if (process.env.NODE_ENV === 'production') {
            queueAlert({
                title: 'Checkout is offline: Razorpay keys missing',
                message: 'POST /api/premium/order answered 503 testMode because RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not set. No one can pay until they are.',
                level: 'critical',
            });
        }
        return NextResponse.json(
            { success: false, testMode: true, error: 'Live payments are not connected yet (missing RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET).' },
            { status: 503 }
        );
    }
    if (testKeysOnProductionSite()) {
        return NextResponse.json(
            { success: false, code: 'test_keys_on_production', error: TEST_KEYS_ON_PRODUCTION_ERROR },
            { status: 403 }
        );
    }

    try {
        // Per-visitor limit (Workers Rate Limiting binding; Map in local dev).
        // Before any work: every accepted request can cost a Razorpay call.
        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_ORDER', `order:${ipBucket(ip)}`))) {
            return NextResponse.json({ success: false, error: 'Slow down' }, { status: 429 });
        }

        const body = await request.json().catch(() => ({}));
        const region = body?.region === 'INTL' ? 'INTL' : 'IN';
        // No tier means the universe (the original single product); a tier we
        // do not sell is an error, never silently the universe.
        const rawTier = body?.tier;
        if (rawTier !== undefined && rawTier !== null && rawTier !== '' && !isTierId(rawTier)) {
            return NextResponse.json(
                { success: false, code: 'unknown_tier', error: 'That plan is not available.' },
                { status: 400 }
            );
        }
        const tier = isTierId(rawTier) ? rawTier : 'universe';
        // A song is sold only when songs are on, and only to the owner of the
        // card it belongs to (checked before any Razorpay call).
        let songOrder = null;
        if (tier === 'song') {
            const prepared = await prepareSongOrder({ request, body });
            if (!prepared.ok) return prepared.response;
            songOrder = prepared;
        }
        // A pass belongs to the buyer, not to a card: never bind one to a page.
        // A song's card is the song's own, whatever the client sent.
        const pageId = tier === 'pass' ? null : songOrder ? songOrder.pageId : cleanPageId(body?.pageId);
        const rawSnapshot = tier === 'universe' && typeof body?.snapshotUrl === 'string' && body.snapshotUrl.trim()
            ? body.snapshotUrl.trim()
            : null;
        // The snapshot becomes the paid magic link: store it whole or not at
        // all (never cut inside a parameter).
        if (rawSnapshot && rawSnapshot.length > SNAPSHOT_MAX) {
            return NextResponse.json(
                { success: false, code: 'snapshot_too_long', error: 'This universe is too long to save. Shorten the letter or remove a few photos, then try again.' },
                { status: 400 }
            );
        }
        // Universe links are bound to the recipient they were bought for. An
        // unbound key would open every universe, so a name is required.
        const boundTo = tier === 'universe' ? normalizeBoundTo(body?.boundTo) : null;
        if (tier === 'universe' && !boundTo) {
            return NextResponse.json(
                { success: false, code: 'name_required', error: 'Add their name first. The private link is made just for them.' },
                { status: 400 }
            );
        }
        let snapshotUrl = null;
        if (rawSnapshot) {
            const safe = cleanUniverseSnapshot(rawSnapshot, { allowedHosts: snapshotHosts(request) });
            if (!safe) {
                return NextResponse.json(
                    { success: false, code: 'invalid_snapshot', error: 'Could not save this universe. Reload the page and try again.' },
                    { status: 400 }
                );
            }
            // A snapshot for another recipient would put a link in the receipt
            // that the key cannot open: keep none, the receipt names boundTo.
            snapshotUrl = boundToFromSnapshot(safe) === boundTo ? safe : null;
        }
        const buyerContact = cleanBuyerContact(body?.buyerContact);
        const cardTier = !!TIERS[tier].plan;

        // The pass link travels by email (and a pass has no card to find it
        // from): without an address a lost tab would mean a lost pass.
        if (tier === 'pass' && !parseBuyerEmail(buyerContact || '')) {
            return NextResponse.json(
                { success: false, code: 'email_required', error: 'Add your email first. We send your pass link there, so it works on any phone.' },
                { status: 400 }
            );
        }

        // QA guardrail (pricing.js): with Premiere switched off nothing sells it.
        if (tier === 'card_premiere' && !PREMIERE_ENABLED) {
            return NextResponse.json(
                { success: false, code: 'unavailable', error: 'Premiere is not available right now.' },
                { status: 400 }
            );
        }

        // Premiere and group upgrades are always attached to an existing card.
        // card_vip without a pageId stays allowed (legacy flow).
        if (TIERS[tier].requiresPage && !pageId) {
            return NextResponse.json(
                { success: false, error: REQUIRES_PAGE_COPY[tier] || 'Create the card first, then upgrade it.' },
                { status: 400 }
            );
        }

        // Cap per buyer email: the contact becomes a recovery-email address, and
        // anyone can type anyone's email. A failed count never blocks checkout.
        const buyerEmail = parseBuyerEmail(buyerContact || '');
        if (buyerEmail) {
            try {
                const recent = await prisma.premiumOrder.count({
                    where: {
                        buyerContact: { contains: buyerEmail, mode: 'insensitive' },
                        createdAt: { gte: new Date(Date.now() - DAY_MS) },
                    },
                });
                if (recent >= MAX_ORDERS_PER_EMAIL_PER_DAY) {
                    return NextResponse.json(
                        { success: false, code: 'too_many_orders', error: 'Too many checkouts for this email today. Finish the one you have open, or try again tomorrow.' },
                        { status: 429 }
                    );
                }
            } catch (countError) {
                console.error('Premium order email cap check failed:', countError?.message || countError);
            }
        }

        // Price: the full tier price, or the difference from the card's
        // current plan (same region on both sides).
        let fromPlan = null;
        let quote;
        if (cardTier && pageId) {
            let page;
            try {
                page = await prisma.birthdayPage.findUnique({
                    where: { id: pageId },
                    select: { plan: true, isVip: true, isVipPro: true, isGroup: true },
                });
            } catch (dbError) {
                // A database failure is not a gateway failure: never blame the
                // Razorpay keys for it (see the catch below).
                console.error('Premium order card lookup failed:', dbError?.message || dbError);
                queueAlert({
                    title: 'Checkout could not read the card',
                    message: `POST /api/premium/order could not load card ${pageId}: ${String(dbError?.message || dbError).slice(0, 200)}. Card upgrades fail until the database answers.`,
                    level: 'critical',
                });
                return NextResponse.json(
                    { success: false, retry: true, error: 'Checkout is busy right now. Please try again in a moment. No money moved.' },
                    { status: 503 }
                );
            }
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
                    ...(songOrder ? { songId: songOrder.song.id } : {}),
                    ...(fromPlan ? { fromPlan } : {}),
                    // Lets a row rebuilt from Razorpay (webhook, verify) bind
                    // the magic link to the recipient. Max 60 chars.
                    ...(boundTo ? { boundTo } : {}),
                },
            },
        }).catch((err) => {
            // Only errors raised by the Orders API call may be read as a key
            // or currency problem in the catch below.
            if (err && typeof err === 'object') err.fromRazorpay = true;
            throw err;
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
                    ...(songOrder ? { songId: songOrder.song.id } : {}),
                },
            });
        } catch (dbError) {
            console.error('PremiumOrder create failed (pending migration?):', dbError?.message || dbError);
            // Checkout still opens (Razorpay's notes carry tier, card and
            // recipient, so /verify and the webhook can rebuild the row), but a
            // missing row also means no recovery email and no poll status.
            queueAlert({
                title: 'Order created at Razorpay but not saved',
                message: `Order ${String(order.id).slice(0, 40)} (${tier}) could not be written to PremiumOrder: ${String(dbError?.message || dbError).slice(0, 200)}. The payment can still be reconciled from the Razorpay notes.`,
                level: 'warning',
                key: `order-row-failed:${order.id}`,
            });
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
        const fromRazorpay = !!error?.fromRazorpay;
        if (fromRazorpay && (status === 401 || /authentication|unauthori[sz]ed/i.test(String(desc)))) {
            queueAlert({
                title: 'Razorpay rejected our API keys',
                message: `POST /api/premium/order got ${status} from Razorpay: ${String(desc).slice(0, 200)}. Check that RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET are a matching live pair.`,
                level: 'critical',
            });
            return NextResponse.json(
                { success: false, error: 'Payment gateway rejected our keys. The owner has been notified — please try again in a bit.' },
                { status: 502 }
            );
        }
        if (fromRazorpay && /currency.*not.*supported|international/i.test(String(desc))) {
            return NextResponse.json(
                { success: false, error: 'International card payments are currently undergoing routine verification with the bank (1 day). Please check back soon!' },
                { status: 502 }
            );
        }
        return NextResponse.json({ success: false, error: 'Could not start checkout. Please try again.' }, { status: 502 });
    }
}
