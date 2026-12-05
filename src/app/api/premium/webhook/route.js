import { NextResponse, after } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { mergeBuyerContacts, sendReceiptForOrder } from '@/lib/email';
import { afterResponse, queueAlert } from '@/lib/alerts';
import { isTierId, tierFromNotesProduct } from '@/lib/pricing';
import { applyOrderGrant, checkDuplicatePassPayment, checkDuplicateUniversePayment, hasOrderGrant, mintUnlockToken, recordPaidEvent } from '@/lib/grants';
import { cleanRowId } from '@/lib/songs/core';
import { revokeSongOrder } from '@/lib/songs/grant';
import { safeEqual } from '@/lib/premiumTokens';
import { resolveWebhookSecret, testKeysOnProductionSite } from '@/lib/razorpayKeys';
import { boundToFromSnapshot, cleanPageId, inferFromPlan, normalizeBoundTo } from '@/lib/razorpayOrders';

/**
 * POST /api/premium/webhook — Razorpay event webhook (reconciliation).
 *
 * Why this exists: if a payer completes UPI payment but closes the browser
 * before our verify call returns, the order would stay 'created' forever.
 * Razorpay retries this webhook until we acknowledge, closing that gap.
 *
 * Setup: Razorpay Dashboard → Settings → Webhooks → Add endpoint
 *   URL: https://birthday.nirbhay.online/api/premium/webhook
 *   Events: payment.captured, payment.failed, refund.processed
 *   Secret: any random string → set as RAZORPAY_WEBHOOK_SECRET.
 * Without the secret this endpoint acknowledges without acting (200).
 *
 * A storage failure while recording a captured payment (or applying its
 * grant) answers 500 and alerts the owner, so Razorpay retries with backoff:
 * the browser may be gone (UPI app switch), and this is the only path left.
 * Every handler is idempotent (conditional writes, grantedAt), so retries are
 * safe.
 *
 * Birthday Pass ('pass') orders take the same path: the row is marked paid and
 * gets its `pass_<48 hex>` key (mintUnlockToken('pass')); no card is touched
 * (any notes.pageId is ignored) and the receipt email carries the pass link.
 * A full refund of the paying payment marks it 'refunded': the key stops
 * redeeming at once, cards it already raised keep Premiere.
 *
 * A song order ('song') names its Song (the row's songId, else notes.songId):
 * the grant starts the song's first take (lib/songs/grant.js). A full refund of
 * the paying payment takes the song off the card, deletes its files and wipes
 * its text (revokeSongOrder); the response then carries `x-bgen-purge-card`.
 *
 * payment.captured: marks the order paid (the row's amount is Razorpay's
 * payment.amount when the row has to be created), then applyOrderGrant() on
 * the row's pageId (or notes.pageId). Grants only ever raise a card's plan
 * and happen once per order. premium_paid is written once, on the
 * transition to paid (shared rule with /verify). A row rebuilt from the
 * payment's notes is bound to notes.boundTo (universe). A payment whose notes
 * name a product that is not ours, with no local row, is acknowledged and
 * ignored (it is not ours to unlock). A SECOND captured payment on an order
 * that is already paid (a different payment id) changes nothing and alerts.
 *
 * refund.processed: a FULL refund of THE payment that paid the order marks it
 * 'refunded'. The magic link then stops opening (verify only accepts 'paid'
 * rows) and replays can never mark it paid again. A refund of any other
 * payment on the order (a duplicate payment) revokes nothing and alerts.
 * Card plans are not lowered automatically (legacy flags make that
 * ambiguous): the owner gets an alert naming the card. A partial refund only
 * alerts.
 *
 * Test keys on the production site: acknowledged, nothing is recorded (the
 * dev worker shares the live database; /order and /verify refuse there too).
 *
 * When a capture changes a card, the response carries `x-bgen-purge-card`.
 */

/** Flatten to one printable line (control characters removed). */
function oneLine(value, max) {
    if (typeof value !== 'string') return '';
    return value
        .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}

