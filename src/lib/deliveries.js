/**
 * Scheduled card delivery.
 *
 * Two honest paths, because no WhatsApp Business provider is configured:
 *   1. We have the recipient's email → send the card automatically at the
 *      chosen time.
 *   2. We only have the creator's email → email the creator a ready-to-send
 *      WhatsApp link at the chosen time. They tap once; the recipient gets a
 *      normal WhatsApp message from a human they know.
 *
 * A due row is claimed by flipping `scheduled` → `sending`, so overlapping
 * cron runs cannot double-send. Failures release the row for up to 3 tries.
 *
 * Sending and bookkeeping are separate steps. Once the provider has accepted
 * the email, a failure to record it must never put the row back to
 * `scheduled` (that sends the card twice). A row stuck in `sending` for
 * STUCK_AFTER_MS (a crashed run, a failed status write) is released once, with
 * its attempt counter rolled back so the retry reuses the same Resend
 * idempotency key and the provider drops a duplicate; a second stuck run marks
 * it failed for a human to look at.
 */

import prisma from '@/lib/prisma';
import { sendEmail, siteUrl, supportUrl, isEmailConfigured } from '@/lib/email';
import { renderDeliveryEmail, renderDeliveryAssistEmail } from '@/lib/emailTemplates';

export const MAX_DELIVERIES_PER_RUN = 25;
const MAX_ATTEMPTS = 3;
const SEND_GAP_MS = 550;
const STUCK_AFTER_MS = 15 * 60 * 1000;
const STUCK_MARK = 'released_from_sending';

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function cardUrlFor(pageId) {
    return `${siteUrl()}/b/${pageId}`;
}

export function whatsappShareUrl(page) {
    const url = cardUrlFor(page.id);
    const text = `Hey ${page.recipientName || 'there'}! 🎂 I made something special for your birthday. Open this on your phone: ${url} ✨`;
    return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

function scheduledLabel(delivery) {
    try {
        return new Intl.DateTimeFormat('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: delivery.timezone || 'Asia/Kolkata',
        }).format(new Date(delivery.scheduledAt));
    } catch {
        return '';
    }
}

export async function findDueDeliveries(now = new Date()) {
    return prisma.cardDelivery.findMany({
        where: {
            status: 'scheduled',
            scheduledAt: { lte: now },
        },
        include: {
            page: {
                select: {
                    id: true,
                    recipientName: true,
                    senderName: true,
                },
            },
        },
        orderBy: { scheduledAt: 'asc' },
        take: MAX_DELIVERIES_PER_RUN * 2,
    });
}

async function sendOne(delivery, idempotencyKey) {
    const page = delivery.page;
    if (!page?.id) return { sent: false, reason: 'missing_page' };

    const cardUrl = cardUrlFor(page.id);
    const recipientEmail = String(delivery.recipientEmail || '').trim();
    const creatorEmail = String(delivery.creatorEmail || '').trim();

    if (recipientEmail) {
        const { subject, html, text } = renderDeliveryEmail({
            recipientName: page.recipientName,
            senderName: page.senderName,
            cardUrl,
            supportUrl: supportUrl(),
        });
        const result = await sendEmail({
            to: recipientEmail,
            subject,
            html,
            text,
            kind: 'delivery',
            reference: delivery.id,
            idempotencyKey,
        });
        return result.ok ? { sent: true, channel: 'email' } : { sent: false, reason: result.reason || 'send_failed' };
    }

    if (!creatorEmail) return { sent: false, reason: 'no_delivery_email' };

    const { subject, html, text } = renderDeliveryAssistEmail({
        recipientName: page.recipientName,
        cardUrl,
        whatsappUrl: whatsappShareUrl(page),
        scheduledLabel: scheduledLabel(delivery),
        supportUrl: supportUrl(),
    });
    const result = await sendEmail({
        to: creatorEmail,
        subject,
        html,
        text,
        kind: 'delivery_assist',
        reference: delivery.id,
        idempotencyKey,
    });
    return result.ok ? { sent: true, channel: 'whatsapp_assist' } : { sent: false, reason: result.reason || 'send_failed' };
}

/**
 * Release rows stuck in `sending` (see the file header). → how many were
 * released or failed. Safe to run on every sweep.
 */
export async function releaseStuckDeliveries(now = new Date()) {
    const cutoff = new Date(now.getTime() - STUCK_AFTER_MS);
    const stuck = await prisma.cardDelivery.findMany({
        where: { status: 'sending', updatedAt: { lt: cutoff } },
        select: { id: true, attempts: true, error: true },
        take: 50,
    });
    let released = 0;
    for (const row of stuck) {
        const again = row.error === STUCK_MARK;
        const res = await prisma.cardDelivery.updateMany({
            // Re-checking status and age makes a run that finished meanwhile a no-op.
            where: { id: row.id, status: 'sending', updatedAt: { lt: cutoff } },
            data: again
                ? { status: 'failed', error: 'stuck_in_sending' }
                : { status: 'scheduled', attempts: Math.max(0, (row.attempts || 0) - 1), error: STUCK_MARK },
        });
        released += res.count;
        if (res.count) console.error(`[Delivery] ${row.id} was stuck in sending; ${again ? 'marked failed' : 'released for one retry'}.`);
    }
    return released;
}

