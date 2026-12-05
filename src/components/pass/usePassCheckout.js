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
import { isPassKey } from '@/lib/passKey';
import { storePass } from '@/lib/passClient';
import { priceOf } from '@/lib/pricing';
import { track } from '@/lib/track';
import { isValidEmail } from '@/lib/utils';

/**
 * Checkout for the Birthday Pass (the /pass page). Same ground rules as the
 * per-card checkout (useCardCheckout), for a product with no card behind it.
 *
 * States: idle → creating → checkout → verifying → success | failed | pending | stuck
 *   - creating / checkout / verifying: the pay button is disabled (never a
 *     second order from a double tap).
 *   - pending: Razorpay said yes but the key has not come back yet (verify
 *     hiccup, VERIFY_UNKNOWN). We never invite a retry: we poll the order
 *     status, which hands the key over as soon as the payment is recorded.
 *   - stuck: still no key after that. Shows the payment ID and support; the
 *     order stays saved, so opening /pass again picks it up.
 *
 * One unpaid order is reused (localStorage bgen-pass-order-v1, 30 minutes):
 * a retry after closing Razorpay, a decline or a reload reopens the same
 * order instead of making a second one, so a late UPI approval and a retry
 * can never both be charged. The order is watched in the background while
 * the modal is open: mobile browsers often kill the callback while the buyer
 * approves in their UPI app, and the webhook still records the payment.
 *
 * The pass key is the product. On success it is saved to this browser
 * (storePass) and handed to onSuccess(key, { testMode }).
 *
 * usePassCheckout({ region, getContact, onSuccess })
 *   getContact() → the buyer's { name, email, phone }. The email is REQUIRED
 *   (the pass link is emailed there); the server refuses a pass order without one.
 *
 * → { state, error, notice, pendingCopy, returnWait, paymentId, unlockKey, testMode,
 *     emailError, busy, locked, start(), clearEmailError() }
 */

export const PASS_BUSY_STATES = ['creating', 'checkout', 'verifying'];
const LOCKED_STATES = [...PASS_BUSY_STATES, 'pending', 'stuck'];
const ORDER_KEY = 'bgen-pass-order-v1';
const ORDER_TTL_MS = 30 * 60 * 1000;
const POLL_INTERVAL_MS = 3000;
const PATH = '/pass';

export const PASS_PENDING_COPY = 'Payment received by Razorpay. Getting your pass…';
export const PASS_DISMISSED_NOTICE = 'Checkout closed. Nothing is charged unless you finished paying. If you approved it in your UPI app, your pass shows up here by itself.';

const IDLE = { state: 'idle', error: null, notice: null, pendingCopy: null, returnWait: false, paymentId: null, unlockKey: null, testMode: false };
const regionOfCurrency = (currency) => (String(currency || '').toUpperCase() === 'INR' ? 'IN' : 'INTL');

function cleanReason(err) {
    const raw = String(err?.razorpay?.description || err?.message || 'Payment failed')
        .replace(/No money moved.*$/i, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.!]+$/, '');
    return raw || 'Payment failed';
}

/* ── The one saved unpaid order ──────────────────────────────────────────── */

function readSavedOrder() {
    if (typeof window === 'undefined') return null;
    try {
        const o = JSON.parse(window.localStorage.getItem(ORDER_KEY) || 'null');
        if (!o || typeof o.orderId !== 'string' || typeof o.pollToken !== 'string' || !o.pollToken) return null;
        if (Date.now() - (Number(o.time) || 0) > ORDER_TTL_MS) return null;
        return o;
    } catch {
        return null;
    }
}

function saveOrder(order, region) {
    try {
        window.localStorage.setItem(ORDER_KEY, JSON.stringify({ orderId: order.orderId, pollToken: order.pollToken, region, time: Date.now() }));
    } catch { }
}

function clearOrder() {
    try {
        window.localStorage.removeItem(ORDER_KEY);
    } catch { }
}

