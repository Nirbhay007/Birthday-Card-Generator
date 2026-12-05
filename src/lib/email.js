/**
 * Transactional email delivery.
 *
 * Uses the same Resend account as the admin alerts (`RESEND_API_KEY`), but a
 * separate sender so buyer mail never looks like an internal alert:
 *
 *   EMAIL_FROM         Verified sender, e.g. "BirthdayGen <hello@yourdomain.com>".
 *                      Falls back to ALERT_FROM_EMAIL.
 *   EMAIL_REPLY_TO     Optional Reply-To. Replies to reminders land here.
 *   EMAIL_TOKEN_SECRET HMAC key for unsubscribe links. Falls back to
 *                      CRON_SECRET, then RAZORPAY_KEY_SECRET, so an existing
 *                      deployment gets working links without extra setup.
 *   NEXT_PUBLIC_SITE_URL  Absolute links in emails. Falls back to the
 *                      production host.
 *
 * Nothing here throws on a delivery failure: callers are payment/cron paths
 * and must keep working even when Resend is down or unconfigured.
 */

import crypto from 'crypto';
import { supportWhatsAppUrl } from '@/lib/supportContact';
import { Resend } from 'resend';
import prisma from '@/lib/prisma';
import { renderReceiptEmail, renderRecoveryEmail } from '@/lib/emailTemplates';
import { renderPassEmail } from '@/lib/passEmail';
import { renderSongReceiptEmail } from '@/lib/songEmail';
import { isBirthdayRelevant } from '@/lib/cardDates';
import { pollTokenFor } from '@/lib/premiumTokens';
import { isValidEmail } from '@/lib/utils';
import { PREMIERE_ENABLED, TIERS, isTierId } from '@/lib/pricing';
import { resolveRazorpayKeys } from '@/lib/razorpayKeys';
import { fetchRazorpayOrder, inferFromPlan, orderFreshness, universeSnapshotParams } from '@/lib/razorpayOrders';
import { queueAlert } from '@/lib/alerts';

const DEFAULT_SITE_URL = 'https://birthday.nirbhay.online';
const UNSUBSCRIBE_TOKEN_TTL_MS = 400 * 24 * 60 * 60 * 1000; // 400 days

export function siteUrl() {
    return (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).trim().replace(/\/+$/, '') || DEFAULT_SITE_URL;
}

export function supportUrl() {
    return supportWhatsAppUrl();
}

function senderFrom() {
    return (process.env.EMAIL_FROM || process.env.ALERT_FROM_EMAIL || '').trim();
}

/** True when both a provider key and a sender are present. */
export function isEmailConfigured() {
    return Boolean((process.env.RESEND_API_KEY || '').trim() && senderFrom());
}

function tokenSecrets() {
    return [
        process.env.EMAIL_TOKEN_SECRET,
        process.env.CRON_SECRET,
        process.env.RAZORPAY_KEY_SECRET,
    ]
        .map((value) => (value || '').trim())
        .filter(Boolean);
}

function tokenSecret() {
    return tokenSecrets()[0] || '';
}

function safeEqual(a, b) {
    const left = Buffer.from(String(a || ''), 'utf8');
    const right = Buffer.from(String(b || ''), 'utf8');
    if (left.length === 0 || left.length !== right.length) return false;
    return crypto.timingSafeEqual(left, right);
}

