import { NextResponse, after } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { mergeBuyerContacts, sendReceiptForOrder } from '@/lib/email';
import { sendEmailAlert } from '@/lib/alerts';
import { grantsFor, isTierId, tierFromNotesProduct } from '@/lib/pricing';
import { applyOrderGrant } from '@/lib/grants';
import { safeEqual } from '@/lib/premiumTokens';
import { resolveWebhookSecret } from '@/lib/razorpayKeys';
import { cleanPageId } from '@/lib/razorpayOrders';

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
 * payment.captured: marks the order paid (the row's amount is Razorpay's
 * payment.amount when the row has to be created), then applyOrderGrant() on
 * the row's pageId (or notes.pageId). Grants only ever raise a card's plan
 * and happen once per order. premium_paid is written once, on the
 * transition to paid (shared rule with /verify).
 *
 * refund.processed: a FULL refund marks the order 'refunded'. The magic link
 * then stops opening (verify only accepts 'paid' rows) and replays can never
 * mark it paid again. Card plans are not lowered automatically (legacy flags
 * make that ambiguous): the owner gets an alert naming the card. A partial
 * refund only alerts.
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

function mintUnlockToken() {
    return `unlock_${crypto.randomBytes(24).toString('hex')}`;
}

async function recordPaidEvent({ orderId, amount, currency, pageId }) {
    try {
        const rupees = currency === 'INR' && amount ? Math.round(amount / 100) : null;
        await prisma.supportEvent.create({
            data: {
                event: 'premium_paid',
                amount: rupees,
                path: pageId ? `/b/${pageId}` : `/premium (order ${String(orderId).slice(0, 24)})`,
            },
        });
    } catch { }
}

