'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    createPremiumOrder,
    formatBuyerContact,
    openRazorpayCheckout,
    pollOrderStatus,
    saveBuyerContact,
    verifyPremiumPayment,
} from '@/lib/payments';
import { priceOf } from '@/lib/pricing';
import { track } from '@/lib/track';
import { isValidEmail } from '@/lib/utils';

/**
 * Checkout for "Their song" (the studio's Record button). The same ground rules
 * as the Birthday Pass and the plan buttons (usePassCheckout, useCardCheckout),
 * for an add-on bought for one song on one card.
 *
 * States: idle → creating → checkout → verifying → success | failed | pending | stuck
 *   - creating / checkout / verifying: the pay button is disabled (a double tap
 *     never makes a second order).
 *   - pending: Razorpay said yes but the song has not started yet (verify
 *     hiccup, VERIFY_UNKNOWN, a grant still landing). We never invite a retry:
 *     the order status is polled, and that poll also re-runs the grant.
 *   - stuck: still not started after that. Shows the payment ID and support.
 *
 * One unpaid order is reused (localStorage bgen_song_order_<songId>, 30
 * minutes): closing Razorpay, a decline or a reload reopens the same order, so
 * a late UPI approval and a retry can never both be charged. The order is
 * watched in the background while the sheet is open.
 *
 * useSongCheckout({ cardId, songId, region, getContact, onPaid })
 *   getContact() → { email } (optional: it only feeds the receipt and the
 *   "song is ready" email; a blank one is fine, a malformed one is refused).
 *   onPaid({ testMode, already }) runs once when the payment is confirmed (the
 *   studio then reloads the song and shows the booth).
 *
 * → { state, error, notice, pendingCopy, returnWait, paymentId, testMode, emailError,
 *     busy, locked, start(), clearEmailError(), reset() }
 *   error: { code, reason, charged:false } (code is the API's refusal code when
 *   it gave one: songs_paused, fully_booked, song_not_ready, not_owner, ...).
 */

export const SONG_BUSY_STATES = ['creating', 'checkout', 'verifying'];
const LOCKED_STATES = [...SONG_BUSY_STATES, 'pending', 'stuck'];
const ORDER_TTL_MS = 30 * 60 * 1000;
const POLL_INTERVAL_MS = 3000;
const PATH = '/songs/studio';

const IDLE = { state: 'idle', error: null, notice: null, pendingCopy: null, returnWait: false, paymentId: null, testMode: false };
const regionOfCurrency = (currency) => (String(currency || '').toUpperCase() === 'INR' ? 'IN' : 'INTL');
const safeLabel = (value) => String(value || 'failed').toLowerCase().replace(/[^a-z0-9_:-]+/g, '_').slice(0, 40);

function cleanReason(err) {
    const raw = String(err?.razorpay?.description || err?.message || 'Payment failed')
        .replace(/No money moved.*$/i, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.!]+$/, '');
    return raw || 'Payment failed';
}

const orderKey = (songId) => `bgen_song_order_${songId}`;

function readSavedOrder(songId) {
    if (typeof window === 'undefined' || !songId) return null;
    try {
        const o = JSON.parse(window.localStorage.getItem(orderKey(songId)) || 'null');
        if (!o || typeof o.orderId !== 'string' || typeof o.pollToken !== 'string' || !o.pollToken) return null;
        if (Date.now() - (Number(o.time) || 0) > ORDER_TTL_MS) return null;
        return o;
    } catch {
        return null;
    }
}

function saveOrder(songId, order, region) {
    try {
        window.localStorage.setItem(orderKey(songId), JSON.stringify({ orderId: order.orderId, pollToken: order.pollToken, region, time: Date.now() }));
    } catch { }
}

function clearOrder(songId) {
    try {
        window.localStorage.removeItem(orderKey(songId));
    } catch { }
}