/** One printable line — subjects must never be able to inject headers. */
function cleanSubject(value) {
    return String(value || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
}

/** Extract the first usable email from a stored "email / phone" summary. */
export function parseBuyerEmail(value) {
    if (typeof value !== 'string') return '';
    const parts = value.split(/[\s,;/|]+/);
    for (const raw of parts) {
        const candidate = raw.replace(/^mailto:/i, '').trim();
        if (!candidate || candidate.toLowerCase() === 'void@razorpay.com') continue;
        if (isValidEmail(candidate)) return candidate.toLowerCase();
    }
    return '';
}

/**
 * Keep the better contact when the Razorpay webhook reports one.
 * A user-supplied email on our checkout is more useful than a phone number
 * Razorpay happened to collect, so never overwrite a real email with a phone.
 */
export function mergeBuyerContacts(existing, incoming) {
    if (parseBuyerEmail(existing)) return existing;
    const next = typeof incoming === 'string' ? incoming.trim().slice(0, 200) : '';
    if (next) return next;
    return typeof existing === 'string' && existing.trim() ? existing : null;
}

/**
 * Send one email. Returns { ok: true, id } or { ok: false, reason, error }.
 * `kind` and `reference` are logged instead of the recipient address.
 *
 * `idempotencyKey` (optional, ≤ 256 chars) is sent to Resend as the
 * Idempotency-Key header: sending the same key again within 24 hours returns
 * the first send instead of emailing twice (a retry after a lost response, a
 * cron re-run). Reuse a key only for the same payload.
 */
export async function sendEmail({ to, subject, html, text, headers, replyTo, idempotencyKey, kind = 'email', reference = '' }) {
    const recipient = typeof to === 'string' ? to.trim() : '';
    if (!isValidEmail(recipient)) {
        return { ok: false, reason: 'invalid_recipient' };
    }

    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    if (!apiKey) {
        console.warn(`[Email] ${kind} skipped: RESEND_API_KEY is not set.`);
        return { ok: false, reason: 'email_not_configured' };
    }

    const from = senderFrom();
    if (!from) {
        console.warn(`[Email] ${kind} skipped: EMAIL_FROM / ALERT_FROM_EMAIL is not set.`);
        return { ok: false, reason: 'sender_not_configured' };
    }

    const reply = (replyTo || process.env.EMAIL_REPLY_TO || '').trim();

    try {
        const resend = new Resend(apiKey);
        const key = typeof idempotencyKey === 'string' ? idempotencyKey.trim().slice(0, 256) : '';
        const { data, error } = await resend.emails.send(
            {
                from,
                to: [recipient],
                subject: cleanSubject(subject),
                html,
                ...(text ? { text } : {}),
                ...(reply && isValidEmail(reply) ? { replyTo: reply } : {}),
                ...(headers && Object.keys(headers).length ? { headers } : {}),
            },
            key ? { idempotencyKey: key } : undefined
        );

        if (error) {
            console.error(`[Email] ${kind} rejected by Resend (${reference || 'no ref'}):`, error?.message || error);
            return { ok: false, reason: 'provider_error', error: error?.message || String(error) };
        }

        console.log(`[Email] ${kind} sent (${reference || 'no ref'}, id: ${data?.id || 'unknown'})`);
        return { ok: true, id: data?.id };
    } catch (err) {
        console.error(`[Email] ${kind} failed (${reference || 'no ref'}):`, err?.message || err);
        return { ok: false, reason: 'send_failed', error: err?.message || String(err) };
    }
}

/** Signed, expiring unsubscribe token. No database row needed. */
export function createUnsubscribeToken(pageId, { expiresAt = Date.now() + UNSUBSCRIBE_TOKEN_TTL_MS } = {}) {
    const secret = tokenSecret();
    if (!secret || typeof pageId !== 'string' || !pageId) return '';
    const payload = Buffer.from(
        JSON.stringify({ v: 1, p: pageId, e: Math.floor(expiresAt / 1000) }),
        'utf8'
    ).toString('base64url');
    const signature = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    return `${payload}.${signature}`;
}

/** Verify an unsubscribe token. Returns { pageId } or null. */
export function verifyUnsubscribeToken(token) {
    const secrets = tokenSecrets();
    if (!secrets.length || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payload, signature] = parts;

    // Try every configured secret so links survive adding EMAIL_TOKEN_SECRET
    // later (the signing key moves to the front of the list, old links stay
    // valid under the previous key).
    const matches = secrets.some((secret) => {
        const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
        return safeEqual(expected, signature);
    });
    if (!matches) return null;

    try {
        const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (data?.v !== 1 || typeof data?.p !== 'string' || !data.p) return null;
        if (typeof data?.e !== 'number' || data.e * 1000 < Date.now()) return null;
        return { pageId: data.p };
    } catch {
        return null;
    }
}

export function buildUnsubscribeUrl(pageId) {
    const token = createUnsubscribeToken(pageId);
    return token ? `${siteUrl()}/unsubscribe?token=${encodeURIComponent(token)}` : '';
}

/** Remembered magic link for a Premium order, restricted to our own host. */
function magicLinkForOrder(order) {
    // Without a token the link cannot unlock anything — never email a bare
    // snapshot URL and call it a magic link.
    if (!order?.unlockToken) return '';

    const snapshot = typeof order?.snapshotUrl === 'string' ? order.snapshotUrl.trim() : '';
    if (snapshot) {
        try {
            const url = new URL(snapshot);
            const own = new URL(siteUrl());
            if (url.origin === own.origin && /^https?:$/.test(url.protocol) && url.pathname.replace(/\/+$/, '') === '/premium') {
                // Snapshot keeps the recipient/sender params; set() replaces
                // any stale key with the canonical token for this order.
                url.searchParams.set('key', order.unlockToken);
                return url.toString();
            }
        } catch { }
    }
    // No usable snapshot: the key is bound to a recipient, so the link must
    // name them or it would open as "made for someone else".
    const bound = typeof order?.boundTo === 'string' && order.boundTo ? `to=${encodeURIComponent(order.boundTo)}&` : '';
    return `${siteUrl()}/premium?${bound}key=${encodeURIComponent(order.unlockToken)}`;
}

/** The buyer's own edit link: the magic link plus edit=1 (PremiumPage). */
function editLinkFor(magicLink) {
    if (!magicLink) return '';
    try {
        const url = new URL(magicLink);
        url.searchParams.set('edit', '1');
        return url.toString();
    } catch {
        return '';
    }
}

/**
 * Send the one-time payment confirmation for an order.
 *
 * Idempotent and race-safe: the order row is claimed with
 * `receiptSentAt = now` before Resend is called. Whichever of /verify, the
 * webhook, or the status poller gets there first wins; a failed send releases
 * the claim so a later trigger can retry. At most one email per order, ever.
 */
export async function sendReceiptForOrder(orderId) {
    if (typeof orderId !== 'string' || !orderId) {
        return { sent: false, reason: 'missing_order' };
    }

    let order = null;
    try {
        order = await prisma.premiumOrder.findUnique({
            where: { orderId },
            select: {
                orderId: true,
                paymentId: true,
                status: true,
                amount: true,
                currency: true,
                paidAt: true,
                pageId: true,
                tier: true,
                unlockToken: true,
                snapshotUrl: true,
                buyerContact: true,
                receiptSentAt: true,
                boundTo: true,
            },
        });
    } catch (err) {
        console.error(`[Email] receipt lookup failed for ${orderId}:`, err?.message || err);
        return { sent: false, reason: 'db_error' };
    }

    if (!order) return { sent: false, reason: 'order_not_found' };
    if (order.status !== 'paid') return { sent: false, reason: 'not_paid' };
    if (order.receiptSentAt) return { sent: false, reason: 'already_sent' };

    const email = parseBuyerEmail(order.buyerContact);
    if (!email) return { sent: false, reason: 'no_email' };

    // A Birthday Pass receipt IS the pass link. A paid pass whose key is not
    // persisted yet (it is minted in the same write that marks it paid, so
    // this is a race at worst) must not consume the one-shot claim: a later
    // trigger sends it once the key exists.
    if (order.tier === 'pass' && !order.unlockToken) return { sent: false, reason: 'no_key' };

    const claimAt = new Date();
    try {
        const claim = await prisma.premiumOrder.updateMany({
            where: { orderId, status: 'paid', receiptSentAt: null },
            data: { receiptSentAt: claimAt },
        });
        if (claim.count === 0) return { sent: false, reason: 'claimed_elsewhere' };
    } catch (err) {
        console.error(`[Email] receipt claim failed for ${orderId}:`, err?.message || err);
        return { sent: false, reason: 'db_error' };
    }

    let recipientName = '';
    if (order.pageId) {
        try {
            const page = await prisma.birthdayPage.findUnique({
                where: { id: order.pageId },
                select: { recipientName: true },
            });
            recipientName = page?.recipientName || '';
        } catch { }
    }
    if (!recipientName && order.snapshotUrl) {
        try {
            recipientName = new URL(order.snapshotUrl).searchParams.get('to') || '';
        } catch { }
    }

    // Card tiers (VIP, Premiere, Group) link to the card; only the universe
    // gets a magic link. Links whose job is the buyer's own setup carry
    // `owner=1`: opened on another device or in an in-app mail browser they
    // must never count as the recipient opening the card (Premiere's open
    // receipt, viewCount). It is only a hint: owner tools still need the
    // creator's own phone (see BirthdayExperience readOwnerHint). The VIP
    // "Open the card" link stays bare because buyers forward it to the
    // birthday person.
    const tier = isTierId(order.tier) ? order.tier : 'universe';
    const isCard = !!TIERS[tier].plan;
    const isPass = tier === 'pass';
    const isSong = tier === 'song';
    const cardBase = order.pageId ? `${siteUrl()}/b/${encodeURIComponent(order.pageId)}` : '';
    const ownerCardUrl = cardBase ? `${cardBase}?owner=1` : '';
    const universeLink = isCard || isPass || isSong ? '' : magicLinkForOrder(order);
    // The Birthday Pass has its own receipt (the pass link), rendered by
    // lib/passEmail.js; a song's (the studio link, never a magic link) by
    // lib/songEmail.js. Claim, retry, release and idempotency stay below.
    const { subject, html, text } = isSong ? renderSongReceiptEmail({
        recipientName,
        amount: order.amount,
        currency: order.currency,
        orderId: order.orderId,
        paymentId: order.paymentId || '',
        paidAt: order.paidAt,
        studioUrl: order.pageId ? `${siteUrl()}/songs/studio/${encodeURIComponent(order.pageId)}` : '',
        cardUrl: ownerCardUrl,
        supportUrl: supportUrl(),
    }) : isPass ? renderPassEmail({
        amount: order.amount,
        currency: order.currency,
        orderId: order.orderId,
        paymentId: order.paymentId || '',
        paidAt: order.paidAt,
        passLink: `${siteUrl()}/pass?key=${encodeURIComponent(order.unlockToken)}`,
        supportUrl: supportUrl(),
    }) : renderReceiptEmail({
        tier,
        recipientName,
        amount: order.amount,
        currency: order.currency,
        orderId: order.orderId,
        paymentId: order.paymentId || '',
        paidAt: order.paidAt,
        // Premiere receipts open the card ready for setup (reveal, voice, gift).
        cardUrl: tier === 'card_premiere' && cardBase
            ? `${cardBase}?vip=1&owner=1`
            : tier === 'group_card' ? ownerCardUrl : cardBase,
        contributorUrl: cardBase && tier === 'group_card' ? `${cardBase}/add` : '',
        magicLink: universeLink,
        editLink: editLinkFor(universeLink),
        supportUrl: supportUrl(),
        fromPlan: inferFromPlan(tier, order.amount, order.currency),
    });

    // The idempotency key makes the retry below (and a re-claim after a lost
    // response) safe: Resend answers the first send instead of emailing twice.
    const idempotencyKey = isPass ? `pass-receipt:${orderId}` : isSong ? `song-receipt:${orderId}` : `receipt:${orderId}`;
    let result = await sendEmail({
        to: email,
        subject,
        html,
        text,
        idempotencyKey,
        kind: 'receipt',
        reference: orderId,
    });

    // One short retry for transient provider/network failures. Configuration
    // and bad-address errors are permanent, so do not waste a second attempt.
    if (!result.ok && (result.reason === 'send_failed' || result.reason === 'provider_error')) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        result = await sendEmail({
            to: email,
            subject,
            html,
            text,
            idempotencyKey,
            kind: 'receipt',
            reference: orderId,
        });
    }

    if (!result.ok) {
        // Release only the claim we made (compare by exact timestamp) so a
        // concurrent successful sender is never marked unsent.
        try {
            await prisma.premiumOrder.updateMany({
                where: { orderId, receiptSentAt: claimAt },
                data: { receiptSentAt: null },
            });
        } catch (err) {
            console.error(`[Email] receipt release failed for ${orderId}:`, err?.message || err);
        }
        return { sent: false, reason: result.reason || 'send_failed' };
    }

    return { sent: true, id: result.id };
}

