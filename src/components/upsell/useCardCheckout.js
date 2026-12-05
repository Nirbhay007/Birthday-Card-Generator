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
import { redeemOnCard } from '@/lib/passClient';
import { track } from '@/lib/track';
import { isValidEmail } from '@/lib/utils';
import { toast } from '@/components/ui/toast';

/**
 * One checkout implementation for every plan button in the post-create sheet.
 *
 * States: idle → creating → checkout → verifying → success | failed | pending | stuck
 *   - creating / checkout / verifying: every plan button is disabled (fixes the
 *     old double-order bug); the active button shows a FlameSpinner.
 *   - pending: Razorpay said the payment went through, but the upgrade has not
 *     switched on yet (verify hiccup, VERIFY_UNKNOWN, a grant still landing).
 *     We never invite a retry here; we poll the order status, which also
 *     retries the grant server-side.
 *   - stuck: still not switched on after that polling. Shows the payment ID
 *     and support; plan buttons stay locked (money moved), View card works.
 *
 * One order per plan: a retry for the same plan (after closing Razorpay, a
 * decline, a reload) reopens the same unpaid order instead of creating a
 * second one, so a late UPI approval and a retry can never both be charged.
 * Every order this sheet opened keeps being watched until it settles.
 *
 * A Birthday Pass holder activates Premiere with redeemPass(key): no order,
 * no payment. It runs through the same success path as a paid upgrade (the
 * 'bgen:vip_activated' event, the celebration), so the sheet needs no second
 * code path. It is NOT a tier: start('pass') is refused here (the pass is
 * bought on /pass, see components/pass/usePassCheckout).
 *
 * Storage contracts kept: localStorage bgen_pending_vip_<id> (UPI recovery;
 * the top level is the latest order { orderId, pollToken, tier, time } and
 * `orders` lists every recent one), sessionStorage bgen_vip_<id>,
 * bgen_owner_<id>; window bgen:vip_activated carries { track, cardId, plan }.
 */

export const BUSY_STATES = ['creating', 'checkout', 'verifying'];
const LOCKED_STATES = [...BUSY_STATES, 'pending', 'stuck'];
const PENDING_TTL_MS = 30 * 60 * 1000;
const POLL_INTERVAL_MS = 3000;
const MAX_PENDING_ORDERS = 6;

export const PENDING_COPY = 'Payment received by Razorpay. Switching your upgrade on…';
export const GRANTING_COPY = 'Payment received. Switching it on…';
export const DISMISSED_NOTICE = 'Checkout closed. Nothing is charged unless you finished paying. If you approved it in your UPI app, it switches on here by itself.';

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
const regionOfCurrency = (currency) => (String(currency || '').toUpperCase() === 'INR' ? 'IN' : 'INTL');

function cleanReason(err) {
    const raw = String(err?.razorpay?.description || err?.message || 'Payment failed')
        .replace(/No money moved.*$/i, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[.!]+$/, '');
    return raw || 'Payment failed';
}

/**
 * Checkout outcome events (A2). amount is MINOR units with its currency; the
 * card id joins them to the card. `upgrade_order_failed` (the old catch-all
 * that mixed four outcomes) keeps firing next to the specific event for one
 * more release so existing dashboards keep working.
 */
function trackCheckout(event, { target, order, cardId, reason, legacy = false } = {}) {
    const extra = { path: planPath(target) };
    if (order?.amount > 0) {
        extra.amount = order.amount;
        extra.currency = order.currency;
    }
    if (cardId) extra.cardId = cardId;
    const label = String(reason || '').toLowerCase().replace(/[^a-z0-9_:-]+/g, '_').slice(0, 40);
    if (label) extra.label = label;
    track(event, extra);
    if (legacy) track('upgrade_order_failed', { path: planPath(target) });
}

/* ── Pending orders (localStorage bgen_pending_vip_<id>) ─────────────────── */

