/**
 * Emails about a reaction video, to the card's creator.
 *
 *   ready     once, when the recipient sent the clip
 *   expiring  once, on day 23 of 30, only if the creator has not watched it
 *
 * Same rules as the open alert (src/lib/openAlert.js): the creator's own email
 * (the reminder email, or the one given for scheduled delivery), never after
 * they unsubscribed, one atomic claim per email (notifiedAt / reminderSentAt)
 * so two runs cannot both send, a failed send releases its claim, and an
 * idempotency key as a second guard. No pitch and no thumbnail: the clip is
 * only ever played inside the app, by the creator, on the phone they made the
 * card on.
 */
import prisma from '@/lib/prisma';
import { afterResponse } from '@/lib/alerts';
import { buildUnsubscribeUrl, sendEmail, siteUrl, supportUrl } from '@/lib/email';
import { formatDate, renderReactionExpiringEmail, renderReactionReadyEmail } from '@/lib/emailTemplates';
import { creatorContact, creatorTimeZone } from '@/lib/reminderSchedule';

const CLAIM = { ready: 'notifiedAt', expiring: 'reminderSentAt' };

const pageSelect = {
    id: true,
    recipientName: true,
    reminderEmail: true,
    reminderOptOutAt: true,
    delivery: { select: { creatorEmail: true, timezone: true } },
};

async function send(kind, reactionId) {
    if (typeof reactionId !== 'string' || !reactionId) return { sent: false, reason: 'invalid_reaction' };
    const claimField = CLAIM[kind];

    try {
        const reaction = await prisma.reaction.findUnique({
            where: { id: reactionId },
            select: { id: true, status: true, expiresAt: true, watchedAt: true, notifiedAt: true, reminderSentAt: true, page: { select: pageSelect } },
        });
        if (!reaction) return { sent: false, reason: 'not_found' };
        if (reaction.status !== 'ready' || reaction.expiresAt <= new Date()) return { sent: false, reason: 'not_ready' };
        if (reaction[claimField]) return { sent: false, reason: 'already_sent' };
        // A reminder only makes sense after the first email, and only while it is unwatched.
        if (kind === 'expiring' && (reaction.watchedAt || !reaction.notifiedAt)) return { sent: false, reason: 'not_needed' };
        const page = reaction.page;
        if (page.reminderOptOutAt) return { sent: false, reason: 'opted_out' };
        const contact = creatorContact(page);
        if (!contact) return { sent: false, reason: 'no_email' };

        const claimAt = new Date();
        const claim = await prisma.reaction.updateMany({
            where: {
                id: reactionId,
                status: 'ready',
                [claimField]: null,
                ...(kind === 'expiring' ? { watchedAt: null } : {}),
                page: { reminderOptOutAt: null },
            },
            data: { [claimField]: claimAt },
        });
        if (claim.count === 0) return { sent: false, reason: 'claimed_elsewhere' };

        const unsubscribeUrl = buildUnsubscribeUrl(page.id);
        const render = kind === 'ready' ? renderReactionReadyEmail : renderReactionExpiringEmail;
        const { subject, html, text } = render({
            recipientName: page.recipientName,
            expiresLabel: formatDate(reaction.expiresAt, { timeZone: creatorTimeZone(page) }),
            // owner=1: the creator's own look, so opening it on another device never counts as the recipient.
            watchUrl: `${siteUrl()}/b/${encodeURIComponent(page.id)}?owner=1&reaction=1`,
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
            idempotencyKey: `reaction:${reactionId}:${kind}`,
            kind: `reaction_${kind}`,
            reference: reactionId,
        };
        let result = await sendEmail(message);
        if (!result.ok && (result.reason === 'send_failed' || result.reason === 'provider_error')) {
            await new Promise((resolve) => setTimeout(resolve, 700));
            result = await sendEmail(message);
        }

        if (!result.ok) {
            // Release only our own claim, so a concurrent success is never unmarked.
            await prisma.reaction
                .updateMany({ where: { id: reactionId, [claimField]: claimAt }, data: { [claimField]: null } })
                .catch((err) => console.error(`[ReactionAlert] release failed for ${reactionId}:`, err?.message || err));
            console.warn(`[ReactionAlert] ${kind} not sent for ${reactionId}: ${result.reason || 'send_failed'}`);
            return { sent: false, reason: result.reason || 'send_failed' };
        }
        console.log(`[ReactionAlert] ${kind} sent for ${reactionId}`);
        return { sent: true, id: result.id };
    } catch (err) {
        console.error(`[ReactionAlert] ${kind} failed for ${reactionId}:`, err?.message || err);
        return { sent: false, reason: 'unexpected_error' };
    }
}

/** "{Name}'s reaction to your card is ready". → { sent, reason? }. Never throws. */
export function sendReactionReadyAlert(reactionId) {
    return send('ready', reactionId);
}

/** "{Name}'s reaction will be deleted on {date}". → { sent, reason? }. Never throws. */
export function sendReactionExpiringAlert(reactionId) {
    return send('expiring', reactionId);
}

/** Send the ready email after the response has gone out (Workers waitUntil / after()). */
export function queueReactionReadyAlert(reactionId) {
    afterResponse(() => sendReactionReadyAlert(reactionId));
}