async function onCaptured(payment) {
    const orderId = typeof payment.order_id === 'string' ? payment.order_id : '';
    const paymentId = typeof payment.id === 'string' ? payment.id : '';
    if (!orderId || !paymentId) return;

    // A lookup failure must surface (→ 500 → Razorpay retries). Treating it as
    // "no row" would try to create one, hit P2002 on the existing row and
    // leave the order unpaid.
    const existing = await prisma.premiumOrder.findUnique({
        where: { orderId },
        select: { unlockToken: true, status: true, pageId: true, tier: true, buyerContact: true, amount: true, currency: true },
    });
    // A refunded order is final (a late or retried capture event must not
    // re-open it).
    if (existing?.status === 'refunded') return;

    // Razorpay often reports only a phone (or void@razorpay.com).
    // Keep the buyer-supplied email from checkout when we have one.
    const razorpayContact = [payment.contact, payment.email].filter((v) => v && v !== 'void@razorpay.com').join(' / ') || null;
    const buyerContact = mergeBuyerContacts(existing?.buyerContact, razorpayContact);

    // Razorpay notes carry the tier/page chosen at checkout. They are the
    // only recovery path when the local order row was never written.
    const notePageId = cleanPageId(payment?.notes?.pageId);
    const noteTier = tierFromNotesProduct(payment?.notes?.product);
    const effectiveTier = isTierId(existing?.tier) ? existing.tier : noteTier || 'universe';
    const targetPageId = cleanPageId(existing?.pageId) || notePageId || null;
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
                    unlockToken: existing.unlockToken || mintUnlockToken(),
                    ...(buyerContact ? { buyerContact } : {}),
                    ...(targetPageId && !existing.pageId ? { pageId: targetPageId } : {}),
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
            };
            if (Object.keys(extra).length) {
                await prisma.premiumOrder.updateMany({ where: { orderId }, data: extra });
            }
            await prisma.premiumOrder.updateMany({
                where: { orderId, status: 'paid', unlockToken: null },
                data: { unlockToken: mintUnlockToken() },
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
                    unlockToken: mintUnlockToken(),
                    tier: effectiveTier,
                    ...(targetPageId ? { pageId: targetPageId } : {}),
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
            amount: existing ? existing.amount : paymentAmount,
            currency: existing ? existing.currency : paymentCurrency,
            pageId: targetPageId,
        });
    }

    // Receipt after the HTTP response; idempotent with /verify.
    try {
        after(() => sendReceiptForOrder(orderId).catch((err) => {
            console.error('Receipt send failed (webhook):', err?.message || err);
        }));
    } catch (err) {
        console.error('Receipt scheduling failed (webhook):', err?.message || err);
    }

    // Switch the card on. Once per order, never a downgrade, never for the
    // universe. A failure is alerted inside applyOrderGrant.
    if (targetPageId && grantsFor(effectiveTier)) {
        const grant = await applyOrderGrant({ orderId, tier: effectiveTier, pageId: targetPageId });
        // A transient grant failure (already alerted inside applyOrderGrant)
        // is retried by Razorpay. A missing card never heals: acknowledge it.
        if (grant?.error && grant.error !== 'page_not_found') {
            const err = new Error(`grant failed: ${grant.error}`);
            err.alerted = true;
            throw err;
        }
    }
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
    const refund = payload?.payload?.refund?.entity || {};
    const payment = payload?.payload?.payment?.entity || {};
    const paymentId = typeof refund.payment_id === 'string' && refund.payment_id
        ? refund.payment_id
        : typeof payment.id === 'string' ? payment.id : '';
    const orderIdFromPayment = typeof payment.order_id === 'string' ? payment.order_id : '';
    if (!paymentId && !orderIdFromPayment) return;

    const row = await prisma.premiumOrder.findFirst({
        where: orderIdFromPayment ? { orderId: orderIdFromPayment } : { paymentId },
        select: { orderId: true, status: true, amount: true, tier: true, pageId: true },
    });
    if (!row) return;

    const paidMinor = Number.isFinite(Number(payment.amount)) ? Number(payment.amount) : row.amount;
    const refundedMinor = Number.isFinite(Number(payment.amount_refunded))
        ? Number(payment.amount_refunded)
        : Number(refund.amount) || 0;
    const full = payment.refund_status === 'full' || (paidMinor > 0 && refundedMinor >= paidMinor);

    if (full && row.status === 'paid') {
        await prisma.premiumOrder.updateMany({
            where: { orderId: row.orderId, status: 'paid' },
            data: { status: 'refunded' },
        });
    }

    const tier = isTierId(row.tier) ? row.tier : 'universe';
    const what = tier === 'universe'
        ? 'The Love Letter magic link no longer opens.'
        : `Card ${row.pageId || '(none)'} keeps its ${tier} plan: lower it by hand if it should go back to free.`;
    await sendEmailAlert({
        title: full ? 'Order refunded' : 'Order partly refunded',
        message: `Order ${String(row.orderId).slice(0, 40)} (${tier}) was ${full ? 'fully' : 'partly'} refunded (${refundedMinor} of ${paidMinor} minor units). ${full ? what : 'Nothing was revoked.'}`,
        level: 'warning',
    }).catch(() => { });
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

    const event = payload?.event;
    const payment = payload?.payload?.payment?.entity || {};
    try {
        if (event === 'payment.captured') await onCaptured(payment);
        if (event === 'payment.failed') await onFailed(payment);
        if (event === 'refund.processed') await onRefunded(payload);
    } catch (dbError) {
        // Not acknowledged: Razorpay retries with backoff (every handler is
        // idempotent). A captured payment that is never recorded means
        // someone paid and got nothing, so the owner hears about it now.
        console.error(`Premium webhook ${event} failed:`, dbError?.message || dbError);
        if (event === 'payment.captured' && !dbError?.alerted) {
            await sendEmailAlert({
                title: 'Webhook could not record a captured payment',
                message: `Order ${String(payment?.order_id || 'unknown').slice(0, 40)} (payment ${String(payment?.id || '').slice(0, 40)}): ${String(dbError?.message || dbError).slice(0, 300)}. Razorpay will retry; if it keeps failing, check the card and the order in the dashboard.`,
                level: 'critical',
            }).catch(() => { });
        }
        return NextResponse.json({ ok: false }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
}