async function onCaptured(payment) {
    const orderId = typeof payment.order_id === 'string' ? payment.order_id : '';
    const paymentId = typeof payment.id === 'string' ? payment.id : '';
    if (!orderId || !paymentId) return {};

    // A lookup failure must surface (→ 500 → Razorpay retries). Treating it as
    // "no row" would try to create one, hit P2002 on the existing row and
    // leave the order unpaid.
    const existing = await prisma.premiumOrder.findUnique({
        where: { orderId },
        select: {
            unlockToken: true,
            status: true,
            pageId: true,
            tier: true,
            buyerContact: true,
            amount: true,
            currency: true,
            paymentId: true,
            boundTo: true,
            snapshotUrl: true,
            songId: true,
        },
    });
    // A refunded order is final (a late or retried capture event must not
    // re-open it).
    if (existing?.status === 'refunded') return {};

    // Razorpay notes carry the tier/page/recipient chosen at checkout. They are
    // the only recovery path when the local order row was never written.
    const noteTier = tierFromNotesProduct(payment?.notes?.product);
    if (!existing && !noteTier) {
        // Not one of our products (another app on the same Razorpay account, a
        // manual payment link): never mint a key or a receipt for it.
        console.warn(`Webhook: payment ${paymentId.slice(0, 40)} on order ${orderId.slice(0, 40)} is not a BirthdayGen product (notes.product=${String(payment?.notes?.product || '').slice(0, 60)}); ignoring.`);
        return {};
    }

    // A second payment on an order that is already paid is a double charge:
    // it unlocks nothing new, so the owner is told to refund it.
    if (existing?.status === 'paid' && existing.paymentId && existing.paymentId !== paymentId) {
        queueAlert({
            title: 'Second payment captured on a paid order',
            message: `Order ${orderId.slice(0, 40)} (${existing.tier || 'universe'}) was already paid by ${String(existing.paymentId).slice(0, 40)}, and payment ${paymentId.slice(0, 40)} (${Number(payment.amount) || 0} ${String(payment.currency || '').toUpperCase()}) was captured on it too. Nothing new was switched on: refund payment ${paymentId.slice(0, 40)}.`,
            level: 'critical',
            key: `second-capture:${paymentId}`,
            throttleMs: 6 * 60 * 60 * 1000,
        });
        return {};
    }

    // Razorpay often reports only a phone (or void@razorpay.com).
    // Keep the buyer-supplied email from checkout when we have one.
    const razorpayContact = [payment.contact, payment.email].filter((v) => v && v !== 'void@razorpay.com').join(' / ') || null;
    const buyerContact = mergeBuyerContacts(existing?.buyerContact, razorpayContact);

    const notePageId = cleanPageId(payment?.notes?.pageId);
    const effectiveTier = isTierId(existing?.tier) ? existing.tier : noteTier || 'universe';
    // A Birthday Pass is the buyer's, never bound to a card.
    const targetPageId = effectiveTier === 'pass' ? null : cleanPageId(existing?.pageId) || notePageId || null;
    // The song a song order paid for: the row's, else the one in the notes.
    const songId = effectiveTier === 'song' ? cleanRowId(existing?.songId) || cleanRowId(payment?.notes?.songId) || null : null;
    // The recipient a universe key is bound to: what the row already has, else
    // the order notes, else the `to` of the snapshot the order was made for.
    const boundTo = effectiveTier === 'universe'
        ? normalizeBoundTo(payment?.notes?.boundTo) || boundToFromSnapshot(existing?.snapshotUrl) || null
        : null;
    const bindBoundTo = existing && !existing.boundTo && boundTo ? boundTo : null;
    const paymentAmount = Number.isFinite(Number(payment.amount)) ? Math.round(Number(payment.amount)) : 0;
    const paymentCurrency = typeof payment.currency === 'string' && payment.currency ? payment.currency.toUpperCase() : 'INR';

    const now = new Date();
    let transitioned = false;

    if (existing) {
        if (existing.status !== 'paid') {
            const res = await prisma.premiumOrder.updateMany({
                where: { orderId, status: { notIn: ['paid', 'refunded'] } },
                data: {
                    paymentId,
                    status: 'paid',
                    paidAt: now,
                    unlockToken: existing.unlockToken || mintUnlockToken(effectiveTier),
                    ...(buyerContact ? { buyerContact } : {}),
                    ...(targetPageId && !existing.pageId ? { pageId: targetPageId } : {}),
                    ...(songId && !existing.songId ? { songId } : {}),
                    ...(bindBoundTo ? { boundTo: bindBoundTo } : {}),
                },
            });
            transitioned = res.count === 1;
        }
        if (!transitioned) {
            // Already paid (verify got there first, or a Razorpay retry). Keep
            // the first paidAt/token; only fill missing details.
            const extra = {
                ...(buyerContact && buyerContact !== existing.buyerContact ? { buyerContact } : {}),
                ...(targetPageId && !existing.pageId ? { pageId: targetPageId } : {}),
                ...(songId && !existing.songId ? { songId } : {}),
            };
            if (Object.keys(extra).length) {
                await prisma.premiumOrder.updateMany({ where: { orderId }, data: extra });
            }
            if (bindBoundTo) {
                await prisma.premiumOrder.updateMany({ where: { orderId, boundTo: null }, data: { boundTo: bindBoundTo } });
            }
            await prisma.premiumOrder.updateMany({
                where: { orderId, status: 'paid', unlockToken: null },
                data: { unlockToken: mintUnlockToken(effectiveTier) },
            });
        }
    } else {
        try {
            await prisma.premiumOrder.create({
                data: {
                    orderId,
                    paymentId,
                    // Razorpay's captured amount is the truth for a row we
                    // never wrote (never 0 from a client guess).
                    amount: paymentAmount,
                    currency: paymentCurrency,
                    status: 'paid',
                    paidAt: now,
                    unlockToken: mintUnlockToken(effectiveTier),
                    tier: effectiveTier,
                    ...(boundTo ? { boundTo } : {}),
                    ...(targetPageId ? { pageId: targetPageId } : {}),
                    ...(songId ? { songId } : {}),
                    ...(buyerContact ? { buyerContact } : {}),
                },
            });
            transitioned = true;
        } catch (err) {
            // P2002: /verify created it concurrently; it owns the transition.
            if (err?.code !== 'P2002') throw err;
        }
    }

    if (transitioned) {
        await recordPaidEvent({
            orderId,
            tier: effectiveTier,
            amount: existing ? existing.amount : paymentAmount,
            currency: existing ? existing.currency : paymentCurrency,
            pageId: targetPageId,
        });
        if (effectiveTier === 'universe') afterResponse(() => checkDuplicateUniversePayment(orderId));
        if (effectiveTier === 'pass') afterResponse(() => checkDuplicatePassPayment(orderId));
    }

    // Receipt after the HTTP response; idempotent with /verify.
    try {
        after(() => sendReceiptForOrder(orderId).catch((err) => {
            console.error('Receipt send failed (webhook):', err?.message || err);
        }));
    } catch (err) {
        console.error('Receipt scheduling failed (webhook):', err?.message || err);
    }

    // Switch the card on (or start the song). Once per order, never a
    // downgrade, never for the universe. A failure is alerted inside applyOrderGrant.
    if (targetPageId && hasOrderGrant(effectiveTier)) {
        const grant = await applyOrderGrant({ orderId, tier: effectiveTier, pageId: targetPageId, songId });
        // A transient grant failure (already alerted inside applyOrderGrant)
        // is retried by Razorpay. A missing card never heals: acknowledge it.
        if (grant?.error && grant.error !== 'page_not_found') {
            const err = new Error(`grant failed: ${grant.error}`);
            err.alerted = true;
            throw err;
        }
        if (grant?.changed) return { purgePageId: targetPageId };
    }
    return {};
}

