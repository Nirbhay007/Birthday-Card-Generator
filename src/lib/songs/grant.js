/**
 * "Their song": the money path. A paid order does not switch a card plan on, it
 * unlocks the Song the order names (PremiumOrder.songId) and starts its first take.
 *
 *   prepareSongOrder   POST /api/premium/order: may this song be sold right now?
 *   grantSongOrder     /verify, the webhook and the status poller, via grants.js
 *                      applyOrderGrant(tier 'song')
 *   revokeSongOrder    the webhook on a full refund of the paying payment
 *   mintTestSongOrder  /verify provider 'test' (dev, QA, ALLOW_TEST_PAYMENTS=1)
 *
 * grantSongOrder is idempotent and race-safe: `Song.orderId` is claimed by a
 * conditional update (draft -> paid), so a double webhook or a second payment
 * can never start a second song, and `PremiumOrder.grantedAt` is set last, so a
 * grant that died halfway is simply run again by the status poller (starting
 * take 1 is idempotent too). A second order for a song that is already paid
 * alerts the owner to refund it. An underpayment alerts but never blocks.
 */

import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { queueAlert } from '@/lib/alerts';
import { SONGS_LIVE } from '@/lib/features';
import { priceOf } from '@/lib/pricing';
import { getEntitlements } from '@/lib/entitlements';
import { cleanPageId, regionForCurrency } from '@/lib/razorpayOrders';
import { requireOwnerOfSong } from './auth.js';
import { addUsage, songsAvailable } from './budget.js';
import { cleanRowId, songError, startTake } from './core.js';
import { unpublishSong } from './publish.js';

/**
 * Why this song cannot be bought, or null when it can: 'already_paid', or
 * 'song_not_ready' (not a draft any more, or no brief, lyrics or consent yet).
 */
export function songSaleBlocker(song) {
    if (song.status === 'paid') return 'already_paid';
    if (song.status !== 'draft' || !song.brief || !song.lyrics || !song.consentAt) return 'song_not_ready';
    return null;
}

/**
 * May this song be sold now? Checked before a Razorpay order is created.
 * @param {object} args
 * @param {Request} args.request
 * @param {object} args.body  the parsed order request ({ songId, ... })
 * @returns {Promise<{ok:true, song:object, pageId:string} | {ok:false, response:Response}>}
 *   Refusals: 400 unavailable | song_not_ready | already_paid, 403 not_owner,
 *   404 not_found, 503 songs_paused | fully_booked. The card is always the
 *   song's own card: a client pageId is ignored.
 */
export async function prepareSongOrder({ request, body }) {
    if (!SONGS_LIVE) return { ok: false, response: songError(400, 'unavailable') };

    const owner = await requireOwnerOfSong(request, body?.songId, body);
    if (!owner.ok) return owner;
    const { song } = owner;

    const blocker = songSaleBlocker(song);
    if (blocker) return { ok: false, response: songError(400, blocker) };

    const available = await songsAvailable({ forSale: true });
    if (!available.ok) {
        if (available.reason === 'fully_booked') return { ok: false, response: songError(503, 'fully_booked') };
        if (available.reason === 'off') return { ok: false, response: songError(400, 'unavailable') };
        return { ok: false, response: songError(503, 'songs_paused') };
    }
    return { ok: true, song, pageId: song.pageId };
}

async function cardSnapshot(pageId) {
    if (!pageId) return { plan: null, paid: false };
    const page = await prisma.birthdayPage
        .findUnique({ where: { id: pageId }, select: { plan: true, isVip: true, isVipPro: true, isGroup: true } })
        .catch(() => null);
    if (!page) return { plan: null, paid: false };
    const ent = getEntitlements(page);
    return { plan: ent.plan, paid: ent.paid };
}

async function markGranted(orderId) {
    await prisma.premiumOrder.updateMany({ where: { orderId, grantedAt: null }, data: { grantedAt: new Date() } });
}

async function checkUnderpayment({ order, orderId }) {
    const full = priceOf('song', regionForCurrency(order.currency))?.minor || 0;
    if (!full || order.amount >= full) return;
    queueAlert({
        title: 'Song order paid for less than its price',
        message: `Order ${String(orderId).slice(0, 40)} paid ${order.amount} ${order.currency}, but a song costs ${full} now. The song was started anyway; check whether the price changed while this checkout was open.`,
        level: 'warning',
        key: `song-underpaid:${orderId}`,
    });
}

/**
 * Unlock the song an order paid for and start its first take.
 * → { granted, changed, alreadyGranted?, plan, paid, pageId, songId, reason?, error? }
 *   `plan` / `paid` describe the card (a song grants no plan); `changed` is
 *   always false: the card shows nothing new until take 1 is ready (the runner
 *   reports that one for the edge purge). `error` means "retry me" (the
 *   status poller does); `reason` means "will never succeed" (alerted).
 */
