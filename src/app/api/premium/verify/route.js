import { NextResponse, after } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { parseBuyerEmail, sendReceiptForOrder } from '@/lib/email';
import { afterResponse, queueAlert } from '@/lib/alerts';
import { CARD_TIER_IDS, isTierId, tierFromNotesProduct } from '@/lib/pricing';
import {
    applyOrderGrant,
    applyTestGrant,
    checkDuplicatePassPayment,
    checkDuplicateUniversePayment,
    hasOrderGrant,
    mintUnlockToken,
    recordPaidEvent,
} from '@/lib/grants';
import { mintTestPass } from '@/lib/pass';
import { requireOwnerOfSong } from '@/lib/songs/auth';
import { cleanRowId } from '@/lib/songs/core';
import { mintTestSongOrder, songSaleBlocker } from '@/lib/songs/grant';
import { safeEqual } from '@/lib/premiumTokens';
import {
    TEST_KEYS_ON_PRODUCTION_ERROR,
    resolveRazorpayKeys,
    resolveRazorpaySecret,
    testKeysOnProductionSite,
    testPaymentsAllowed,
} from '@/lib/razorpayKeys';
import {
    boundToFromSnapshot,
    cleanBuyerContact,
    cleanPageId,
    cleanUniverseSnapshot,
    fetchRazorpayOrder,
    fitSnapshotUrl,
    normalizeBoundTo,
    snapshotHosts,
} from '@/lib/razorpayOrders';
import { warmOgImageForPage } from '@/lib/og-warm';

/** The worker purges this card's edge copy when a response carries the header. */
function purgeHeader(grant) {
    return grant?.changed && grant.pageId ? { 'x-bgen-purge-card': grant.pageId } : undefined;
}

/** A plan change reframes the card's link preview: re-render it after the response. */
function warmAfterGrant(request, grant) {
    if (!request || !grant?.changed || !grant.pageId) return;
    try {
        after(() => warmOgImageForPage(request, grant.pageId));
    } catch { }
}

/**
 * POST /api/premium/verify — confirm a payment and switch on what was bought.
 *
 * provider 'razorpay' { orderId, paymentId, signature, pageId?, snapshotUrl?, tier? }
 *   1. HMAC-verifies the signature (402 on mismatch, 503 without a secret).
 *   2. Reads OUR order row: its tier and pageId win. A different client
 *      pageId is ignored (one payment can never upgrade a second card). If
 *      the row is missing, tier/pageId/boundTo/amount are recovered from
 *      Razorpay; the client's tier is never trusted and amount 0 is never
 *      written. A payment whose notes name a product that is not ours is not
 *      ours to record: 400.
 *   3. Marks the row paid (idempotent) and mints the magic-link unlockKey.
 *   4. applyOrderGrant(): plan only goes up, once per order (grantedAt).
 *   5. premium_paid is recorded once, on the transition to paid (minor
 *      units + currency + tier + card).
 *   A song order ('song') names the Song it paid for (the row's songId; Razorpay
 *   notes.songId when the row is recovered): applyOrderGrant starts that song's
 *   first take instead of raising a plan (lib/songs/grant.js). Its card is the
 *   song's own, and its `unlock_` key never opens the Love Letter Universe.
 *   A Birthday Pass ('pass') takes the same path with no card: its key is
 *   `pass_<48 hex>` (mintUnlockToken('pass')), a pageId from the client is
 *   ignored, nothing is granted on any card here (lib/pass.js redeems it per
 *   card), and the receipt email carries the pass link.
 *   The body may carry buyerContact: with a valid signature it replaces the
 *   order's receipt address (a reopened order keeps the address typed when
 *   it was created) until the receipt has been claimed.
 *   → { success, testMode:false, isVip, plan, tier, pageId, songId?,
 *       unlockKey | receiptKept:false, grantFailed? }
 *   pageId stays in the response: worker.js purges the card's edge cache
 *   from it, and a grant that changed the card also sets x-bgen-purge-card.
 *   grantFailed:true means paid but not switched on yet; the UI
 *   keeps polling /api/premium/order/status, which retries the grant.
 *
 *   403 test_keys_on_production: a deployed build serving the live site with
 *   rzp_test_ keys never marks anything paid (it shares the live database).
 *   409 refunded: a refunded order is never marked paid again by a replay.
 *
 * provider 'key' { key: 'unlock_…', to? } — validates a magic link. A link
 *   bought for one recipient (boundTo) does not unlock another `to`. Orders
 *   made from 2026-12-01 IST on must be bound; an unbound one never opens
 *   (run scripts/backfill-boundto.js). Only older rows are accepted unbound. A
 *   database failure answers 503 { success:false, retry:true } (the client
 *   keeps the key and says "try again"), never "this link is not valid".
 *
 * provider 'test' { pageId?, tier?, region?, buyerContact?, songId? } — simulated purchase. Only
 *   outside production, or with ALLOW_TEST_PAYMENTS=1. 403 otherwise.
 *   → { success, testMode:true, isVip, pageId, tier, plan }
 *   tier 'song' needs the card owner's `x-edit-token` and a songId: it writes
 *   a paid TEST order and starts the song's first take (the real grant, no
 *   revenue event, no receipt) → { ..., songId, orderId } or the song's refusal.
 *   tier 'pass' instead mints a paid TEST pass (provider 'test' on the row,
 *   no revenue event, no receipt) and returns its unlockKey, so the /pass
 *   flow can be exercised without Razorpay keys.
 */

