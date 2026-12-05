/**
 * "Their song": the two emails the runtime sends on its own (the receipt goes
 * through lib/email.js sendReceiptForOrder with the other receipts).
 *
 *   sendSongReadyEmail(songId)           once per song, when take 1 is ready
 *   sendSongTroubleEmail(songId, takeId) once per failed take
 *
 * Both go to the address typed at checkout (PremiumOrder.buyerContact); with
 * none, nothing is sent and the studio is where the owner finds the song. They
 * never throw: a missing mail key must not fail a render. The ready email is
 * claimed on Song.readyEmailAt before sending (and released on failure), and
 * both carry a Resend idempotency key, so a retried queue message never emails
 * twice.
 */

import prisma from '@/lib/prisma';
import { parseBuyerEmail, sendEmail, siteUrl, supportUrl } from '@/lib/email';
import { renderSongReadyEmail, renderSongTroubleEmail } from '@/lib/songEmail';

async function loadContext(songId) {
    const song = await prisma.song.findUnique({
        where: { id: songId },
        select: { id: true, pageId: true, orderId: true, readyEmailAt: true },
    });
    if (!song?.orderId) return null;
    const [order, page] = await Promise.all([
        prisma.premiumOrder.findUnique({ where: { orderId: song.orderId }, select: { buyerContact: true } }),
        prisma.birthdayPage.findUnique({ where: { id: song.pageId }, select: { recipientName: true } }),
    ]);
    const email = parseBuyerEmail(order?.buyerContact || '');
    if (!email) return null;
    const base = siteUrl();
    return {
        song,
        email,
        recipientName: page?.recipientName || '',
        studioUrl: `${base}/songs/studio/${encodeURIComponent(song.pageId)}`,
        cardUrl: `${base}/b/${encodeURIComponent(song.pageId)}?owner=1`,
    };
}

/** @returns {Promise<{sent:boolean, reason?:string}>} */
export async function sendSongReadyEmail(songId) {
    try {
        const ctx = await loadContext(songId);
        if (!ctx) return { sent: false, reason: 'no_email' };
        if (ctx.song.readyEmailAt) return { sent: false, reason: 'already_sent' };

        const claimAt = new Date();
        const claim = await prisma.song.updateMany({ where: { id: songId, readyEmailAt: null }, data: { readyEmailAt: claimAt } });
        if (claim.count === 0) return { sent: false, reason: 'claimed_elsewhere' };

        const { subject, html, text } = renderSongReadyEmail({
            recipientName: ctx.recipientName,
            studioUrl: ctx.studioUrl,
            cardUrl: ctx.cardUrl,
            supportUrl: supportUrl(),
        });
        const result = await sendEmail({
            to: ctx.email,
            subject,
            html,
            text,
            idempotencyKey: `song-ready:${songId}`,
            kind: 'song-ready',
            reference: songId,
        });
        if (!result.ok) {
            await prisma.song.updateMany({ where: { id: songId, readyEmailAt: claimAt }, data: { readyEmailAt: null } });
            return { sent: false, reason: result.reason || 'send_failed' };
        }
        return { sent: true };
    } catch (error) {
        console.error('[Songs] ready email failed:', error?.message || error);
        return { sent: false, reason: 'error' };
    }
}

/** @returns {Promise<{sent:boolean, reason?:string}>} */
export async function sendSongTroubleEmail(songId, takeId) {
    try {
        const ctx = await loadContext(songId);
        if (!ctx) return { sent: false, reason: 'no_email' };
        const { subject, html, text } = renderSongTroubleEmail({
            recipientName: ctx.recipientName,
            studioUrl: ctx.studioUrl,
            supportUrl: supportUrl(),
        });
        const result = await sendEmail({
            to: ctx.email,
            subject,
            html,
            text,
            idempotencyKey: `song-trouble:${takeId}`,
            kind: 'song-trouble',
            reference: takeId,
        });
        return result.ok ? { sent: true } : { sent: false, reason: result.reason || 'send_failed' };
    } catch (error) {
        console.error('[Songs] trouble email failed:', error?.message || error);
        return { sent: false, reason: 'error' };
    }
}
