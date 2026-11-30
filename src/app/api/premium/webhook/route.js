import { NextResponse, after } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { mergeBuyerContacts, sendReceiptForOrder } from '@/lib/email';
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
 *   Events: payment.captured, payment.failed
 *   Secret: any random string → set as RAZORPAY_WEBHOOK_SECRET.
 * Without the secret this endpoint acknowledges without acting (200).
 *
 * payment.captured: marks the order paid (the row's amount is Razorpay's
 * payment.amount when the row has to be created), then applyOrderGrant() on
 * the row's pageId (or notes.pageId). Grants only ever raise a card's plan
 * and happen once per order. premium_paid is written once, on the
 * transition to paid (shared rule with /verify).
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

    const existing = await prisma.premiumOrder
        .findUnique({
            where: { orderId },
            select: { unlockToken: true, status: true, pageId: true, tier: true, buyerContact: true, amount: true, currency: true },
        })
        .catch(() => null);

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
                where: { orderId, status: { not: 'paid' } },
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
        await applyOrderGrant({ orderId, tier: effectiveTier, pageId: targetPageId });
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
            where: { orderId, status: { not: 'paid' } },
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

    try {
        const payment = payload?.payload?.payment?.entity || {};
        if (payload?.event === 'payment.captured') await onCaptured(payment);
        if (payload?.event === 'payment.failed') await onFailed(payment);
    } catch (dbError) {
        // Acknowledge anyway (avoid retry storms); the gap is logged loudly.
        console.error('Premium webhook store failed:', dbError?.message || dbError);
    }
    return NextResponse.json({ ok: true });
}