function pendingKey(cardId) {
    return `bgen_pending_vip_${cardId}`;
}

/** Every recent order for this card, newest first. */
export function readPendingOrders(cardId) {
    if (!cardId || typeof window === 'undefined') return [];
    let raw = null;
    try {
        raw = JSON.parse(window.localStorage.getItem(pendingKey(cardId)) || 'null');
    } catch {
        return [];
    }
    if (!raw || typeof raw !== 'object') return [];
    const list = Array.isArray(raw.orders) && raw.orders.length ? raw.orders : [raw];
    const now = Date.now();
    return list.filter((o) => o && typeof o.orderId === 'string' && typeof o.pollToken === 'string' && o.pollToken
        && now - (Number(o.time) || 0) <= PENDING_TTL_MS);
}

function writePendingOrders(cardId, orders) {
    try {
        const list = orders.slice(0, MAX_PENDING_ORDERS);
        if (!list.length) {
            window.localStorage.removeItem(pendingKey(cardId));
            return;
        }
        const [latest] = list;
        // Top level stays the latest order: the card page reads it as-is.
        window.localStorage.setItem(pendingKey(cardId), JSON.stringify({
            orderId: latest.orderId,
            pollToken: latest.pollToken,
            tier: latest.tier,
            time: latest.time,
            orders: list,
        }));
    } catch { }
}

function rememberOrder(cardId, entry) {
    const others = readPendingOrders(cardId).filter((o) => o.orderId !== entry.orderId);
    writePendingOrders(cardId, [entry, ...others]);
}

/** One status read (the route also retries a grant that has not landed). → { paid, plan } | null */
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

/**
 * Can this saved order be reopened as-is? Asks /api/premium/order/resume
 * (same pollToken). → { paid } | { reusable, order, keyId } | null
 */