function bad(msg, status = 400) {
    return NextResponse.json({ success: false, error: msg }, { status });
}

/** A transient server failure: the client must not treat it as a "no". */
function retryLater(msg) {
    return NextResponse.json({ success: false, retry: true, error: msg }, { status: 503 });
}

/**
 * The payment already happened: never refuse, keep whole parameters only, and
 * only a /premium link on this site (anything else is dropped, not rejected).
 */
function cleanSnapshot(value, request) {
    const fitted = fitSnapshotUrl(value);
    return fitted ? cleanUniverseSnapshot(fitted, { allowedHosts: snapshotHosts(request) }) : null;
}

/**
 * Should a verify-time snapshot replace what the row holds? The order-time
 * snapshot is the one that matches `boundTo`, so it is only replaced by a
 * snapshot for the same recipient (a fresher edit of the same letter), and
 * otherwise only filled when the row has none. A resumed checkout opened on a
 * bare /premium page would otherwise overwrite the paid link with one for the
 * default name, and the receipt email would carry a link that never opens.
 */
function snapshotFits(snapshotUrl, existing) {
    if (!snapshotUrl) return false;
    if (!existing?.snapshotUrl) return true;
    const bound = normalizeBoundTo(existing.boundTo || '');
    if (!bound) return false;
    try {
        const to = new URL(snapshotUrl, 'https://birthdaygen.local').searchParams.get('to');
        return normalizeBoundTo(to || '') === bound;
    } catch {
        return false;
    }
}

const ORDER_SELECT = {
    snapshotUrl: true,
    status: true,
    unlockToken: true,
    pageId: true,
    tier: true,
    grantedAt: true,
    boundTo: true,
    amount: true,
    currency: true,
    songId: true,
};

/**
 * Mark the order paid. → { row, transitioned } (row null when nothing could be
 * persisted). `transitioned` is true for exactly one caller per order (this
 * request, a replay, or the webhook), which keeps premium_paid single.
 */
