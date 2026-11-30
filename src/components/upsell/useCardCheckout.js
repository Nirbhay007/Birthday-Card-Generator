'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
    createPremiumOrder,
    openRazorpayCheckout,
    verifyPremiumPayment,
    pollOrderStatus,
    saveBuyerContact,
    formatBuyerContact,
} from '@/lib/payments';
import { PLAN_RANK, PLAN_TO_TIER, TIER_TO_PLAN, upgradeQuote, isTierId } from '@/lib/pricing';
import { getPlan } from '@/lib/entitlements';
import { clearPlanIntent } from '@/lib/prefill';
import { track } from '@/lib/track';
import { isValidEmail } from '@/lib/utils';
import { toast } from '@/components/ui/toast';

/**
 * One checkout implementation for every plan button in the post-create sheet.
 *
 * States: idle → creating → checkout → verifying → success | failed | pending
 *   - creating / checkout / verifying: every plan button is disabled (fixes the
 *     old double-order bug); the active button shows a FlameSpinner.
 *   - pending: money may have moved (UPI round-trip, VERIFY_UNKNOWN, a grant
 *     that has not landed yet). We never invite a retry here; we keep checking.
 *
 * Storage contracts kept: localStorage bgen_pending_vip_<id> (UPI recovery),
 * sessionStorage bgen_vip_<id>, bgen_owner_<id>; window bgen:vip_activated
 * now carries { track, cardId, plan }.
 */

export const BUSY_STATES = ['creating', 'checkout', 'verifying'];
const LOCKED_STATES = [...BUSY_STATES, 'pending'];
const GRACE_MS = 15_000; // UPI apps often confirm a few seconds after the modal closes
const PENDING_TTL_MS = 30 * 60 * 1000;
const POLL_INTERVAL_MS = 3000;

export const PENDING_COPY = 'If money left your account, your upgrade turns on by itself. You can close this; we keep checking.';
export const GRANTING_COPY = 'Payment received. Switching it on…';

/** Per-card analytics path: '/b/[id]' plus a plan hash for plan events. */
export function planPath(plan) {
    return plan ? `/b/[id]#${plan}` : '/b/[id]';
}

/** View-type events fire at most once per session (sessionStorage bgen-viewonce:<event>). */
export function trackOnce(event, extra) {
    try {
        const key = `bgen-viewonce:${event}`;
        if (window.sessionStorage.getItem(key)) return false;
        window.sessionStorage.setItem(key, '1');
    } catch { }
    track(event, extra);
    return true;
}

export function readEditToken(cardId) {
    if (!cardId || typeof window === 'undefined') return '';
    try {
        return window.localStorage.getItem(`bgen_edit_token_${cardId}`) || '';
    } catch {
        return '';
    }
}

/**
 * GET /api/birthday/{id} with the owner's edit token.
 * → { plan, page, photos, owner } | null. `owner` carries the saved Premiere
 * inputs (voiceUrl, revealAt, secretGift) even on a free card (WP1 contract).
 */