async function onFailed(payment) {
    const orderId = payment.order_id;
    if (!orderId) return;
    const rawCode = oneLine(payment.error_code || payment.error?.code, 60).toUpperCase();
    const code = /^[A-Z0-9_.:-]+$/.test(rawCode) ? rawCode : 'PAYMENT_FAILED';
    const reason = oneLine(payment.error_description || payment.error?.description, 300) || null;
    const rawMethod = oneLine(payment.method, 40).toLowerCase();
    const method = /^[a-z0-9_-]+$/.test(rawMethod) ? rawMethod : null;
    try {
        // Never downgrade a paid order, even if a late failed event
        // arrives after capture (retries can overlap).
        await prisma.premiumOrder.updateMany({
            where: { orderId, status: { notIn: ['paid', 'refunded'] } },
            data: {
                status: 'failed',
                failureCode: code,
                failureReason: reason,
                failureMethod: method,
                failedAt: new Date(),
            },
        });
    } catch (dbError) {
        // Additive columns may not be deployed yet — keep the
        // webhook acknowledging so Razorpay never retries a storm.
        if (dbError?.code !== 'P2021' && dbError?.code !== 'P2022') throw dbError;
        console.error('Premium failure columns missing:', dbError?.message || dbError);
    }
}

/**
 * refund.processed. Razorpay sends the refund entity and, alongside it, the
 * payment entity (amount, amount_refunded, refund_status). Only a full refund
 * revokes; any refund alerts the owner.
 */