async function markOrderPaid({ orderId, paymentId, existing, recovered, tier, pageId, songId, snapshotUrl }) {
    const now = new Date();
    // The recipient the key is bound to: Razorpay's notes (recovered rows),
    // else the `to` of the snapshot. An existing row that never got one (made
    // before boundTo was required) is bound now, once.
    const boundTo = tier === 'universe' || !tier
        ? recovered?.boundTo || boundToFromSnapshot(existing?.snapshotUrl) || boundToFromSnapshot(snapshotUrl) || null
        : null;
    const bindBoundTo = existing && !existing.boundTo && boundTo ? boundTo : null;
    // A page is bound at most once: only while the row has none (conditional
    // write below), so two racing replays with different client pageIds can
    // never both bind, and a later one can never overwrite the first.
    const bindPageId = pageId && !cleanPageId(existing?.pageId) ? pageId : null;
    const snap = snapshotFits(snapshotUrl, existing) ? { snapshotUrl } : {};
    let transitioned = false;

    if (!existing && recovered) {
        try {
            await prisma.premiumOrder.create({
                data: {
                    orderId,
                    paymentId,
                    amount: recovered.amount,
                    currency: recovered.currency,
                    status: 'paid',
                    paidAt: now,
                    unlockToken: mintUnlockToken(tier || 'universe'),
                    pageId: pageId || null,
                    tier: tier || 'universe',
                    ...(songId ? { songId } : {}),
                    ...(boundTo ? { boundTo } : {}),
                    ...snap,
                },
            });
            transitioned = true;
        } catch (err) {
            // P2002: the webhook created the row a moment ago. Fall through
            // and treat it as an existing row.
            if (err?.code !== 'P2002') throw err;
        }
    } else if (existing && existing.status !== 'paid') {
        const res = await prisma.premiumOrder.updateMany({
            where: { orderId, status: { notIn: ['paid', 'refunded'] } },
            data: {
                paymentId,
                status: 'paid',
                paidAt: now,
                unlockToken: existing.unlockToken || mintUnlockToken(tier || 'universe'),
                ...snap,
            },
        });
        transitioned = res.count === 1;
    }

    if (!existing && !recovered) return { row: null, transitioned: false };

    if (bindPageId) {
        await prisma.premiumOrder.updateMany({ where: { orderId, pageId: null }, data: { pageId: bindPageId } });
    }
    if (bindBoundTo) {
        await prisma.premiumOrder.updateMany({ where: { orderId, boundTo: null }, data: { boundTo: bindBoundTo } });
    }

    if (!transitioned) {
        // Already paid (a replay, or the webhook won the race). Keep the first
        // paidAt and token; only fill what is missing.
        if (snap.snapshotUrl) {
            // The row may have gained a snapshot since `existing` was read
            // (the webhook); only fill it when it is still empty, unless this
            // one is for the same bound recipient.
            const where = existing?.snapshotUrl ? { orderId } : { orderId, snapshotUrl: null };
            await prisma.premiumOrder.updateMany({ where, data: snap });
        }
        await prisma.premiumOrder.updateMany({
            where: { orderId, status: 'paid', unlockToken: null },
            data: { unlockToken: mintUnlockToken(tier || 'universe') },
        });
    }

    const row = await prisma.premiumOrder.findUnique({
        where: { orderId },
        select: { unlockToken: true, amount: true, currency: true, pageId: true, status: true },
    });
    return { row, transitioned };
}