export async function fetchOwnerCard(cardId) {
    if (!cardId) return null;
    const token = readEditToken(cardId);
    try {
        const res = await fetch(`/api/birthday/${encodeURIComponent(cardId)}`, {
            headers: token ? { 'x-edit-token': token } : {},
            cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success || !data.page) return null;
        return {
            plan: getPlan(data.page),
            page: data.page,
            photos: Array.isArray(data.photos) ? data.photos : [],
            owner: data.owner && typeof data.owner === 'object' ? data.owner : null,
        };
    } catch {
        return null;
    }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cleanReason(err) {
    const raw = String(err?.razorpay?.description || err?.message || 'Payment failed')
        .replace(/No money moved.*$/i, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.!]+$/, '');
    return raw || 'Payment failed';
}

function markOwnerPaid(cardId) {
    try {
        window.localStorage.setItem(`bgen_owner_${cardId}`, '1');
        window.sessionStorage.setItem(`bgen_vip_${cardId}`, '1');
        window.localStorage.removeItem(`bgen_pending_vip_${cardId}`);
    } catch { }
}

const IDLE = { state: 'idle', tier: null, error: null, notice: null, pendingCopy: null, returnWait: false, granted: null, testMode: false };

/**
 * useCardCheckout({ cardId, currentPlan, region, originalMusic, buyerNameFallback, getContact, onSuccess, onPlanSync })
 *
 * → { state, tier, error, notice, pendingCopy, returnWait, granted, emailError, busy, locked,
 *     start(tierId), resume(resumeInfo), dismissError() }
 *
 * getContact() returns the buyer's own receipt details { name, email, phone }
 * (never the recipient's name: Razorpay only ever sees the buyer).
 */
export function useCardCheckout({ cardId, currentPlan = 'free', region = 'IN', originalMusic, buyerNameFallback = '', getContact, onSuccess, onPlanSync } = {}) {
    const [status, setStatus] = useState(IDLE);
    const [emailError, setEmailError] = useState('');

    const latest = useRef({});
    useEffect(() => {
        latest.current = { cardId, currentPlan, region, originalMusic, buyerNameFallback, getContact, onSuccess, onPlanSync };
    });
    const stateRef = useRef('idle');
    const tierRef = useRef(null);
    const bgAbortRef = useRef(null);
    const runIdRef = useRef(0);
    const returnTrackedRef = useRef(-1);

    const patch = useCallback((next) => {
        // Mirror the state into the refs right away: a state updater may run
        // lazily (at the next render), and a second tap must already see
        // 'creating' so it can never open a second order.
        if (next && typeof next === 'object') {
            if (next.state) stateRef.current = next.state;
            if ('tier' in next) tierRef.current = next.tier;
        }
        setStatus((prev) => {
            const merged = typeof next === 'function' ? next(prev) : { ...prev, ...next };
            stateRef.current = merged.state;
            tierRef.current = merged.tier;
            return merged;
        });
    }, []);

    const succeed = useCallback((plan, { testMode = false, tier = null } = {}) => {
        const { cardId: id, originalMusic: music, onSuccess: done } = latest.current;
        const granted = PLAN_RANK[plan] > 0 ? plan : TIER_TO_PLAN[tier] || 'vip';
        bgAbortRef.current?.abort();
        markOwnerPaid(id);
        try {
            window.dispatchEvent(new CustomEvent('bgen:vip_activated', {
                detail: { track: music || 'strings', cardId: id, plan: granted },
            }));
        } catch { }
        clearPlanIntent();
        track('upgrade_success', { path: planPath(granted) });
        if (granted === 'group') track('group_card_success', { path: planPath('group') });
        patch({ ...IDLE, state: 'success', tier: tier || PLAN_TO_TIER[granted], granted, testMode });
        done?.(granted, { testMode });
    }, [patch]);

    /** Poll the card until its plan reaches `target` (grant landed). */
    const waitForPlan = useCallback(async (target, { attempts = 20, signal } = {}) => {
        for (let i = 0; i < attempts; i++) {
            if (signal?.aborted) return false;
            const data = await fetchOwnerCard(latest.current.cardId);
            if (data && PLAN_RANK[data.plan] >= PLAN_RANK[target]) return true;
            await sleep(POLL_INTERVAL_MS);
        }
        return false;
    }, []);

    /** After the Razorpay modal returns a payment: verify, then celebrate. */
    const verifyAndFinish = useCallback(async (resp, tier, runId) => {
        const target = TIER_TO_PLAN[tier];
        patch({ state: 'verifying', returnWait: false });
        try {
            const res = await verifyPremiumPayment({
                provider: 'razorpay',
                orderId: resp.razorpay_order_id,
                paymentId: resp.razorpay_payment_id,
                signature: resp.razorpay_signature,
                pageId: latest.current.cardId,
                tier,
            });
            if (runId !== runIdRef.current) return;
            if (res?.grantFailed) {
                patch({ state: 'pending', pendingCopy: GRANTING_COPY });
                const ok = await waitForPlan(target);
                if (runId !== runIdRef.current) return;
                if (ok) succeed(target, { tier });
                else patch({ state: 'pending', pendingCopy: PENDING_COPY });
                return;
            }
            succeed(res?.plan || target, { tier });
        } catch {
            // The payment may have gone through (VERIFY_UNKNOWN, or a server
            // hiccup after Razorpay said yes). Never invite a retry: keep
            // checking the order and the card instead.
            if (runId !== runIdRef.current) return;
            track('upgrade_order_failed', { path: planPath(target) });
            patch({ state: 'pending', pendingCopy: PENDING_COPY });
            const ok = await waitForPlan(target, { attempts: 40 });
            if (runId !== runIdRef.current) return;
            if (ok) succeed(target, { tier });
        }
    }, [patch, succeed, waitForPlan]);

    /** Open Razorpay for an order we already have (new or resumed). */
    const runCheckout = useCallback(async ({ order, keyId, tier, contact, orderRegion, runId }) => {
        const id = latest.current.cardId;
        const target = TIER_TO_PLAN[tier];

        try {
            window.localStorage.setItem(`bgen_pending_vip_${id}`, JSON.stringify({
                orderId: order.orderId,
                pollToken: order.pollToken,
                tier,
                time: Date.now(),
            }));
        } catch { }

        patch({ state: 'checkout', tier, error: null, notice: null, pendingCopy: null, returnWait: false });

        // Background poll: mobile browsers often kill the Razorpay callback
        // while the buyer approves the payment in their UPI app.
        bgAbortRef.current?.abort();
        const abort = new AbortController();
        bgAbortRef.current = abort;
        const poll = order.pollToken
            ? pollOrderStatus(order.orderId, { token: order.pollToken, signal: abort.signal, maxAttempts: 120, intervalMs: POLL_INTERVAL_MS })
            : Promise.resolve(null);
        const pollPaid = poll.then((r) => (r?.paid ? { kind: 'paid' } : new Promise(() => { })));

        const modal = openRazorpayCheckout({
            order,
            keyId,
            tier,
            region: orderRegion,
            // The buyer's own name only (the card's sender), never the recipient's.
            buyerName: contact.name || latest.current.buyerNameFallback || '',
            buyerEmail: contact.email || '',
            buyerPhone: contact.phone || '',
        }).then((resp) => ({ kind: 'resp', resp }), (err) => ({ kind: 'err', err }));

        const first = await Promise.race([modal, pollPaid]);
        if (runId !== runIdRef.current) return;

        if (first.kind === 'paid') {
            abort.abort();
            succeed(target, { tier });
            return;
        }
        if (first.kind === 'resp') {
            abort.abort();
            await verifyAndFinish(first.resp, tier, runId);
            return;
        }

        const err = first.err;
        if (err?.code === 'DISMISSED') {
            // The modal closed without a callback. Give a UPI payment the
            // grace window to land before handing the buttons back.
            patch({ state: 'pending', pendingCopy: PENDING_COPY, returnWait: false });
            const graced = await Promise.race([pollPaid, sleep(GRACE_MS).then(() => ({ kind: 'timeout' }))]);
            if (runId !== runIdRef.current) return;
            if (graced.kind === 'paid') {
                abort.abort();
                succeed(target, { tier });
                return;
            }
            track('upgrade_order_failed', { path: planPath(target) });
            patch({
                ...IDLE,
                tier,
                notice: 'Checkout closed. If you paid in your UPI app, your upgrade switches on by itself in a minute or two.',
            });
            // Keep checking quietly: a late UPI confirmation still celebrates.
            pollPaid.then(() => {
                if (runId === runIdRef.current && stateRef.current === 'idle') succeed(target, { tier });
            });
            return;
        }

        // An explicit decline or a checkout that never loaded: nothing moved.
        abort.abort();
        track('upgrade_order_failed', { path: planPath(target) });
        try { window.localStorage.removeItem(`bgen_pending_vip_${id}`); } catch { }
        patch({ ...IDLE, state: 'failed', tier, error: { reason: cleanReason(err), charged: false } });
    }, [patch, succeed, verifyAndFinish]);

    const readContact = useCallback(() => {
        const raw = latest.current.getContact?.() || {};
        return { name: String(raw.name || '').trim(), email: String(raw.email || '').trim(), phone: String(raw.phone || '').trim() };
    }, []);

    const start = useCallback(async (tier) => {
        if (!isTierId(tier) || LOCKED_STATES.includes(stateRef.current)) return;
        const { cardId: id, currentPlan: plan, region: rgn } = latest.current;
        const target = TIER_TO_PLAN[tier];

        const contact = readContact();
        if (contact.email && !isValidEmail(contact.email)) {
            setEmailError('Enter a valid email for your receipt, or leave it blank.');
            return;
        }
        setEmailError('');
        try { saveBuyerContact(contact); } catch { }

        const quote = upgradeQuote(tier, plan, rgn);
        track('upgrade_click', { path: planPath(target), amount: quote ? quote.minor / 100 : undefined });
        if (target === 'group') track('group_card_click', { path: planPath('group') });

        const runId = ++runIdRef.current;
        patch({ ...IDLE, state: 'creating', tier });

        let order;
        try {
            order = await createPremiumOrder(rgn, { tier, pageId: id, buyerContact: formatBuyerContact(contact) });
        } catch (e) {
            if (runId !== runIdRef.current) return;
            if (e?.code === 'TEST_MODE') {
                // Keys absent: the e2e-backed test grant (dev / unconfigured only).
                patch({ state: 'verifying' });
                try {
                    const res = await verifyPremiumPayment({ provider: 'test', pageId: id, tier });
                    if (runId !== runIdRef.current) return;
                    succeed(res?.plan || TIER_TO_PLAN[res?.tier] || target, { testMode: true, tier });
                } catch {
                    if (runId !== runIdRef.current) return;
                    patch({ ...IDLE, state: 'failed', tier, error: { reason: 'Test activation failed', charged: false } });
                }
                return;
            }
            if (e?.code === 'ALREADY_INCLUDED') {
                toast({ title: 'Already included', description: 'This card already has that plan.', tone: 'neutral' });
                patch({ ...IDLE });
                const fresh = await fetchOwnerCard(id);
                if (fresh?.plan) latest.current.onPlanSync?.(fresh.plan);
                return;
            }
            track('upgrade_order_failed', { path: planPath(target) });
            patch({ ...IDLE, state: 'failed', tier, error: { reason: cleanReason(e), charged: false } });
            return;
        }
        if (runId !== runIdRef.current) return;
        await runCheckout({ order, keyId: order.keyId, tier, contact, orderRegion: rgn, runId });
    }, [patch, readContact, runCheckout, succeed]);

    /** Reopen the exact unpaid order from a recovery link (same Razorpay amount). */
    const resume = useCallback(async (info) => {
        if (!info?.orderId || !info?.keyId || !info?.pollToken) return;
        if (LOCKED_STATES.includes(stateRef.current)) return;
        const tier = isTierId(info.tier) && TIER_TO_PLAN[info.tier] ? info.tier : 'card_vip';
        const contact = readContact();
        if (contact.email && !isValidEmail(contact.email)) {
            setEmailError('Enter a valid email for your receipt, or leave it blank.');
            return;
        }
        setEmailError('');
        try { saveBuyerContact(contact); } catch { }
        track('checkout_resume_click', { path: '/b/[id]' });
        const runId = ++runIdRef.current;
        await runCheckout({
            runId,
            order: { orderId: info.orderId, amount: info.amount, currency: info.currency, pollToken: info.pollToken, tier },
            keyId: info.keyId,
            tier,
            contact,
            orderRegion: info.currency === 'INR' ? 'IN' : 'INTL',
        });
    }, [readContact, runCheckout]);

    const dismissError = useCallback(() => patch({ ...IDLE }), [patch]);

    // UPI round-trip: the buyer comes back from their UPI app while Razorpay
    // is still open. Show "Confirming with your bank…" instead of a frozen UI.
    useEffect(() => {
        const onVisible = () => {
            if (document.visibilityState !== 'visible' || stateRef.current !== 'checkout') return;
            patch((prev) => (prev.state === 'checkout' && !prev.returnWait ? { ...prev, returnWait: true } : prev));
            // Once per checkout run, however often the buyer flips apps.
            if (returnTrackedRef.current === runIdRef.current) return;
            returnTrackedRef.current = runIdRef.current;
            track('checkout_return_wait', { path: planPath(TIER_TO_PLAN[tierRef.current]) });
        };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [patch]);

    // Recover a payment that finished while this tab was asleep or reloaded.
    useEffect(() => {
        if (!cardId) return undefined;
        let alive = true;
        let pending = null;
        try {
            pending = JSON.parse(window.localStorage.getItem(`bgen_pending_vip_${cardId}`) || 'null');
        } catch { }
        if (!pending?.orderId || !pending?.pollToken) return undefined;
        if (Date.now() - (Number(pending.time) || 0) > PENDING_TTL_MS) {
            try { window.localStorage.removeItem(`bgen_pending_vip_${cardId}`); } catch { }
            return undefined;
        }
        fetch(`/api/premium/order/status?orderId=${encodeURIComponent(pending.orderId)}&token=${encodeURIComponent(pending.pollToken)}`)
            .then((r) => r.json())
            .then((data) => {
                if (!alive || !data?.paid || stateRef.current === 'success') return;
                succeed(TIER_TO_PLAN[pending.tier] || 'vip', { tier: pending.tier });
            })
            .catch(() => { });
        return () => { alive = false; };
    }, [cardId, succeed]);

    useEffect(() => () => {
        // Unmount: stop background polling. A payment in flight still lands
        // server-side and is picked up by the pending-order recovery above.
        bgAbortRef.current?.abort();
    }, []);

    return {
        ...status,
        emailError,
        busy: BUSY_STATES.includes(status.state),
        locked: LOCKED_STATES.includes(status.state),
        start,
        resume,
        dismissError,
        clearEmailError: () => setEmailError(''),
    };
}

export default useCardCheckout;