export async function grantSongOrder({ orderId, songId, pageId }) {
    const oid = typeof orderId === 'string' ? orderId : '';
    const base = { granted: false, changed: false, plan: null, paid: false, pageId: cleanPageId(pageId) || null, songId: null };
    try {
        const order = oid
            ? await prisma.premiumOrder.findUnique({
                where: { orderId: oid },
                select: { songId: true, pageId: true, amount: true, currency: true, grantedAt: true, provider: true },
            })
            : null;
        const sid = cleanRowId(songId) || cleanRowId(order?.songId);
        const pid = cleanPageId(order?.pageId) || base.pageId;
        base.pageId = pid;
        base.songId = sid || null;

        if (order?.grantedAt) return { ...base, ...(await cardSnapshot(pid)), alreadyGranted: true };

        const never = (reason, title, message) => {
            queueAlert({ title, message, level: 'critical', key: `song-grant:${reason}:${oid}` });
            return { ...base, reason };
        };

        if (!oid) return { ...base, reason: 'no_order' };
        if (!sid) {
            return never('no_song', 'A paid song order names no song', `Order ${oid.slice(0, 40)} (song) was paid but carries no song id, so nothing could be started. Find the buyer's song and refund or fix it by hand.`);
        }
        let song = await prisma.song.findUnique({ where: { id: sid } });
        if (!song || (pid && song.pageId !== pid)) {
            return never('song_not_found', 'A paid song order names a missing song', `Order ${oid.slice(0, 40)} (song ${sid}) was paid, but that song does not exist on card ${pid || 'none'}. Refund it or fix it by hand.`);
        }

        const claim = await prisma.song.updateMany({
            where: { id: sid, orderId: null, status: 'draft' },
            data: { orderId: oid, status: 'paid', paidAt: new Date() },
        });
        const firstClaim = claim.count === 1;
        if (!firstClaim) {
            song = await prisma.song.findUnique({ where: { id: sid } });
            if (song?.orderId !== oid) {
                // Nothing will ever be delivered for this payment: stop the poller looping on it.
                await markGranted(oid);
                const second = song?.status === 'paid' && song.orderId;
                return never(
                    second ? 'second_order' : 'song_gone',
                    second ? 'Second payment for a song that is already paid' : 'A song was paid for after it was deleted',
                    second
                        ? `Order ${oid.slice(0, 40)} paid for song ${sid}, which order ${String(song.orderId).slice(0, 40)} already paid for. Nothing new was started: refund order ${oid.slice(0, 40)}.`
                        : `Order ${oid.slice(0, 40)} paid for song ${sid}, but the song is ${song?.status || 'gone'} (deleted or refunded while checkout was open). Nothing was started: refund the order.`,
                );
            }
        }

        const started = await startTake(sid, { auto: true });
        if (!started.ok) throw new Error(`the first take could not start (${started.code})`);

        if (firstClaim) {
            if (order && order.provider !== 'test') {
                await addUsage({ orders: 1 }).catch((error) => console.error('[Songs] order not counted:', error?.message || error));
                await checkUnderpayment({ order, orderId: oid });
            }
        }
        await markGranted(oid);
        return { ...base, ...(await cardSnapshot(pid)), granted: true };
    } catch (error) {
        const message = error?.message || String(error);
        console.error(`[Songs] grant failed for order ${oid}:`, message);
        queueAlert({
            title: 'Paid song could not be started',
            message: `Order ${oid.slice(0, 40)} (song) was paid, but starting it failed: ${message.slice(0, 300)}. The status poller retries automatically; check the song if it stays unstarted.`,
            level: 'critical',
            key: `song-grant-failed:${oid}`,
        });
        return { ...base, error: message };
    }
}

/**
 * A full refund of the payment that paid for a song: it comes off the card, its
 * files are deleted, its text is wiped and the owner is told. Safe to repeat
 * (the refund webhook is retried until it is acknowledged).
 * → { revoked, pageId?, reason? }
 */
export async function revokeSongOrder({ orderId }) {
    const song = await prisma.song.findUnique({ where: { orderId: String(orderId) } });
    if (!song) return { revoked: false, reason: 'no_song' };
    const result = await unpublishSong(song.id, { status: 'refunded' });
    queueAlert({
        title: 'Song refunded and removed',
        message: `Order ${String(orderId).slice(0, 40)} was refunded: song ${song.id} on card ${song.pageId} was taken off the card and its files and text deleted${result.filesDeleted ? '' : ' (R2 refused the file delete: the song cron retries it)'}.`,
        level: 'warning',
        key: `song-refunded:${orderId}`,
    });
    return { revoked: true, pageId: song.pageId };
}

/**
 * A simulated purchase (provider 'test'): a paid TEST order row, then the real
 * grant. No revenue event, no receipt email, not counted in the daily order cap.
 * The caller proves ownership first (requireOwnerOfSong).
 * → { orderId, grant }
 */
export async function mintTestSongOrder({ songId, pageId, region = 'IN', buyerContact = null }) {
    const price = priceOf('song', region);
    const orderId = `test_song_${crypto.randomBytes(8).toString('hex')}`;
    await prisma.premiumOrder.create({
        data: {
            provider: 'test',
            orderId,
            amount: price.minor,
            currency: price.currency,
            status: 'paid',
            paidAt: new Date(),
            tier: 'song',
            pageId,
            songId,
            buyerContact,
            // Nothing to send: marks the (non-existent) receipt as handled.
            receiptSentAt: new Date(),
        },
    });
    return { orderId, grant: await grantSongOrder({ orderId, songId, pageId }) };
}