/** Can the saved order be reopened as-is? → { paid } | { reusable, keyId, order } | null */
async function checkSavedOrder(saved, region) {
    try {
        const res = await fetch(`/api/premium/order/resume?orderId=${encodeURIComponent(saved.orderId)}&rt=${encodeURIComponent(saved.pollToken)}`, { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (!data?.success) return null;
        if (data.paid) return { paid: true };
        const o = data.order || {};
        if (!data.keyId || o.tier !== 'song' || o.repriced) return null;
        if (regionOfCurrency(o.currency) !== region || !(Number(o.amount) > 0)) return null;
        return {
            reusable: true,
            keyId: data.keyId,
            order: { orderId: saved.orderId, amount: o.amount, currency: o.currency, pollToken: saved.pollToken, tier: 'song' },
        };
    } catch {
        return null;
    }
}

export function useSongCheckout({ cardId, songId, region = 'IN', getContact, onPaid } = {}) {
    const [status, setStatus] = useState(IDLE);
    const [emailError, setEmailError] = useState('');

    const latest = useRef({});
    useEffect(() => {
        latest.current = { cardId, songId, region, getContact, onPaid };
    });
    const stateRef = useRef('idle');
    const runIdRef = useRef(0);
    const watchRef = useRef(null);
    const returnTrackedRef = useRef(-1);

    const patch = useCallback((next) => {
        // Mirror into the ref right away: a second tap must already see 'creating'.
        if (next && typeof next === 'object' && next.state) stateRef.current = next.state;
        setStatus((prev) => {
            const merged = typeof next === 'function' ? next(prev) : { ...prev, ...next };
            stateRef.current = merged.state;
            return merged;
        });
    }, []);

    const stopWatching = useCallback(() => {
        watchRef.current?.abort.abort();
        watchRef.current = null;
    }, []);

    const succeed = useCallback(({ testMode = false, already = false } = {}) => {
        if (stateRef.current === 'success') return;
        runIdRef.current += 1; // any run still in flight is over
        stopWatching();
        clearOrder(latest.current.songId);
        if (!testMode) { try { localStorage.setItem('bgen-paid-v1', '1'); } catch { } }
        patch({ ...IDLE, state: 'success', testMode });
        latest.current.onPaid?.({ testMode, already });
    }, [patch, stopWatching]);

    /** Poll the order until it is paid (the status poll also re-runs a grant that did not land). */
    const confirmPaid = useCallback(async (order, runId, { paymentId = null, attempts = 20 } = {}) => {
        patch({ ...IDLE, state: 'pending', pendingCopy: true, paymentId });
        let got = await pollOrderStatus(order.orderId, { token: order.pollToken, maxAttempts: attempts, intervalMs: POLL_INTERVAL_MS });
        if (runId !== runIdRef.current) return;
        if (got?.paid) {
            succeed({});
            return;
        }
        track('grant_stuck', { path: PATH, label: 'song' });
        patch((prev) => ({ ...prev, state: 'stuck', pendingCopy: null, paymentId: paymentId || prev.paymentId }));
        got = await pollOrderStatus(order.orderId, { token: order.pollToken, maxAttempts: 40, intervalMs: POLL_INTERVAL_MS });
        if (runId === runIdRef.current && got?.paid) succeed({});
    }, [patch, succeed]);

    const verifyAndFinish = useCallback(async (resp, order, runId, contact) => {
        const paymentId = typeof resp?.razorpay_payment_id === 'string' ? resp.razorpay_payment_id.slice(0, 40) : null;
        patch({ state: 'verifying', returnWait: false, paymentId });
        try {
            const res = await verifyPremiumPayment({
                provider: 'razorpay',
                orderId: resp.razorpay_order_id,
                paymentId: resp.razorpay_payment_id,
                signature: resp.razorpay_signature,
                tier: 'song',
                ...(formatBuyerContact(contact) ? { buyerContact: formatBuyerContact(contact) } : {}),
            });
            if (runId !== runIdRef.current) return;
            if (res?.success && res.tier === 'song') {
                succeed({});
                return;
            }
            await confirmPaid(order, runId, { paymentId });
        } catch {
            // The payment may have gone through (VERIFY_UNKNOWN, or a hiccup
            // after Razorpay said yes). Never invite a retry.
            if (runId !== runIdRef.current) return;
            await confirmPaid(order, runId, { paymentId });
        }
    }, [confirmPaid, patch, succeed]);

    const runCheckout = useCallback(async ({ order, keyId, contact, orderRegion, runId }) => {
        saveOrder(latest.current.songId, order, orderRegion);
        patch({ state: 'checkout', error: null, notice: null, pendingCopy: null, returnWait: false, paymentId: null });

        // Background poll: the buyer may approve in their UPI app while this tab
        // is frozen, and the Razorpay callback never fires.
        stopWatching();
        const abort = new AbortController();
        watchRef.current = { abort };
        const pollPaid = pollOrderStatus(order.orderId, { token: order.pollToken, signal: abort.signal, maxAttempts: 120, intervalMs: POLL_INTERVAL_MS })
            .then((r) => (r?.paid ? { kind: 'paid' } : new Promise(() => { })), () => new Promise(() => { }));

        const modal = openRazorpayCheckout({
            order,
            keyId,
            tier: 'song',
            region: orderRegion,
            buyerName: '',
            buyerEmail: contact.email || '',
            buyerPhone: '',
            onOpen: () => track('checkout_open', { path: PATH, label: 'song', ...(order.amount > 0 ? { amount: order.amount, currency: order.currency } : {}) }),
        }).then((resp) => ({ kind: 'resp', resp }), (err) => ({ kind: 'err', err }));

        const first = await Promise.race([modal, pollPaid]);
        if (runId !== runIdRef.current) return;

        if (first.kind === 'paid') {
            succeed({});
            return;
        }
        if (first.kind === 'resp') {
            stopWatching();
            await verifyAndFinish(first.resp, order, runId, contact);
            return;
        }

        const err = first.err;
        if (err?.code === 'DISMISSED') {
            // Most people close the modal to change their mind: hand the button
            // back. The order stays watched (a UPI approval can land minutes
            // later) and a retry reopens this order.
            track('checkout_dismiss', { path: PATH, label: 'song', ...(order.amount > 0 ? { amount: order.amount, currency: order.currency } : {}) });
            patch({ ...IDLE, notice: 'dismissed' });
            pollPaid.then((late) => {
                if (late?.kind === 'paid' && !abort.signal.aborted && stateRef.current === 'idle') succeed({});
            });
            return;
        }

        // An explicit decline or a checkout that never loaded: nothing moved.
        stopWatching();
        track('payment_failed', { path: PATH, label: safeLabel(err?.code), ...(order.amount > 0 ? { amount: order.amount, currency: order.currency } : {}) });
        patch({ ...IDLE, state: 'failed', error: { code: null, reason: cleanReason(err), charged: false } });
    }, [patch, stopWatching, succeed, verifyAndFinish]);

    const start = useCallback(async () => {
        if (LOCKED_STATES.includes(stateRef.current)) return;
        const { cardId: card, songId: song } = latest.current;
        if (!card || !song) return;
        const rgn = latest.current.region === 'INTL' ? 'INTL' : 'IN';

        const raw = latest.current.getContact?.() || {};
        const contact = { name: '', phone: '', email: String(raw.email || '').trim() };
        if (contact.email && !isValidEmail(contact.email)) {
            setEmailError('invalid');
            return;
        }
        setEmailError('');
        try { saveBuyerContact(contact); } catch { }

        const quote = priceOf('song', rgn);
        track('song_checkout_start', { path: PATH, cardId: card, ...(quote ? { amount: quote.minor, currency: quote.currency } : {}) });

        const runId = ++runIdRef.current;
        patch({ ...IDLE, state: 'creating' });

        // 1. An unpaid order from the last 30 minutes: never make a second one.
        const saved = readSavedOrder(song);
        if (saved && (!saved.region || saved.region === rgn)) {
            const check = await checkSavedOrder(saved, rgn);
            if (runId !== runIdRef.current) return;
            if (check?.paid) {
                await confirmPaid(saved, runId);
                return;
            }
            if (check?.reusable) {
                await runCheckout({ order: check.order, keyId: check.keyId, contact, orderRegion: rgn, runId });
                return;
            }
            // Not reusable (repriced, region switched): a fresh order.
        }

        let order;
        try {
            order = await createPremiumOrder(rgn, { tier: 'song', pageId: card, songId: song, buyerContact: formatBuyerContact(contact) });
        } catch (e) {
            if (runId !== runIdRef.current) return;
            if (e?.code === 'TEST_MODE') {
                // Keys absent (local dev / unconfigured only): a simulated purchase, no money.
                patch({ state: 'verifying' });
                try {
                    const res = await verifyPremiumPayment({ provider: 'test', tier: 'song', songId: song, pageId: card, region: rgn, buyerContact: formatBuyerContact(contact) });
                    if (runId !== runIdRef.current) return;
                    if (!res?.success) throw new Error('not started');
                    succeed({ testMode: true });
                } catch (inner) {
                    if (runId !== runIdRef.current) return;
                    patch({ ...IDLE, state: 'failed', error: { code: inner?.serverCode || null, reason: 'Test activation failed', charged: false } });
                }
                return;
            }
            if (e?.serverCode === 'already_paid') {
                succeed({ already: true });
                return;
            }
            track('order_failed', { path: PATH, label: safeLabel(e?.serverCode), ...(quote ? { amount: quote.minor, currency: quote.currency } : {}) });
            patch({ ...IDLE, state: 'failed', error: { code: e?.serverCode || null, reason: cleanReason(e), charged: false } });
            return;
        }
        if (runId !== runIdRef.current) return;
        await runCheckout({ order, keyId: order.keyId, contact, orderRegion: rgn, runId });
    }, [confirmPaid, patch, runCheckout, succeed]);

    // UPI round-trip: the buyer comes back from their UPI app while Razorpay is
    // still open. Say "Confirming with your bank…" instead of a frozen sheet.
    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState !== 'visible' || stateRef.current !== 'checkout') return;
            patch((prev) => (prev.state === 'checkout' && !prev.returnWait ? { ...prev, returnWait: true } : prev));
            if (returnTrackedRef.current === runIdRef.current) return;
            returnTrackedRef.current = runIdRef.current;
            track('checkout_return_wait', { path: PATH, label: 'song' });
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [patch]);

    // A payment that finished while this tab was asleep or reloaded still starts the song.
    useEffect(() => {
        const saved = readSavedOrder(songId);
        if (!saved) return undefined;
        let alive = true;
        (async () => {
            try {
                const res = await fetch(`/api/premium/order/status?orderId=${encodeURIComponent(saved.orderId)}&token=${encodeURIComponent(saved.pollToken)}`, { cache: 'no-store' });
                const data = res.ok ? await res.json().catch(() => null) : null;
                if (alive && data?.paid && stateRef.current === 'idle') succeed({});
            } catch { }
        })();
        return () => { alive = false; };
    }, [songId, succeed]);

    // Unmount: stop background polling. A payment in flight still lands server-side.
    useEffect(() => stopWatching, [stopWatching]);

    const reset = useCallback(() => {
        runIdRef.current += 1;
        stopWatching();
        patch({ ...IDLE });
    }, [patch, stopWatching]);

    return {
        ...status,
        emailError,
        busy: SONG_BUSY_STATES.includes(status.state),
        locked: LOCKED_STATES.includes(status.state),
        start,
        clearEmailError: () => setEmailError(''),
        reset,
    };
}

export default useSongCheckout;