async function checkSavedOrder(saved, { cardId, tier, region }) {
    try {
        const res = await fetch(`/api/premium/order/resume?orderId=${encodeURIComponent(saved.orderId)}&rt=${encodeURIComponent(saved.pollToken)}`, { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (!data?.success) return null;
        if (data.paid) return { paid: true };
        const o = data.order || {};
        if (!data.keyId || o.tier !== tier || (o.pageId && o.pageId !== cardId) || o.included || o.repriced) return null;
        if (regionOfCurrency(o.currency) !== region || !(Number(o.amount) > 0)) return null;
        return {
            reusable: true,
            keyId: data.keyId,
            order: { orderId: saved.orderId, amount: o.amount, currency: o.currency, pollToken: saved.pollToken, tier },
        };
    } catch {
        return null;
    }
}

function markOwnerPaid(cardId) {
    try {
        // Only the browser that made the card (it holds the edit token) is
        // the owner. A buyer paying from a recovery link on another device
        // gets the paid card, not creator controls that would 403.
        if (readEditToken(cardId)) window.localStorage.setItem(`bgen_owner_${cardId}`, '1');
        window.sessionStorage.setItem(`bgen_vip_${cardId}`, '1');
        window.localStorage.removeItem(pendingKey(cardId));
    } catch { }
}

const IDLE = { state: 'idle', tier: null, error: null, notice: null, pendingCopy: null, returnWait: false, granted: null, testMode: false, paymentId: null };

/**
 * useCardCheckout({ cardId, currentPlan, region, originalMusic, buyerNameFallback, getContact, onSuccess, onPlanSync })
 *
 * → { state, tier, error, notice, pendingCopy, returnWait, granted, paymentId, emailError, busy, locked,
 *     start(tierId), resume(resumeInfo), redeemPass(passKey), dismissError() }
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
    // orderId → { abort, paid: Promise<status|null> } for every order still being watched.
    const watchersRef = useRef(new Map());
    const runIdRef = useRef(0);
    const returnTrackedRef = useRef(-1);
    const latePaidRef = useRef(null);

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

    const stopWatching = useCallback((orderId) => {
        const map = watchersRef.current;
        if (orderId) {
            map.get(orderId)?.abort.abort();
            map.delete(orderId);
            return;
        }
        map.forEach((w) => w.abort.abort());
        map.clear();
    }, []);

    const succeed = useCallback((plan, { testMode = false, tier = null, via = null } = {}) => {
        if (stateRef.current === 'success') return;
        const { cardId: id, originalMusic: music, onSuccess: done } = latest.current;
        const granted = PLAN_RANK[plan] > 0 ? plan : TIER_TO_PLAN[tier] || 'vip';
        runIdRef.current += 1; // any run still in flight is over
        stopWatching();
        latePaidRef.current = null;
        markOwnerPaid(id);
        // SupportButton shows the donation button only to people who paid.
        if (!testMode) { try { localStorage.setItem('bgen-paid-v1', '1'); } catch { } }
        try {
            window.dispatchEvent(new CustomEvent('bgen:vip_activated', {
                detail: { track: music || 'strings', cardId: id, plan: granted },
            }));
        } catch { }
        clearPlanIntent();
        // via 'pass': switched on by a Birthday Pass, no money moved here (revenue is the pass order).
        track('upgrade_success', { path: planPath(granted), ...(via ? { label: via } : {}) });
        if (granted === 'group') track('group_card_success', { path: planPath('group') });
        patch({ ...IDLE, state: 'success', tier: tier || PLAN_TO_TIER[granted], granted, testMode });
        done?.(granted, { testMode });
    }, [patch, stopWatching]);

    /**
     * Poll until the card's plan reaches `target`: the order status first
     * (it retries a grant that has not landed), the card itself as a backup.
     */
    const waitForGrant = useCallback(async (order, target, { attempts = 20, runId } = {}) => {
        for (let i = 0; i < attempts; i++) {
            if (runId !== undefined && runId !== runIdRef.current) return false;
            const st = await readOrderStatus(order);
            if (st?.paid && PLAN_RANK[st.plan] >= PLAN_RANK[target]) return true;
            const data = await fetchOwnerCard(latest.current.cardId);
            if (data && PLAN_RANK[data.plan] >= PLAN_RANK[target]) return true;
            await sleep(POLL_INTERVAL_MS);
        }
        return false;
    }, []);

    /**
     * Money moved but the upgrade may not be on yet: poll the order (which
     * retries the grant), then celebrate, or say plainly that it is stuck
     * (payment ID + support; the order stays saved for a reload) and keep
     * checking quietly.
     */
    const confirmGrant = useCallback(async (order, tier, runId, { paymentId = null, copy = GRANTING_COPY, attempts = 20 } = {}) => {
        const target = TIER_TO_PLAN[tier];
        patch({ ...IDLE, state: 'pending', tier, pendingCopy: copy, paymentId });
        const ok = await waitForGrant(order, target, { attempts, runId });
        if (runId !== runIdRef.current) return;
        if (ok) {
            succeed(target, { tier });
            return;
        }
        trackCheckout('grant_stuck', { target, order, cardId: latest.current.cardId, legacy: true });
        patch((prev) => ({ ...prev, state: 'stuck', pendingCopy: null, paymentId: paymentId || prev.paymentId }));
        const late = await waitForGrant(order, target, { attempts: 40, runId });
        if (late && runId === runIdRef.current) succeed(target, { tier });
    }, [patch, succeed, waitForGrant]);

    /** The order status says paid: celebrate when the plan is on, else confirm the grant. */
    const handlePaid = useCallback((result, order, tier, runId) => {
        const target = TIER_TO_PLAN[tier];
        if (result?.plan && PLAN_RANK[result.plan] >= PLAN_RANK[target]) {
            succeed(target, { tier });
            return;
        }
        confirmGrant(order, tier, runId);
    }, [confirmGrant, succeed]);

    /** A watched order was paid while this sheet was doing something else. */
    const onLatePaid = useCallback((tier, result, order) => {
        if (BUSY_STATES.includes(stateRef.current)) {
            // Another checkout is open: handle it once that one settles.
            latePaidRef.current = { tier, result, order };
            const target = TIER_TO_PLAN[tier];
            if (result?.plan && PLAN_RANK[result.plan] >= PLAN_RANK[target]) latest.current.onPlanSync?.(target);
            return;
        }
        handlePaid(result, order, tier, ++runIdRef.current);
    }, [handlePaid]);

    /** Watch an order until it is paid (→ onLatePaid unless the caller handles it) or polling ends. */
    const watchOrder = useCallback((order, tier) => {
        const map = watchersRef.current;
        if (!order?.orderId || !order.pollToken) return { paid: Promise.resolve(null) };
        const existing = map.get(order.orderId);
        if (existing) return existing;
        const abort = new AbortController();
        const paid = pollOrderStatus(order.orderId, { token: order.pollToken, signal: abort.signal, maxAttempts: 120, intervalMs: POLL_INTERVAL_MS })
            .then((r) => (r?.paid ? r : null), () => null);
        // claimed: an open checkout run handles this order's outcome itself.
        const entry = { abort, paid, tier, claimed: false, result: null };
        map.set(order.orderId, entry);
        paid.then((r) => {
            entry.result = r;
            if (map.get(order.orderId) !== entry) return;
            map.delete(order.orderId);
            if (r && !entry.claimed && !abort.signal.aborted) onLatePaid(tier, r, order);
        });
        return entry;
    }, [onLatePaid]);

    /** After a run ends without success: a payment that landed meanwhile still celebrates. */
    const settleLatePaid = useCallback(() => {
        const late = latePaidRef.current;
        if (!late) return false;
        latePaidRef.current = null;
        handlePaid(late.result, late.order, late.tier, ++runIdRef.current);
        return true;
    }, [handlePaid]);

    /** After the Razorpay modal returns a payment: verify, then celebrate. */
    const verifyAndFinish = useCallback(async (resp, tier, runId, order, contact) => {
        const paymentId = typeof resp?.razorpay_payment_id === 'string' ? resp.razorpay_payment_id.slice(0, 40) : null;
        patch({ state: 'verifying', returnWait: false, paymentId });
        try {
            const res = await verifyPremiumPayment({
                provider: 'razorpay',
                orderId: resp.razorpay_order_id,
                paymentId: resp.razorpay_payment_id,
                signature: resp.razorpay_signature,
                pageId: latest.current.cardId,
                tier,
                // The address typed on THIS checkout: a reopened order was
                // created with an older one, and the receipt goes to this one.
                ...(contact && formatBuyerContact(contact) ? { buyerContact: formatBuyerContact(contact) } : {}),
            });
            if (runId !== runIdRef.current) return;
            if (res?.grantFailed) {
                await confirmGrant(order, tier, runId, { paymentId, copy: GRANTING_COPY });
                return;
            }
            succeed(res?.plan || TIER_TO_PLAN[tier], { tier });
        } catch {
            // The payment may have gone through (VERIFY_UNKNOWN, or a server
            // hiccup after Razorpay said yes). Never invite a retry: check the
            // order (which retries the grant) and the card instead.
            if (runId !== runIdRef.current) return;
            await confirmGrant(order, tier, runId, { paymentId, copy: PENDING_COPY });
        }
    }, [confirmGrant, patch, succeed]);

    /** Open Razorpay for an order we already have (new, reused or resumed). */
    const runCheckout = useCallback(async ({ order, keyId, tier, contact, orderRegion, runId }) => {
        const id = latest.current.cardId;
        const target = TIER_TO_PLAN[tier];

        rememberOrder(id, {
            orderId: order.orderId,
            pollToken: order.pollToken,
            tier,
            time: Date.now(),
            region: orderRegion,
        });

        patch({ state: 'checkout', tier, error: null, notice: null, pendingCopy: null, returnWait: false, paymentId: null });

        // Background poll: mobile browsers often kill the Razorpay callback
        // while the buyer approves the payment in their UPI app. Earlier
        // orders keep their own watchers.
        const watch = watchOrder(order, tier);
        watch.claimed = true;
        const pollPaid = watch.paid.then((r) => (r ? { kind: 'paid', result: r } : new Promise(() => { })));

        const modal = openRazorpayCheckout({
            order,
            keyId,
            tier,
            region: orderRegion,
            // The buyer's own name only (the card's sender), never the recipient's.
            buyerName: contact.name || latest.current.buyerNameFallback || '',
            buyerEmail: contact.email || '',
            buyerPhone: contact.phone || '',
            onOpen: () => trackCheckout('checkout_open', { target, order, cardId: id }),
        }).then((resp) => ({ kind: 'resp', resp }), (err) => ({ kind: 'err', err }));

        const first = await Promise.race([modal, pollPaid]);
        if (runId !== runIdRef.current) return;
        if (first.kind === 'paid') {
            // The order status won the race: keep the payment ID from the
            // modal for the support line, should it still arrive.
            modal.then((m) => {
                const pid = m.kind === 'resp' && typeof m.resp?.razorpay_payment_id === 'string' ? m.resp.razorpay_payment_id.slice(0, 40) : null;
                if (pid) patch((prev) => ((prev.state === 'pending' || prev.state === 'stuck') && !prev.paymentId ? { ...prev, paymentId: pid } : prev));
            });
        }

        if (first.kind === 'paid') {
            handlePaid(first.result, order, tier, runId);
            return;
        }
        if (first.kind === 'resp') {
            stopWatching(order.orderId);
            await verifyAndFinish(first.resp, tier, runId, order, contact);
            return;
        }

        const err = first.err;
        if (err?.code === 'DISMISSED') {
            // Most people close the modal to change their mind: hand the
            // buttons straight back. The order stays watched (a UPI approval
            // can land minutes later and still celebrates), and a retry for
            // this plan reopens this same order instead of making a second.
            trackCheckout('checkout_dismiss', { target, order, cardId: id, legacy: true });
            patch({ ...IDLE, tier, notice: DISMISSED_NOTICE });
            watch.claimed = false;
            if (watch.result?.paid) {
                handlePaid(watch.result, order, tier, runId);
                return;
            }
            settleLatePaid();
            return;
        }

        // An explicit decline or a checkout that never loaded: nothing moved.
        // The order stays saved, so Try again reopens it.
        stopWatching(order.orderId);
        trackCheckout('payment_failed', { target, order, cardId: id, reason: err?.code, legacy: true });
        patch({ ...IDLE, state: 'failed', tier, error: { reason: cleanReason(err), charged: false } });
        settleLatePaid();
    }, [handlePaid, patch, settleLatePaid, stopWatching, verifyAndFinish, watchOrder]);

    const readContact = useCallback(() => {
        const raw = latest.current.getContact?.() || {};
        return { name: String(raw.name || '').trim(), email: String(raw.email || '').trim(), phone: String(raw.phone || '').trim() };
    }, []);

    const start = useCallback(async (tier) => {
        // A card tier only: the Love Letter and the Birthday Pass have no card plan to switch on here.
        if (!isTierId(tier) || !TIER_TO_PLAN[tier] || LOCKED_STATES.includes(stateRef.current)) return;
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
        track('upgrade_click', {
            path: planPath(target),
            ...(quote && quote.minor > 0 ? { amount: quote.minor, currency: quote.currency } : {}),
            ...(id ? { cardId: id } : {}),
        });
        if (target === 'group') track('group_card_click', { path: planPath('group') });

        const runId = ++runIdRef.current;
        patch({ ...IDLE, state: 'creating', tier });

        // 1. An unpaid order for this plan from the last 30 minutes: never
        //    make a second one. Paid already → celebrate; else reopen it.
        const saved = readPendingOrders(id).find((o) => o.tier === tier && (!o.region || o.region === rgn));
        if (saved) {
            const check = await checkSavedOrder(saved, { cardId: id, tier, region: rgn });
            if (runId !== runIdRef.current) return;
            if (check?.paid) {
                // The status read also switches on a grant that has not landed.
                const st = await readOrderStatus(saved);
                if (runId !== runIdRef.current) return;
                handlePaid(st?.paid ? st : null, saved, tier, runId);
                return;
            }
            if (check?.reusable) {
                await runCheckout({ order: check.order, keyId: check.keyId, tier, contact, orderRegion: rgn, runId });
                return;
            }
            // Not reusable (repriced, refunded, region switched): a fresh order.
        }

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
            trackCheckout('order_failed', {
                target,
                order: quote && quote.minor > 0 ? { amount: quote.minor, currency: quote.currency } : null,
                cardId: id,
                reason: e?.serverCode,
                legacy: true,
            });
            patch({ ...IDLE, state: 'failed', tier, error: { reason: cleanReason(e), charged: false } });
            return;
        }
        if (runId !== runIdRef.current) return;
        await runCheckout({ order, keyId: order.keyId, tier, contact, orderRegion: rgn, runId });
    }, [handlePaid, patch, readContact, runCheckout, succeed]);

    /**
     * Switch Premiere on for this card with a Birthday Pass key (this browser's
     * edit token proves the card is the buyer's). While it runs every plan
     * button is locked, like a payment. → the redeem result:
     *   { ok: true, plan, remaining, already } (already = the card had it: nothing used, no celebration)
     *   { ok: false, error, retry? }            (see lib/passClient.redeemFailureCopy; 'busy' when another checkout is running)
     */
    const redeemPass = useCallback(async (key) => {
        if (LOCKED_STATES.includes(stateRef.current)) return { ok: false, error: 'busy' };
        const id = latest.current.cardId;
        const runId = ++runIdRef.current;
        patch({ ...IDLE, state: 'verifying', tier: 'card_premiere' });
        const res = await redeemOnCard({ key, cardId: id });
        if (runId !== runIdRef.current) return res;
        if (!res.ok) {
            patch({ ...IDLE });
            return res;
        }
        if (res.already) {
            // The card already had Premiere or Group (the sheet was out of date): sync it, no celebration.
            patch({ ...IDLE });
            latest.current.onPlanSync?.(res.plan);
            return res;
        }
        succeed(PLAN_RANK[res.plan] > 0 ? res.plan : 'premiere', { tier: 'card_premiere', via: 'pass' });
        return res;
    }, [patch, succeed]);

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
            orderRegion: regionOfCurrency(info.currency),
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
        const orders = readPendingOrders(cardId);
        writePendingOrders(cardId, orders); // drops the expired ones
        if (!orders.length) return undefined;
        (async () => {
            for (const order of orders) {
                const data = await readOrderStatus(order);
                if (!alive) return;
                if (data?.paid) {
                    if (stateRef.current === 'idle' && TIER_TO_PLAN[order.tier]) handlePaid(data, order, order.tier, ++runIdRef.current);
                    return;
                }
            }
        })();
        return () => { alive = false; };
    }, [cardId, handlePaid]);

    useEffect(() => () => {
        // Unmount: stop background polling. A payment in flight still lands
        // server-side and is picked up by the pending-order recovery above.
        stopWatching();
    }, [stopWatching]);

    return {
        ...status,
        emailError,
        busy: BUSY_STATES.includes(status.state),
        locked: LOCKED_STATES.includes(status.state),
        start,
        resume,
        redeemPass,
        dismissError,
        clearEmailError: () => setEmailError(''),
    };
}

export default useCardCheckout;