/** Record the outcome. Retried briefly: a write failure here must not lose a sent email. */
async function recordOutcome(id, data) {
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            await prisma.cardDelivery.update({ where: { id }, data });
            return true;
        } catch (err) {
            lastErr = err;
            await sleep(200 * (attempt + 1));
        }
    }
    console.error(`[Delivery] could not record outcome for ${id}:`, lastErr?.message || lastErr);
    return false;
}

export async function deliverOne(delivery) {
    const claim = await prisma.cardDelivery.updateMany({
        where: { id: delivery.id, status: 'scheduled' },
        data: { status: 'sending', attempts: { increment: 1 } },
    });
    if (claim.count === 0) return { sent: false, reason: 'claimed_elsewhere' };

    // The counter after this claim, read back (the row may have been edited
    // since the sweep loaded it). It also names the attempt to the provider.
    let attempts = (delivery.attempts || 0) + 1;
    try {
        const fresh = await prisma.cardDelivery.findUnique({ where: { id: delivery.id }, select: { attempts: true } });
        if (fresh) attempts = fresh.attempts;
    } catch { }

    // 1. Send. Nothing here may touch the row's status.
    let result;
    try {
        result = await sendOne(delivery, `delivery:${delivery.id}:${attempts}`);
    } catch (err) {
        result = { sent: false, reason: 'unexpected_error', message: err?.message };
    }

    // 2. Record. Accepted by the provider → `sent`, and if that write keeps
    // failing the row stays `sending` for releaseStuckDeliveries (never back
    // to `scheduled`, which would send again).
    if (result.sent) {
        await recordOutcome(delivery.id, {
            status: 'sent',
            sentAt: new Date(),
            error: null,
            channel: result.channel || delivery.channel,
        });
        return result;
    }

    await recordOutcome(delivery.id, {
        status: attempts >= MAX_ATTEMPTS ? 'failed' : 'scheduled',
        error: String(result.message || result.reason || 'send_failed').slice(0, 300),
    });
    return result.reason === 'unexpected_error' ? { sent: false, reason: 'unexpected_error' } : result;
}

export async function runDeliveries({ now = new Date(), dryRun = false, max = MAX_DELIVERIES_PER_RUN } = {}) {
    const startedAt = Date.now();
    if (!dryRun) {
        try {
            await releaseStuckDeliveries(now);
        } catch (err) {
            console.error('[Delivery] stuck-row release failed:', err?.message || err);
        }
    }
    const due = await findDueDeliveries(now);
    const batch = due.slice(0, Math.max(1, max));
    const configured = isEmailConfigured();

    if (dryRun) {
        return {
            dryRun: true,
            configured,
            due: due.length,
            planned: batch.map((delivery) => ({
                id: delivery.id,
                pageId: delivery.pageId,
                channel: delivery.recipientEmail ? 'email' : 'whatsapp_assist',
                scheduledAt: delivery.scheduledAt,
            })),
            durationMs: Date.now() - startedAt,
        };
    }

    if (!configured) {
        return {
            dryRun: false,
            configured: false,
            due: due.length,
            processed: 0,
            sent: 0,
            failed: 0,
            error: 'email_not_configured',
            durationMs: Date.now() - startedAt,
        };
    }

    let sent = 0;
    let failed = 0;
    const failures = [];

    for (let i = 0; i < batch.length; i++) {
        if (i > 0) await sleep(SEND_GAP_MS);
        try {
            const result = await deliverOne(batch[i]);
            if (result.sent) sent += 1;
            else {
                failed += 1;
                failures.push({ id: batch[i].id, reason: result.reason });
            }
        } catch (err) {
            failed += 1;
            failures.push({ id: batch[i].id, reason: 'unexpected_error' });
            console.error(`[Delivery] unexpected failure for ${batch[i].id}:`, err?.message || err);
        }
    }

    if (sent > 0) {
        try {
            await prisma.supportEvent.create({
                data: { event: 'delivery_sent', amount: sent, path: '/api/cron/delivery' },
            });
        } catch { }
    }

    return {
        dryRun: false,
        configured: true,
        due: due.length,
        processed: batch.length,
        sent,
        failed,
        truncated: due.length > batch.length,
        failures: failures.slice(0, 10),
        durationMs: Date.now() - startedAt,
    };
}