async function onRefunded(payload) {
    // → { purgePageId? }: the card a refunded song came off.
    const refund = payload?.payload?.refund?.entity || {};
    const payment = payload?.payload?.payment?.entity || {};
    const paymentId = typeof refund.payment_id === 'string' && refund.payment_id
        ? refund.payment_id
        : typeof payment.id === 'string' ? payment.id : '';
    const orderIdFromPayment = typeof payment.order_id === 'string' ? payment.order_id : '';
    if (!paymentId && !orderIdFromPayment) return {};

    const row = await prisma.premiumOrder.findFirst({
        where: orderIdFromPayment ? { orderId: orderIdFromPayment } : { paymentId },
        select: { orderId: true, status: true, amount: true, currency: true, tier: true, pageId: true, paymentId: true },
    });
    if (!row) return {};

    const paidMinor = Number.isFinite(Number(payment.amount)) ? Number(payment.amount) : row.amount;
    const refundedMinor = Number.isFinite(Number(payment.amount_refunded))
        ? Number(payment.amount_refunded)
        : Number(refund.amount) || 0;
    const full = payment.refund_status === 'full' || (paidMinor > 0 && refundedMinor >= paidMinor);
    const tier = isTierId(row.tier) ? row.tier : 'universe';
    const orderRef = String(row.orderId).slice(0, 40);
    const alertKey = `refund:${row.orderId}:${String(refund.id || paymentId).slice(0, 60)}`;

    // An order can carry more than one captured payment (a double payment).
    // Refunding the duplicate must not take away what the real payment bought:
    // only a refund of THE payment that paid the order revokes it.
    if (!row.paymentId || !paymentId || row.paymentId !== paymentId) {
        queueAlert({
            title: 'Refund on a payment that is not the order\'s paid one',
            message: `A ${full ? 'full' : 'partial'} refund (${refundedMinor} of ${paidMinor} minor units) was processed for payment ${paymentId ? paymentId.slice(0, 40) : '(unknown)'} on order ${orderRef} (${tier}), but that order was paid by ${row.paymentId ? String(row.paymentId).slice(0, 40) : '(no payment id on record)'}. Nothing was revoked: the order stays ${row.status}. If this refund undid the real purchase, set the order to refunded by hand.`,
            level: 'warning',
            key: alertKey,
            throttleMs: 6 * 60 * 60 * 1000,
        });
        return {};
    }

    if (full && row.status === 'paid') {
        await prisma.premiumOrder.updateMany({
            where: { orderId: row.orderId, status: 'paid' },
            data: { status: 'refunded' },
        });
    }

    // The song comes off the card. Also run for an order already marked
    // refunded: a retry after a failed delete must finish the job (it is idempotent).
    let revoked = null;
    if (full && tier === 'song' && (row.status === 'paid' || row.status === 'refunded')) {
        revoked = await revokeSongOrder({ orderId: row.orderId });
    }

    let what;
    if (tier === 'universe') {
        what = 'The Love Letter magic link no longer opens.';
    } else if (tier === 'pass') {
        // Redemption only accepts 'paid' passes, so the key stops working now.
        // Cards it already raised keep Premiere (a plan is never lowered
        // automatically): lower them by hand if the refund should undo that.
        what = 'The Birthday Pass key no longer redeems. Cards it already raised to Premiere keep that plan (lower them by hand if the refund should undo it).';
    } else if (tier === 'song') {
        what = revoked?.revoked
            ? `The song came off card ${revoked.pageId} and its files and text were deleted.`
            : 'No song was started for this order, so nothing was removed.';
    } else {
        // Name the plan it was an upgrade FROM: a VIP→Premiere refund goes back
        // to VIP, not to free.
        const fromPlan = inferFromPlan(tier, row.amount, row.currency);
        what = `Card ${row.pageId || '(none)'} keeps its ${tier} plan: lower it by hand to ${fromPlan || 'free'} if it should go back.`;
    }
    queueAlert({
        title: full ? 'Order refunded' : 'Order partly refunded',
        message: `Order ${orderRef} (${tier}) was ${full ? 'fully' : 'partly'} refunded (${refundedMinor} of ${paidMinor} minor units). ${full ? what : 'Nothing was revoked.'}`,
        level: 'warning',
        key: alertKey,
    });
    return revoked?.revoked ? { purgePageId: revoked.pageId } : {};
}