async function verifyRazorpay(body, request) {
    const { orderId, paymentId, signature } = body || {};
    const secret = resolveRazorpaySecret();
    if (!secret) return bad('Card verification is not connected yet (missing RAZORPAY_KEY_SECRET).', 503);
    if (testKeysOnProductionSite()) {
        return NextResponse.json(
            { success: false, code: 'test_keys_on_production', error: TEST_KEYS_ON_PRODUCTION_ERROR },
            { status: 403 }
        );
    }
    if (!orderId || !paymentId || !signature) return bad('Incomplete payment details.');

    const oid = String(orderId);
    const pid = String(paymentId);
    const expected = crypto.createHmac('sha256', secret).update(`${oid}|${pid}`).digest('hex');
    if (!safeEqual(expected, String(signature))) return bad('Verification failed.', 402);

    const clientPageId = cleanPageId(body?.pageId);

    // 1. Our record of the order.
    let existing = null;
    let lookupFailed = false;
    try {
        existing = await prisma.premiumOrder.findUnique({ where: { orderId: oid }, select: ORDER_SELECT });
    } catch (dbError) {
        lookupFailed = true;
        console.error('PremiumOrder lookup failed (verify):', dbError?.message || dbError);
    }

    // 2. Missing row: recover the truth from Razorpay (tier from notes.product,
    //    pageId from notes.pageId, the real amount and currency).
    let recovered = null;
    if (!existing && !lookupFailed) {
        const { keyId } = resolveRazorpayKeys();
        const rz = await fetchRazorpayOrder(oid, { keyId, secret });
        const minor = rz ? (rz.amount_paid > 0 ? rz.amount_paid : rz.amount) : 0;
        if (rz && minor > 0 && rz.currency) {
            const noteTier = tierFromNotesProduct(rz.notes?.product);
            if (!noteTier) {
                // A payment on our Razorpay account for something that is not a
                // BirthdayGen product (another app, a manual link): never mint a
                // key or a receipt for it.
                console.warn(`Verify: order ${oid.slice(0, 40)} is not a BirthdayGen product (notes.product=${String(rz.notes?.product || '').slice(0, 60)}); ignoring.`);
                return bad('This payment is not for a BirthdayGen purchase.', 400);
            }
            recovered = {
                tier: noteTier,
                // A pass is the buyer's, never bound to a card.
                pageId: noteTier === 'pass' ? null : cleanPageId(rz.notes?.pageId),
                songId: noteTier === 'song' ? cleanRowId(rz.notes?.songId) : null,
                boundTo: noteTier === 'universe' ? normalizeBoundTo(rz.notes?.boundTo) : null,
                amount: minor,
                currency: rz.currency,
            };
        }
    }

    // A refunded order is final: a replayed signature must never re-open it.
    if (existing?.status === 'refunded') {
        return NextResponse.json(
            { success: false, code: 'refunded', error: 'This payment was refunded, so it no longer unlocks anything.' },
            { status: 409 }
        );
    }

    const tier = existing
        ? (isTierId(existing.tier) ? existing.tier : 'universe')
        : recovered ? recovered.tier : null;
    // Only the universe keeps a snapshot (it becomes the paid magic link).
    const snapshotUrl = tier === 'universe' ? cleanSnapshot(body?.snapshotUrl, request) : null;

    // 3. Which card. The row (or Razorpay notes) is authoritative; a client
    //    pageId is used only when neither has one and nothing was granted yet.
    //    A Birthday Pass never has a card: whatever the client sends is dropped.
    const isPass = tier === 'pass';
    const boundPageId = isPass ? null : cleanPageId(existing?.pageId) || recovered?.pageId || null;
    let effectivePageId = boundPageId;
    if (boundPageId && clientPageId && clientPageId !== boundPageId) {
        console.warn(`Verify: ignoring client pageId ${clientPageId} for order ${oid.slice(0, 40)} (bound to ${boundPageId}).`);
    }
    if (!isPass && !boundPageId && clientPageId && (existing || recovered) && !existing?.grantedAt) {
        effectivePageId = clientPageId;
    }

    // 4. Mark paid + mint the magic link. unlockKey is returned ONLY if it
    //    was persisted: a key that never reached the DB is a dead link.
    let unlockKey = null;
    let amount = existing?.amount ?? recovered?.amount ?? null;
    let currency = existing?.currency ?? recovered?.currency ?? null;
    let transitioned = false;
    let reconcileFailed = false;
    if (!existing && !recovered) {
        reconcileFailed = true;
        console.error(`Verify: paid order ${oid.slice(0, 40)} has no local row and Razorpay could not be reached; waiting for the webhook.`);
        queueAlert({
            title: 'Paid order could not be reconciled',
            message: `Order ${oid.slice(0, 40)} (payment ${pid.slice(0, 40)}) passed signature verification but has no PremiumOrder row, and the Razorpay order lookup failed. The webhook should reconcile it; if not, check the Razorpay dashboard.`,
            level: 'critical',
            key: `unreconciled:${oid}`,
        });
    } else {
        try {
            const marked = await markOrderPaid({
                orderId: oid,
                paymentId: pid,
                existing,
                recovered,
                tier,
                pageId: effectivePageId,
                songId: recovered?.songId || null,
                snapshotUrl,
            });
            transitioned = marked.transitioned;
            if (marked.row?.unlockToken && marked.row.status === 'paid') unlockKey = marked.row.unlockToken;
            if (marked.row) {
                amount = marked.row.amount;
                currency = marked.row.currency;
                // The stored binding is final (a racing replay may have bound
                // first): grant only the card the row points at.
                const storedPageId = isPass ? null : cleanPageId(marked.row.pageId);
                if (storedPageId && storedPageId !== effectivePageId) {
                    console.warn(`Verify: order ${oid.slice(0, 40)} is bound to ${storedPageId}; ignoring ${effectivePageId || 'no page'}.`);
                    effectivePageId = storedPageId;
                }
            }
        } catch (dbError) {
            console.error('PremiumOrder mark-paid failed (verify):', dbError?.message || dbError);
        }
    }

    // 5. Switch the card on (never for the universe; never downgrades).
    let grant = null;
    if (tier && hasOrderGrant(tier) && effectivePageId) {
        grant = await applyOrderGrant({ orderId: oid, tier, pageId: effectivePageId, songId: existing?.songId || recovered?.songId || null });
        warmAfterGrant(request, grant);
    }
    const grantFailed = reconcileFailed || !!grant?.error;

    // 6. Revenue event, once per order (isolated — never breaks verify).
    if (transitioned) {
        await recordPaidEvent({ orderId: oid, tier, amount, currency, pageId: effectivePageId });
        if (tier === 'universe') afterResponse(() => checkDuplicateUniversePayment(oid));
        if (isPass) afterResponse(() => checkDuplicatePassPayment(oid));
    }

    // 7. The address typed on THIS checkout (a reopened order keeps the one it
    //    was created with). Only a verified payer gets here, and only until the
    //    receipt has been claimed, so it goes to the address the buyer saw.
    const typedContact = cleanBuyerContact(body?.buyerContact);
    if (typedContact && parseBuyerEmail(typedContact) && (existing || recovered)) {
        try {
            await prisma.premiumOrder.updateMany({
                where: { orderId: oid, receiptSentAt: null },
                data: { buyerContact: typedContact },
            });
        } catch (dbError) {
            console.error('PremiumOrder contact update failed (verify):', dbError?.message || dbError);
        }
    }

    // Payment receipt, sent after the response so checkout never waits
    // on Resend. Idempotent per order (`receiptSentAt` claim).
    try {
        after(() => sendReceiptForOrder(oid).catch((err) => {
            console.error('Receipt send failed (verify):', err?.message || err);
        }));
    } catch (err) {
        console.error('Receipt scheduling failed (verify):', err?.message || err);
    }

    return NextResponse.json({
        success: true,
        testMode: false,
        isVip: !!grant?.paid,
        plan: grant?.plan ?? null,
        tier,
        pageId: effectivePageId,
        ...(tier === 'song' && (grant?.songId || existing?.songId || recovered?.songId)
            ? { songId: grant?.songId || existing?.songId || recovered?.songId }
            : {}),
        // unlockKey present ⟺ receipt persisted. Absent ⟺ session-only
        // unlock; the client must say so honestly (see receiptKept).
        ...(unlockKey ? { unlockKey } : { receiptKept: false }),
        ...(grantFailed ? { grantFailed: true } : {}),
    }, { headers: purgeHeader(grant) });
}