/**
 * The universe a /premium order was made for, as `to=…&from=…&` (no key), so
 * the recovery link reopens the giver's own names and letter instead of the
 * default studio. Only the studio parameters are copied (never keys or free
 * extra parameters). With no usable snapshot the bound recipient name stands
 * in. Empty when the order has neither.
 */
function universeResumeQuery(order) {
    const q = universeSnapshotParams(order?.snapshotUrl);
    if (q) return `${q}&`;
    return typeof order?.boundTo === 'string' && order.boundTo ? `to=${encodeURIComponent(order.boundTo)}&` : '';
}

/** The bare mailbox of EMAIL_REPLY_TO / EMAIL_FROM ("Name <a@b.c>" → "a@b.c"). */
function replyMailbox() {
    for (const raw of [process.env.EMAIL_REPLY_TO, senderFrom()]) {
        const value = (raw || '').trim();
        if (!value) continue;
        const angle = value.match(/<([^<>\s]+)>/);
        const candidate = angle ? angle[1] : value;
        if (isValidEmail(candidate)) return candidate;
    }
    return '';
}

/** List-Unsubscribe for mail sent to an address a stranger typed into a form. */
function listUnsubscribeHeaders() {
    const mailbox = replyMailbox();
    return mailbox ? { 'List-Unsubscribe': `<mailto:${mailbox}?subject=Unsubscribe>` } : {};
}

