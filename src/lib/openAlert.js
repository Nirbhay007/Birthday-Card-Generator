/**
 * Open alert: "Riya just opened your birthday surprise".
 *
 * One free email to the creator, the first time a recipient really opens the
 * card (the react route stamps firstViewedAt once and calls queueOpenAlert).
 *
 * Rules:
 *   - at most one per card, ever: openAlertSentAt is claimed atomically
 *     before sending, so two simultaneous first views send once;
 *   - only when the creator left an email (the reminder email, or the email
 *     they gave when scheduling delivery) and has not unsubscribed
 *     (reminderOptOutAt covers every email about the card);
 *   - a failed send releases the claim and logs; nothing is ever promised
 *     that did not go out;
 *   - the open time is shown in the creator's own timezone;
 *   - cards below Premiere get one honest line about adding a voice note on
 *     the same link; Premiere cards get no pitch.
 */

import prisma from '@/lib/prisma';
import { buildUnsubscribeUrl, sendEmail, siteUrl, supportUrl } from '@/lib/email';
import { formatClock, renderOpenAlertEmail } from '@/lib/emailTemplates';
import { afterResponse } from '@/lib/alerts';
import { getEntitlements } from '@/lib/entitlements';
import { PREMIERE_ENABLED, upgradeQuote } from '@/lib/pricing';
import { detectRegion } from '@/lib/region';
import { creatorContact, creatorTimeZone } from '@/lib/reminderSchedule';

export const OPEN_ALERT_LINE = 'Add your voice before they replay it. Same link.';

/** The upsell line (+ price detail) for a card below Premiere, or null. */
function upsellFor(page, timeZone) {
    const ent = getEntitlements(page);
    if (!PREMIERE_ENABLED || ent.voiceNote) return null;
    const quote = upgradeQuote('card_premiere', ent.plan, detectRegion(timeZone));
    if (!quote || quote.included || quote.minor <= 0) return { line: OPEN_ALERT_LINE, detail: '' };
    return {
        line: OPEN_ALERT_LINE,
        detail: quote.isUpgrade ? `Premiere is ${quote.label} more for this card.` : `Premiere is ${quote.label}, once.`,
    };
}

/**
 * Send the alert for `pageId` (opened at `openedAt`). Returns
 * { sent: true, id } or { sent: false, reason }. Never throws.
 */
export async function sendOpenAlert(pageId, openedAt = new Date()) {
    if (typeof pageId !== 'string' || !pageId) return { sent: false, reason: 'invalid_page' };

    try {
        const page = await prisma.birthdayPage.findUnique({
            where: { id: pageId },
            select: {
                id: true,
                recipientName: true,
                plan: true,
                isVip: true,
                isVipPro: true,
                isGroup: true,
                reminderEmail: true,
                reminderOptOutAt: true,
                openAlertSentAt: true,
                delivery: { select: { creatorEmail: true, timezone: true } },
            },
        });
        if (!page) return { sent: false, reason: 'not_found' };
        if (page.openAlertSentAt) return { sent: false, reason: 'already_sent' };
        if (page.reminderOptOutAt) return { sent: false, reason: 'opted_out' };
        const contact = creatorContact(page);
        if (!contact) return { sent: false, reason: 'no_email' };

        // The claim is the single send guard (and re-checks the opt-out).
        const claimAt = new Date();
        const claim = await prisma.birthdayPage.updateMany({
            where: { id: pageId, openAlertSentAt: null, reminderOptOutAt: null },
            data: { openAlertSentAt: claimAt },
        });
        if (claim.count === 0) return { sent: false, reason: 'claimed_elsewhere' };

        const timeZone = creatorTimeZone(page);
        const unsubscribeUrl = buildUnsubscribeUrl(pageId);
        const { subject, html, text } = renderOpenAlertEmail({
            recipientName: page.recipientName,
            openedAtLabel: formatClock(openedAt, timeZone),
            // owner=1: the creator's own look. Opened on another device it never
            // counts as the recipient (the owner dock still needs their phone).
            cardUrl: `${siteUrl()}/b/${encodeURIComponent(pageId)}?owner=1`,
            upsell: upsellFor(page, timeZone),
            unsubscribeUrl,
            supportUrl: supportUrl(),
        });

        const headers = {};
        if (unsubscribeUrl) {
            headers['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
            headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
        }

        const message = {
            to: contact.email,
            subject,
            html,
            text,
            headers,
            idempotencyKey: `open-alert:${pageId}`,
            kind: 'open_alert',
            reference: pageId,
        };
        let result = await sendEmail(message);
        // One short retry for a transient provider/network failure; the
        // idempotency key makes it safe. Config and address errors are permanent.
        if (!result.ok && (result.reason === 'send_failed' || result.reason === 'provider_error')) {
            await new Promise((resolve) => setTimeout(resolve, 700));
            result = await sendEmail(message);
        }

        if (!result.ok) {
            // Release only our own claim, so a concurrent success is never unmarked.
            await prisma.birthdayPage
                .updateMany({ where: { id: pageId, openAlertSentAt: claimAt }, data: { openAlertSentAt: null } })
                .catch((err) => console.error(`[OpenAlert] release failed for ${pageId}:`, err?.message || err));
            console.warn(`[OpenAlert] not sent for ${pageId}: ${result.reason || 'send_failed'}`);
            return { sent: false, reason: result.reason || 'send_failed' };
        }

        console.log(`[OpenAlert] sent for ${pageId}`);
        return { sent: true, id: result.id };
    } catch (err) {
        console.error(`[OpenAlert] failed for ${pageId}:`, err?.message || err);
        return { sent: false, reason: 'unexpected_error' };
    }
}

/** Send the alert after the response has gone out (Workers waitUntil / after()). */
export function queueOpenAlert(pageId, openedAt = new Date()) {
    afterResponse(() => sendOpenAlert(pageId, openedAt));
}