// Card orders made before the revamp could open /premium with their key
// (the old ₹29 card and ₹49 universe shared one unlock check). Those keys keep
// working; card keys minted from the revamp on unlock only their own card.
const CARD_KEY_UNIVERSE_CUTOFF = new Date('2026-12-01T00:00:00+05:30'); // midnight IST

function createdBeforeCutoff(row) {
    const created = row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
    return created < CARD_KEY_UNIVERSE_CUTOFF;
}

function cardKeyBlockedFromUniverse(row) {
    // A song order's key was never a universe key, whatever its date.
    if (row?.tier === 'song') return true;
    if (!row?.tier || !CARD_TIER_IDS.includes(row.tier)) return false;
    return !createdBeforeCutoff(row);
}

async function verifyKey(body) {
    // Magic-link / remembered-device check. Key format is enforced
    // (unlock_ + 48 hex chars) before touching the DB.
    const key = String(body?.key || '');
    if (!/^unlock_[0-9a-f]{48}$/.test(key)) {
        return NextResponse.json({ success: false, error: 'This link doesn’t look right.' }, { status: 200 });
    }
    try {
        const row = await prisma.premiumOrder.findUnique({
            where: { unlockToken: key },
            select: { orderId: true, status: true, receiptSentAt: true, boundTo: true, tier: true, createdAt: true },
        });
        // Tokens are minted only on successful payment, so a matching
        // row means paid. Status check keeps future states (refunded…)
        // honest without a second migration.
        if (row && row.status === 'paid' && cardKeyBlockedFromUniverse(row)) {
            // A ₹49 card upgrade is not a ₹99 Love Letter Universe.
            return NextResponse.json({ success: false, error: 'This link belongs to a birthday card upgrade, not the Love Letter Universe.' }, { status: 200 });
        }
        if (row && row.status === 'paid') {
            // A link bought for one recipient does not unlock a universe made
            // for someone else. A check without a name never passes a bound
            // key (it cannot be matched to anyone).
            const to = typeof body?.to === 'string' ? body.to.trim() : '';
            if (row.boundTo) {
                if (normalizeBoundTo(to) !== row.boundTo) {
                    return NextResponse.json({ success: false, error: 'This link was made for someone else.' }, { status: 200 });
                }
            } else if (!createdBeforeCutoff(row)) {
                // Only rows from before the cutoff are accepted unbound (the
                // old key opened any universe). A newer unbound row was rebuilt
                // before binding existed: without a recipient it would unlock
                // EVERY universe, so it does not open until it is repaired.
                queueAlert({
                    title: 'A paid link has no recipient binding',
                    message: `Order ${String(row.orderId).slice(0, 40)} (tier ${row.tier || 'universe'}) is paid but has no boundTo, so its magic link was refused. Run scripts/backfill-boundto.js, or set boundTo by hand, then ask the buyer to retry.`,
                    level: 'warning',
                    key: `unbound-key:${row.orderId}`,
                    throttleMs: 6 * 60 * 60 * 1000,
                });
                return NextResponse.json({ success: false, error: 'This link needs a quick fix from us. WhatsApp us your payment ID and we will sort it out.' }, { status: 200 });
            }
            // Safety net: if the webhook/verify trigger never ran, a
            // later magic-link open still sends the receipt. The
            // `receiptSentAt` claim keeps this idempotent.
            if (!row.receiptSentAt) {
                try {
                    after(() => sendReceiptForOrder(row.orderId).catch((err) => {
                        console.error('Receipt send failed (key verify):', err?.message || err);
                    }));
                } catch (err) {
                    console.error('Receipt scheduling failed (key verify):', err?.message || err);
                }
            }
            return NextResponse.json({ success: true, testMode: false });
        }
    } catch (dbError) {
        // Not a "no": the link may be perfectly valid. Say so, and let the
        // client keep the key instead of showing the wrong-link state.
        console.error('Premium key check failed (pending migration?):', dbError?.message || dbError);
        return retryLater('We could not check this link just now. Please try again in a moment.');
    }
    return NextResponse.json({ success: false, error: 'This link is no longer valid.' }, { status: 200 });
}