export async function POST(request) {
    const secret = resolveWebhookSecret();
    let payload = null;
    try {
        // HMAC over the RAW body, exactly as Razorpay signed it.
        const raw = await request.text();
        if (!secret) return NextResponse.json({ ok: true, mode: 'unconfigured' });

        const signature = request.headers.get('x-razorpay-signature') || '';
        const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex');
        if (!safeEqual(expected, signature)) {
            return NextResponse.json({ ok: false }, { status: 401 });
        }

        payload = JSON.parse(raw);
    } catch {
        return NextResponse.json({ ok: false }, { status: 400 });
    }

    // A build serving the live site with rzp_test_ keys shares the live
    // database: it must never record a payment (acknowledged so Razorpay does
    // not retry; /order and /verify refuse there as well).
    if (testKeysOnProductionSite()) {
        return NextResponse.json({ ok: true, mode: 'test_keys_on_production' });
    }

    const event = payload?.event;
    const payment = payload?.payload?.payment?.entity || {};
    let purgePageId = null;
    try {
        if (event === 'payment.captured') purgePageId = (await onCaptured(payment)).purgePageId || null;
        if (event === 'payment.failed') await onFailed(payment);
        if (event === 'refund.processed') purgePageId = (await onRefunded(payload)).purgePageId || null;
    } catch (dbError) {
        // Not acknowledged: Razorpay retries with backoff (every handler is
        // idempotent). A captured payment that is never recorded means
        // someone paid and got nothing, so the owner hears about it now.
        console.error(`Premium webhook ${event} failed:`, dbError?.message || dbError);
        if (event === 'payment.captured' && !dbError?.alerted) {
            queueAlert({
                title: 'Webhook could not record a captured payment',
                message: `Order ${String(payment?.order_id || 'unknown').slice(0, 40)} (payment ${String(payment?.id || '').slice(0, 40)}): ${String(dbError?.message || dbError).slice(0, 300)}. Razorpay will retry; if it keeps failing, check the card and the order in the dashboard.`,
                level: 'critical',
                key: `webhook-failed:${payment?.id || payment?.order_id || 'unknown'}`,
            });
        }
        return NextResponse.json({ ok: false }, { status: 500 });
    }
    return NextResponse.json({ ok: true }, purgePageId ? { headers: { 'x-bgen-purge-card': purgePageId } } : undefined);
}