/** One status read. → { paid, unlockKey } | null */
async function readOrderStatus(order) {
    if (!order?.orderId || !order?.pollToken) return null;
    try {
        const res = await fetch(`/api/premium/order/status?orderId=${encodeURIComponent(order.orderId)}&token=${encodeURIComponent(order.pollToken)}`, { cache: 'no-store' });
        if (!res.ok) return null;
        const data = await res.json().catch(() => null);
        return data && typeof data === 'object' ? data : null;
    } catch {
        return null;
    }
}

/** Can the saved order be reopened as-is? → { paid, unlockKey } | { reusable, keyId, order } | null */
async function checkSavedOrder(saved, region) {
    try {
        const res = await fetch(`/api/premium/order/resume?orderId=${encodeURIComponent(saved.orderId)}&rt=${encodeURIComponent(saved.pollToken)}`, { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (!data?.success) return null;
        if (data.paid) return { paid: true };
        const o = data.order || {};
        if (!data.keyId || o.tier !== 'pass' || o.repriced) return null;
        if (regionOfCurrency(o.currency) !== region || !(Number(o.amount) > 0)) return null;
        return {
            reusable: true,
            keyId: data.keyId,
            order: { orderId: saved.orderId, amount: o.amount, currency: o.currency, pollToken: saved.pollToken, tier: 'pass' },
        };
    } catch {
        return null;
    }
}

export function usePassCheckout({ region = 'IN', getContact, onSuccess } = {}) {
    const [status, setStatus] = useState(IDLE);
    const [emailError, setEmailError] = useState('');

    const latest = useRef({});
    useEffect(() => {
        latest.current = { region, getContact, onSuccess };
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

    const succeed = useCallback((unlockKey, { testMode = false, order = null } = {}) => {
        if (stateRef.current === 'success' || !isPassKey(unlockKey)) return;
        runIdRef.current += 1; // any run still in flight is over
        stopWatching();
        clearOrder();
        storePass(unlockKey);
        // SupportButton shows the donation button only to people who paid.
        if (!testMode) { try { localStorage.setItem('bgen-paid-v1', '1'); } catch { } }
        // The amount the buyer actually paid: the order's own, else today's price in its region.
        const paidRegion = order?.currency ? regionOfCurrency(order.currency) : order?.region || latest.current.region;
        const quote = priceOf('pass', paidRegion);
        track('pass_success', {
            path: PATH,
            label: 'pass',
            ...(!testMode && quote ? { amount: order?.amount > 0 ? order.amount : quote.minor, currency: order?.currency || quote.currency } : {}),
        });
        patch({ ...IDLE, state: 'success', unlockKey, testMode });
        latest.current.onSuccess?.(unlockKey, { testMode });
    }, [patch, stopWatching]);

    /** Poll the order until its key arrives (the status route hands it over once the payment is recorded). */
    const confirmKey = useCallback(async (order, runId, { paymentId = null, copy = PASS_PENDING_COPY, attempts = 20 } = {}) => {
        patch({ ...IDLE, state: 'pending', pendingCopy: copy, paymentId });
        let got = await pollOrderStatus(order.orderId, { token: order.pollToken, maxAttempts: attempts, intervalMs: POLL_INTERVAL_MS });
        if (runId !== runIdRef.current) return;
        if (got?.unlockKey) {
            succeed(got.unlockKey, { order });
            return;
        }
        track('grant_stuck', { path: PATH, label: 'pass' });
        patch((prev) => ({ ...prev, state: 'stuck', pendingCopy: null, paymentId: paymentId || prev.paymentId }));
        got = await pollOrderStatus(order.orderId, { token: order.pollToken, maxAttempts: 40, intervalMs: POLL_INTERVAL_MS });
        if (runId === runIdRef.current && got?.unlockKey) succeed(got.unlockKey, { order });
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
                tier: 'pass',
                ...(formatBuyerContact(contact) ? { buyerContact: formatBuyerContact(contact) } : {}),
            });
            if (runId !== runIdRef.current) return;
            if (isPassKey(res?.unlockKey)) {
                succeed(res.unlockKey, { order });
                return;
            }
            await confirmKey(order, runId, { paymentId });
        } catch {
            // The payment may have gone through (VERIFY_UNKNOWN, or a server
            // hiccup after Razorpay said yes). Never invite a retry.
            if (runId !== runIdRef.current) return;
            await confirmKey(order, runId, { paymentId });
        }
    }, [confirmKey, patch, succeed]);

    const runCheckout = useCallback(async ({ order, keyId, contact, orderRegion, runId }) => {
        saveOrder(order, orderRegion);
        patch({ state: 'checkout', error: null, notice: null, pendingCopy: null, returnWait: false, paymentId: null });

        // Background poll: the buyer may approve in their UPI app while this
        // tab is frozen, and the Razorpay callback never fires.
        stopWatching();
        const abort = new AbortController();
        watchRef.current = { abort };
        const pollPaid = pollOrderStatus(order.orderId, { token: order.pollToken, signal: abort.signal, maxAttempts: 120, intervalMs: POLL_INTERVAL_MS })
            .then((r) => (r?.unlockKey ? { kind: 'paid', key: r.unlockKey } : new Promise(() => { })), () => new Promise(() => { }));

        const modal = openRazorpayCheckout({
            order,
            keyId,
            tier: 'pass',
            region: orderRegion,
            buyerName: contact.name || '',
            buyerEmail: contact.email || '',
            buyerPhone: contact.phone || '',
            onOpen: () => track('checkout_open', { path: PATH, label: 'pass', ...(order.amount > 0 ? { amount: order.amount, currency: order.currency } : {}) }),
        }).then((resp) => ({ kind: 'resp', resp }), (err) => ({ kind: 'err', err }));

        const first = await Promise.race([modal, pollPaid]);
        if (runId !== runIdRef.current) return;

        if (first.kind === 'paid') {
            succeed(first.key, { order });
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
            // later and still shows the pass), and a retry reopens this order.
            track('checkout_dismiss', { path: PATH, label: 'pass', ...(order.amount > 0 ? { amount: order.amount, currency: order.currency } : {}) });
            patch({ ...IDLE, notice: PASS_DISMISSED_NOTICE });
            pollPaid.then((late) => {
                if (late?.kind === 'paid' && !abort.signal.aborted && stateRef.current === 'idle') succeed(late.key, { order });
            });
            return;
        }

        // An explicit decline or a checkout that never loaded: nothing moved.
        // The order stays saved, so Try again reopens it.
        stopWatching();
        track('payment_failed', { path: PATH, label: String(err?.code || 'failed').toLowerCase().replace(/[^a-z0-9_:-]+/g, '_').slice(0, 40), ...(order.amount > 0 ? { amount: order.amount, currency: order.currency } : {}) });
        patch({ ...IDLE, state: 'failed', error: { reason: cleanReason(err), charged: false } });
    }, [patch, stopWatching, succeed, verifyAndFinish]);

    const readContact = useCallback(() => {
        const raw = latest.current.getContact?.() || {};
        return { name: String(raw.name || '').trim(), email: String(raw.email || '').trim(), phone: String(raw.phone || '').trim() };
    }, []);

    const start = useCallback(async () => {
        if (LOCKED_STATES.includes(stateRef.current)) return;
        const rgn = latest.current.region === 'INTL' ? 'INTL' : 'IN';

        const contact = readContact();
        // The pass link is emailed: an address is required, unlike a card receipt.
        if (!contact.email || !isValidEmail(contact.email)) {
            setEmailError('Enter the email we should send your pass link to. It is how you get back to your pass.');
            return;
        }
        setEmailError('');
        try { saveBuyerContact(contact); } catch { }

        const quote = priceOf('pass', rgn);
        track('pass_click', { path: PATH, label: 'pass', ...(quote ? { amount: quote.minor, currency: quote.currency } : {}) });

        const runId = ++runIdRef.current;
        patch({ ...IDLE, state: 'creating' });

        // 1. An unpaid order from the last 30 minutes: never make a second one.
        const saved = readSavedOrder();
        if (saved && (!saved.region || saved.region === rgn)) {
            const check = await checkSavedOrder(saved, rgn);
            if (runId !== runIdRef.current) return;
            if (check?.paid) {
                const st = await readOrderStatus(saved);
                if (runId !== runIdRef.current) return;
                if (isPassKey(st?.unlockKey)) {
                    succeed(st.unlockKey, { order: saved });
                    return;
                }
                await confirmKey(saved, runId);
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
            order = await createPremiumOrder(rgn, { tier: 'pass', buyerContact: formatBuyerContact(contact) });
        } catch (e) {
            if (runId !== runIdRef.current) return;
            if (e?.code === 'TEST_MODE') {
                // Keys absent (local dev / unconfigured only): a simulated pass, no money.
                patch({ state: 'verifying' });
                try {
                    const res = await verifyPremiumPayment({ provider: 'test', tier: 'pass', region: rgn, buyerContact: formatBuyerContact(contact) });
                    if (runId !== runIdRef.current) return;
                    if (!isPassKey(res?.unlockKey)) throw new Error('no key');
                    succeed(res.unlockKey, { testMode: true });
                } catch {
                    if (runId !== runIdRef.current) return;
                    patch({ ...IDLE, state: 'failed', error: { reason: 'Test activation failed', charged: false } });
                }
                return;
            }
            if (e?.serverCode === 'email_required') {
                setEmailError('Enter a valid email so we can send your pass link.');
                patch({ ...IDLE });
                return;
            }
            track('order_failed', { path: PATH, label: String(e?.serverCode || 'failed').toLowerCase().replace(/[^a-z0-9_:-]+/g, '_').slice(0, 40), ...(quote ? { amount: quote.minor, currency: quote.currency } : {}) });
            patch({ ...IDLE, state: 'failed', error: { reason: cleanReason(e), charged: false } });
            return;
        }
        if (runId !== runIdRef.current) return;
        await runCheckout({ order, keyId: order.keyId, contact, orderRegion: rgn, runId });
    }, [confirmKey, patch, readContact, runCheckout, succeed]);

    // UPI round-trip: the buyer comes back from their UPI app while Razorpay
    // is still open. Show "Confirming with your bank…" instead of a frozen UI.
    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState !== 'visible' || stateRef.current !== 'checkout') return;
            patch((prev) => (prev.state === 'checkout' && !prev.returnWait ? { ...prev, returnWait: true } : prev));
            // Once per checkout run, however often the buyer flips apps.
            if (returnTrackedRef.current === runIdRef.current) return;
            returnTrackedRef.current = runIdRef.current;
            track('checkout_return_wait', { path: PATH, label: 'pass' });
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [patch]);

    // A payment that finished while this tab was asleep or reloaded still shows the pass.
    useEffect(() => {
        const saved = readSavedOrder();
        if (!saved) return undefined;
        let alive = true;
        (async () => {
            const data = await readOrderStatus(saved);
            if (!alive || !data?.paid || !isPassKey(data.unlockKey)) return;
            if (stateRef.current === 'idle') succeed(data.unlockKey, { order: saved });
        })();
        return () => { alive = false; };
    }, [succeed]);

    // Unmount: stop background polling. A payment in flight still lands
    // server-side and is picked up by the saved-order check above.
    useEffect(() => stopWatching, [stopWatching]);

    return {
        ...status,
        emailError,
        busy: PASS_BUSY_STATES.includes(status.state),
        locked: LOCKED_STATES.includes(status.state),
        start,
        clearEmailError: () => setEmailError(''),
    };
}

export default usePassCheckout;