/** A simulated song purchase: only the owner of the card the song is on may make one. */
async function verifyTestSong(body, request) {
    const owner = await requireOwnerOfSong(request, body?.songId, body);
    if (!owner.ok) return owner.response;
    const { song } = owner;
    const blocker = songSaleBlocker(song);
    if (blocker) return NextResponse.json({ success: false, code: blocker, error: 'This song cannot be bought now.' }, { status: 409 });
    let test;
    try {
        test = await mintTestSongOrder({
            songId: song.id,
            pageId: song.pageId,
            region: body?.region === 'INTL' ? 'INTL' : 'IN',
            buyerContact: cleanBuyerContact(body?.buyerContact),
        });
    } catch (error) {
        console.error('Test song order failed (verify):', error?.message || error);
        return retryLater('Could not create the test song order.');
    }
    const { grant, orderId } = test;
    if (!grant.granted && !grant.alreadyGranted) {
        // Never started (already paid, deleted, or a transient failure): say why.
        const code = grant.reason || 'grant_failed';
        return NextResponse.json({ success: false, code, error: 'The song could not be started.' }, { status: grant.error ? 503 : 409 });
    }
    return NextResponse.json({
        success: true,
        testMode: true,
        isVip: false,
        pageId: song.pageId,
        tier: 'song',
        plan: null,
        songId: song.id,
        orderId,
    });
}

async function verifyTest(body, request) {
    if (!testPaymentsAllowed()) {
        return bad('Test mode is disabled.', 403);
    }
    const testTier = isTierId(body?.tier) ? body.tier : 'card_vip';
    if (testTier === 'pass') {
        // A simulated Birthday Pass: a paid TEST order and its key, so the
        // /pass page can be walked through without Razorpay keys.
        const test = await mintTestPass({
            region: body?.region === 'INTL' ? 'INTL' : 'IN',
            buyerContact: cleanBuyerContact(body?.buyerContact),
        });
        if (!test) return retryLater('Could not create the test pass.');
        return NextResponse.json({
            success: true,
            testMode: true,
            isVip: false,
            pageId: null,
            tier: 'pass',
            plan: null,
            unlockKey: test.unlockKey,
        });
    }
    if (testTier === 'song') return verifyTestSong(body, request);
    const testPageId = cleanPageId(body?.pageId);
    let grant = null;
    if (testPageId) {
        grant = await applyTestGrant({ pageId: testPageId, tier: testTier });
        warmAfterGrant(request, grant);
    }
    return NextResponse.json({
        success: true,
        testMode: true,
        isVip: !!grant?.paid,
        pageId: testPageId,
        tier: testTier,
        plan: grant?.plan ?? null,
    });
}

export async function POST(request) {
    try {
        const body = await request.json().catch(() => ({}));
        const provider = body?.provider;

        if (provider === 'razorpay') return await verifyRazorpay(body, request);
        if (provider === 'key') return await verifyKey(body);
        if (provider === 'test') return await verifyTest(body, request);

        return bad('Unknown provider.');
    } catch (error) {
        // After a real payment this must never read as "failed, pay again":
        // retry:true makes the client keep polling and show the support path.
        console.error('Premium verify error:', error?.message || error);
        return retryLater('We could not confirm this just now. If money left your account, do not pay again: it will unlock on its own, or WhatsApp us your payment ID.');
    }
}