/**
 * Take an order out of the recovery queue for good (its birthday passed, the
 * card already has the plan, the buyer paid another way). Without this the
 * row stays at the front of the oldest-first queue and crowds out real
 * nudges. Never throws.
 */
export async function markRecoverySkipped(orderId) {
    try {
        await prisma.premiumOrder.updateMany({
            where: { orderId, recoverySentAt: null, recoverySkippedAt: null },
            data: { recoverySkippedAt: new Date() },
        });
    } catch (err) {
        console.error(`[Email] recovery skip mark failed for ${orderId}:`, err?.message || err);
    }
}

/**
 * One abandoned-checkout nudge per order, ever.
 *
 * Claims `recoverySentAt` atomically before sending, exactly like receipts.
 * The resume link carries the order id plus its poll token, so the buyer can
 * finish the exact checkout from the email without exposing an unlock key.
 *
 * Nothing is claimed unless every check could be answered: a card lookup
 * that errors returns db_error (retried next run), and an order Razorpay
 * reports as paid is never nudged.
 */
export async function sendRecoveryForOrder(orderId) {
    if (typeof orderId !== 'string' || !orderId) {
        return { sent: false, reason: 'missing_order' };
    }

    let order = null;
    try {
        order = await prisma.premiumOrder.findUnique({
            where: { orderId },
            select: {
                orderId: true,
                status: true,
                amount: true,
                currency: true,
                pageId: true,
                tier: true,
                buyerContact: true,
                recoverySentAt: true,
                snapshotUrl: true,
                boundTo: true,
            },
        });
    } catch (err) {
        console.error(`[Email] recovery lookup failed for ${orderId}:`, err?.message || err);
        return { sent: false, reason: 'db_error' };
    }

    if (!order) return { sent: false, reason: 'order_not_found' };
    if (order.status === 'paid') return { sent: false, reason: 'already_paid' };
    // Only an open checkout can be resumed ('refunded' and future states never).
    if (order.status !== 'created' && order.status !== 'failed') return { sent: false, reason: 'not_open' };
    if (order.recoverySentAt) return { sent: false, reason: 'already_sent' };
    if (order.tier === 'card_premiere' && !PREMIERE_ENABLED) return { sent: false, reason: 'unavailable' };
    // The Birthday Pass has no resume link or recovery copy yet (a pass order
    // has no card or recipient, and its resume URL would land on /premium), and
    // a song's draft lives in its studio. Skipped for good rather than nudged
    // with the wrong email.
    if (order.tier === 'pass' || order.tier === 'song') {
        await markRecoverySkipped(orderId);
        return { sent: false, reason: 'unsupported_tier' };
    }

    const email = parseBuyerEmail(order.buyerContact);
    if (!email) return { sent: false, reason: 'no_email' };

    // Resolve the card before claiming the order: a nudge sent after the
    // birthday has passed is worse than no nudge, and it should never consume
    // the one-shot claim. A failed lookup must not read as "no card": that
    // would pass every freshness check and nudge a card that already has it.
    let recipientName = '';
    let birthdayDate = null;
    let cardPage = null;
    if (order.pageId) {
        try {
            cardPage = await prisma.birthdayPage.findUnique({
                where: { id: order.pageId },
                select: { recipientName: true, birthdayDate: true, plan: true, isVip: true, isVipPro: true, isGroup: true },
            });
        } catch (err) {
            console.error(`[Email] recovery card lookup failed for ${orderId}:`, err?.message || err);
            return { sent: false, reason: 'db_error' };
        }
        if (!cardPage) {
            await markRecoverySkipped(orderId);
            return { sent: false, reason: 'card_missing' };
        }
        recipientName = cardPage.recipientName || '';
        birthdayDate = cardPage.birthdayDate || null;
    }
    if (!isBirthdayRelevant(birthdayDate)) {
        await markRecoverySkipped(orderId);
        return { sent: false, reason: 'birthday_passed' };
    }
    // The card already has this plan (bought through another order), or it
    // moved up a plan since, so resuming this order would overcharge.
    const fresh = orderFreshness(order.tier, order.amount, order.currency, cardPage);
    if (fresh.included) {
        await markRecoverySkipped(orderId);
        return { sent: false, reason: 'already_included' };
    }
    if (fresh.repriced) {
        await markRecoverySkipped(orderId);
        return { sent: false, reason: 'repriced' };
    }

    // The resume link is signed with the poll token. Without a secret there
    // is no safe link to send, so do not consume the one-shot claim.
    const token = pollTokenFor(orderId);
    if (!token) return { sent: false, reason: 'no_secret' };

    // The local row says unpaid, but Razorpay may know better (a webhook that
    // never arrived): never ask someone who already paid to pay again. A
    // lookup that fails is not evidence either way, so it does not block.
    const { keyId, secret } = resolveRazorpayKeys();
    if (keyId && secret) {
        const remote = await fetchRazorpayOrder(orderId, { keyId, secret });
        if (remote && remote.amount_paid > 0) {
            await markRecoverySkipped(orderId);
            queueAlert({
                title: 'Paid order is not recorded locally',
                message: `Razorpay shows order ${orderId.slice(0, 40)} as paid (${remote.amount_paid} minor units), but the PremiumOrder row is still ${order.status}. The recovery email was NOT sent. Check the webhook deliveries in the Razorpay dashboard.`,
                level: 'critical',
                key: `unrecorded-paid:${orderId}`,
                throttleMs: 6 * 60 * 60 * 1000,
            });
            return { sent: false, reason: 'already_paid' };
        }
    }

    const claimAt = new Date();
    try {
        const claim = await prisma.premiumOrder.updateMany({
            where: { orderId, status: { not: 'paid' }, recoverySentAt: null },
            data: { recoverySentAt: claimAt },
        });
        if (claim.count === 0) return { sent: false, reason: 'claimed_elsewhere' };
    } catch (err) {
        console.error(`[Email] recovery claim failed for ${orderId}:`, err?.message || err);
        return { sent: false, reason: 'db_error' };
    }

    const resumeQuery = `resume=${encodeURIComponent(orderId)}&rt=${encodeURIComponent(token)}`;
    // owner=1: the buyer is finishing their own checkout, possibly on another
    // device; never count it as the recipient opening the card.
    const resumeUrl = order.pageId
        ? `${siteUrl()}/b/${order.pageId}?${resumeQuery}&owner=1`
        : `${siteUrl()}/premium?${universeResumeQuery(order)}${resumeQuery}`;

    const tier = isTierId(order.tier) ? order.tier : 'universe';
    const { subject, html, text } = renderRecoveryEmail({
        recipientName,
        tier,
        amount: order.amount,
        currency: order.currency,
        resumeUrl,
        supportUrl: supportUrl(),
        fromPlan: inferFromPlan(tier, order.amount, order.currency),
    });

    const idempotencyKey = `recovery:${orderId}`;
    const headers = listUnsubscribeHeaders();
    let result = await sendEmail({
        to: email,
        subject,
        html,
        text,
        headers,
        idempotencyKey,
        kind: 'recovery',
        reference: orderId,
    });

    if (!result.ok && (result.reason === 'send_failed' || result.reason === 'provider_error')) {
        await new Promise((resolve) => setTimeout(resolve, 700));
        result = await sendEmail({
            to: email,
            subject,
            html,
            text,
            headers,
            idempotencyKey,
            kind: 'recovery',
            reference: orderId,
        });
    }

    if (!result.ok) {
        try {
            await prisma.premiumOrder.updateMany({
                where: { orderId, recoverySentAt: claimAt },
                data: { recoverySentAt: null },
            });
        } catch (err) {
            console.error(`[Email] recovery release failed for ${orderId}:`, err?.message || err);
        }
        return { sent: false, reason: result.reason || 'send_failed' };
    }

    return { sent: true, id: result.id };
}
