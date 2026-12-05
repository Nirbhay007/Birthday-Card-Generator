'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { Check, ChevronDown, FlaskConical, Mail, RotateCcw } from 'lucide-react';
import {
    createPremiumOrder,
    openRazorpayCheckout,
    verifyPremiumPayment,
    pollOrderStatus,
    loadBuyerContact,
    saveBuyerContact,
    formatBuyerContact,
    preloadRazorpay,
} from '@/lib/payments';
import { TRUST, formatMoney } from '@/lib/pricing';
import { usePrice } from '@/hooks/usePrice';
import { track } from '@/lib/track';
import Button from '@/components/ui/Button';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { PriceToggle } from '@/components/ui/Price';
import TrustRow from '@/components/pricing/TrustRow';
import PayNote from '@/components/pricing/PayNote';
import InAppHint from '@/components/pricing/InAppHint';
import SupportCard from './SupportCard';

// The real keepsake, watermarked: loaded on demand, never in the first paint.
const KeepsakeCard = dynamic(() => import('./KeepsakeCard'), {
    ssr: false,
    loading: () => <div className="mx-auto aspect-[4/5] w-full max-w-[260px] rounded-[1.6rem] bg-velvet-3" aria-hidden="true" />,
});

/** localStorage key for surviving browser-kill during UPI app switch. */
export const PENDING_ORDER_KEY = 'bgen-premium-pending-v1';
const VIEW_ONCE_KEY = 'bgen-viewonce:paywall_view';
// How long a page load still polls an interrupted checkout in the background.
const PENDING_TTL_MS = 10 * 60 * 1000;
// How long an unpaid order of this browser is still REUSED by the next tap.
// A UPI approval can land long after the tab died, so a tap in this window
// reopens the same Razorpay order instead of making a second one to pay.
const REUSE_TTL_MS = 60 * 60 * 1000;

/** The gift-ready panel replaces the wall the moment payment lands: fetch it early. */
function preloadReadyPanel() {
    import('./GiftReadyPanel').catch(() => { });
}

function sleep(ms, signal) {
    return new Promise((resolve) => {
        const t = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
    });
}

/** SupportButton shows the donation button only to people who paid. */
function markPaidDevice() {
    try { localStorage.setItem('bgen-paid-v1', '1'); } catch { }
}

/**
 * The unpaid order this browser last opened, if it is still reusable:
 * { orderId, pollToken, ts, snap }. Forgets (removes) an expired or broken
 * entry. Read straight from storage on every tap, not only on mount.
 */
function readPendingEntry() {
    let raw;
    try { raw = localStorage.getItem(PENDING_ORDER_KEY); } catch { return null; }
    if (!raw) return null;
    try {
        const p = JSON.parse(raw);
        const ts = Number(p?.ts) || 0;
        if (p?.orderId && p?.pollToken && Date.now() - ts <= REUSE_TTL_MS) {
            return { orderId: String(p.orderId), pollToken: String(p.pollToken), ts, snap: typeof p.snap === 'string' ? p.snap : null };
        }
    } catch { }
    try { localStorage.removeItem(PENDING_ORDER_KEY); } catch { }
    return null;
}

/** A Razorpay error code as an analytics label ([a-z0-9_:-], ≤ 40). */
function codeLabel(code) {
    const label = String(code || '').toLowerCase().replace(/[^a-z0-9_:-]+/g, '_').slice(0, 40);
    return label || undefined;
}

/** The recipient a /premium snapshot was made for (normalised), or ''. */
function snapRecipient(snap) {
    try {
        return String(new URL(String(snap || ''), 'https://birthdaygen.local').searchParams.get('to') || '').trim().toLowerCase();
    } catch {
        return '';
    }
}

/**
 * Quiet background check of an earlier, interrupted checkout. Stops at once
 * on a token the server rejects (403) or when payments are off (503), so a
 * stale entry never keeps polling. → the paid status, or null.
 */
async function pollPendingOrder(orderId, token, { signal, attempts = 10, intervalMs = 2000 } = {}) {
    for (let i = 0; i < attempts; i++) {
        if (signal?.aborted) return null;
        try {
            const r = await fetch(`/api/premium/order/status?orderId=${encodeURIComponent(orderId)}&token=${encodeURIComponent(token)}`, { signal });
            if (r.status === 403 || r.status === 404 || r.status === 503) return null;
            const d = await r.json().catch(() => ({}));
            if (d?.paid && d.unlockKey) return d;
        } catch {
            if (signal?.aborted) return null;
        }
        if (i < attempts - 1) await sleep(intervalMs, signal);
    }
    return null;
}

const emptySubscribe = () => () => { };
const I = { strokeWidth: 1.75, 'aria-hidden': true };

function validEmail(value) {
    return !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validPhone(value) {
    return !value || /^[+()\d][\d\s().-]{5,24}$/.test(value);
}

/**
 * One-button checkout for the Love Letter Universe.
 *
 * Server creates a tamper-proof order (price from pricing.js), Razorpay
 * collects UPI / cards / netbanking, the server verifies the signature and
 * mints a magic link bound to the recipient's name. The wall sells with the
 * truth: their real keepsake (watermarked), what is inside, one price.
 * No MRP, no "% OFF", no timers.
 *
 * UPI recovery is unchanged: pending entry, background poll, 15s grace after
 * a dismissed modal, mount-time recovery, the ?resume&rt recovery email, and
 * never inviting a retry when verification outcome is unknown.
 */
export default function Paywall({
    onUnlocked,
    // (which: 'to' | 'from') → take the giver to the missing name.
    onNeedNames = null,
    recipientName = '',
    // Shown on the keepsake preview while the recipient is still unnamed.
    sampleName = '',
    fromName = '',
    getSnapshotUrl,
    letterWritten = false,
    reasonsCount = 0,
    vowsCount = 0,
    photosCount = 0,
    photoUrl = null,
    dedication = '',
    occasionLabel = '',
    keepsakeTheme = 'gold',
}) {
    const { region, price: priceFor } = usePrice();
    const price = priceFor('universe');
    const [status, setStatus] = useState({ phase: 'idle', message: '' });
    const [testMode, setTestMode] = useState(false);
    const [showStickyCta, setShowStickyCta] = useState(false);
    const [keyboardOpen, setKeyboardOpen] = useState(false);
    const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);
    const [contact, setContact] = useState({ name: '', email: '', phone: '' });
    const [contactOpen, setContactOpen] = useState(true);
    const [contactError, setContactError] = useState('');
    const [resume, setResume] = useState(null);
    const [resumeLoading, setResumeLoading] = useState(false);
    // A resume link for an order that is already paid, whose key could not
    // be fetched here: say so plainly (never invite a second payment).
    const [alreadyPaid, setAlreadyPaid] = useState(false);
    // An earlier, interrupted checkout being checked in the background. It
    // never blocks the button: { orderId, pollToken, snap, ctl }.
    const [recovering, setRecovering] = useState(false);
    const recoveryRef = useRef(null);
    const alive = useRef(true);
    const opened = useRef(false);
    const contactTracked = useRef(false);
    const sectionRef = useRef(null);
    const ctaRef = useRef(null);
    const verifying = status.phase === 'verifying';
    const unknown = status.phase === 'unknown';
    const busy = verifying || unknown;
    const name = String(recipientName || '').trim();
    const sender = String(fromName || '').trim();
    const who = name ? (name.length > 14 ? `${name.slice(0, 12)}…` : name) : 'them';
    const ctaLabel = `Unlock everything for ${price.label}`;

    useEffect(() => {
        const saved = loadBuyerContact();
        // Hydration-safe: this runs after mount, never during SSR.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (saved.email || saved.phone) setContact(saved);
    }, []);

    // Stop a background check when the wall really goes away. Deferred one
    // tick: React's dev double-mount unmounts and remounts at once, and that
    // must not kill the check.
    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
            setTimeout(() => {
                if (!alive.current) recoveryRef.current?.ctl.abort();
            }, 0);
        };
    }, []);

    // paywall_open: every mount (continuity with older dashboards).
    useEffect(() => {
        if (opened.current) return;
        opened.current = true;
        track('paywall_open');
    }, []);

    // paywall_view: once per session, when 40% of the wall is on screen. The
    // wall is taller than a phone screen (about 1,800px at 360px wide), so
    // "40% visible" also counts as the wall filling 40% of the viewport;
    // a plain 0.4 ratio could never be reached on a 640px-tall phone.
    useEffect(() => {
        const el = sectionRef.current;
        if (!el || typeof IntersectionObserver !== 'function') return undefined;
        try {
            if (sessionStorage.getItem(VIEW_ONCE_KEY)) return undefined;
        } catch { }
        const io = new IntersectionObserver(
            ([entry]) => {
                if (!entry?.isIntersecting) return;
                const viewH = entry.rootBounds?.height || window.innerHeight || 0;
                const seen = entry.intersectionRatio >= 0.4 || (viewH > 0 && entry.intersectionRect.height >= viewH * 0.4);
                if (!seen) return;
                io.disconnect();
                try {
                    if (sessionStorage.getItem(VIEW_ONCE_KEY)) return;
                    sessionStorage.setItem(VIEW_ONCE_KEY, '1');
                } catch { }
                track('paywall_view');
            },
            { threshold: [0, 0.1, 0.2, 0.3, 0.4] }
        );
        io.observe(el);
        return () => io.disconnect();
    }, []);

    // ---- SIGNED RECOVERY LINK (?resume=<orderId>&rt=<pollToken>) ----
    // The abandoned-checkout email links back here with the exact order id and
    // its poll token. We re-open that same order instead of creating a new one.
    const resumeCheckedRef = useRef(false);
    useEffect(() => {
        if (resumeCheckedRef.current) return;
        resumeCheckedRef.current = true;
        let q;
        try { q = new URLSearchParams(window.location.search); } catch { return; }
        const orderId = q.get('resume');
        const rt = q.get('rt');
        if (!orderId || !rt) return;

        // eslint-disable-next-line react-hooks/set-state-in-effect
        setResumeLoading(true);
        fetch(`/api/premium/order/resume?orderId=${encodeURIComponent(orderId)}&rt=${encodeURIComponent(rt)}`)
            .then((r) => r.json())
            .then(async (data) => {
                if (!data?.success) return;
                if (data.paid) {
                    // Already paid (on another device, or the UPI app finished
                    // after the tab died): hand back the unlock, never a
                    // second checkout. The same token reads the key.
                    const paid = await pollPendingOrder(orderId, rt, { attempts: 2, intervalMs: 1500 });
                    if (!alive.current) return;
                    if (paid?.unlockKey) {
                        try { localStorage.removeItem(PENDING_ORDER_KEY); } catch { }
                        markPaidDevice();
                        onUnlocked?.({ testMode: false, unlockKey: paid.unlockKey, receiptKept: true, snapshotUrl: data.order?.snapshotUrl || null });
                    } else {
                        setAlreadyPaid(true);
                    }
                    return;
                }
                if (!data.keyId) return;
                setResume({ ...data.order, keyId: data.keyId, pollToken: rt });
                track('paywall_resume_shown');
            })
            .catch(() => { })
            .finally(() => {
                if (alive.current) setResumeLoading(false);
            });
        // Mount-only by design (the recovery link is read once).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ---- UPI RECOVERY (mount) ----
    // If the browser died during a UPI app switch, the pending order is still
    // in localStorage. Poll the server: if the webhook already confirmed the
    // payment, unlock automatically. Runs once on mount, only within
    // PENDING_TTL_MS of the checkout.
    // It runs in the background: the button stays live, and a tap takes over
    // (see checkout()). The entry is NOT cleared when the poll ends unpaid: a
    // late UPI payment can still land, and the next tap must reopen that same
    // order (checkout() reads the entry itself) instead of creating another.
    const recoveredRef = useRef(false);
    useEffect(() => {
        if (recoveredRef.current) return;
        recoveredRef.current = true;
        const pending = readPendingEntry();
        if (!pending || Date.now() - pending.ts > PENDING_TTL_MS) return;
        const { orderId, pollToken, snap } = pending;
        const ctl = new AbortController();
        recoveryRef.current = { orderId, pollToken, snap, ctl };
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setRecovering(true);
        (async () => {
            const result = await pollPendingOrder(orderId, pollToken, { signal: ctl.signal });
            // A tap on the button took over (or the wall went away).
            if (ctl.signal.aborted || !alive.current) return;
            recoveryRef.current = null;
            setRecovering(false);
            if (result?.unlockKey) {
                try { localStorage.removeItem(PENDING_ORDER_KEY); } catch { }
                markPaidDevice();
                track('premium_unlock');
                // The page may have reloaded without the giver's edits (or
                // with other names): hand back the universe as it was paid for,
                // so the link matches the name the key is bound to.
                onUnlocked?.({ testMode: false, unlockKey: result.unlockKey, receiptKept: true, snapshotUrl: snap });
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // ---- Sticky mobile CTA ----
    // Appears only while the wall is on screen and the main button is not:
    // never a duplicate button in view, never a nag after the wall.
    useEffect(() => {
        const cta = ctaRef.current;
        const section = sectionRef.current;
        if (!cta || !section || typeof IntersectionObserver === 'undefined') return undefined;
        let ctaVisible = false;
        let sectionVisible = false;
        const update = () => setShowStickyCta(sectionVisible && !ctaVisible);
        const ctaObs = new IntersectionObserver(([e]) => {
            ctaVisible = e.isIntersecting;
            update();
        }, { threshold: 0.55 });
        const sectionObs = new IntersectionObserver(([e]) => {
            sectionVisible = e.isIntersecting;
            // The wall is on screen: a tap is likely next, warm Razorpay now.
            if (sectionVisible) preloadRazorpay();
            update();
        }, { threshold: 0.04 });
        ctaObs.observe(cta);
        sectionObs.observe(section);
        return () => {
            ctaObs.disconnect();
            sectionObs.disconnect();
        };
    }, []);

    // Hide the bottom bar while the on-screen keyboard is open.
    useEffect(() => {
        const vv = window.visualViewport;
        if (!vv) return undefined;
        const onResize = () => setKeyboardOpen(vv.height < window.innerHeight * 0.75);
        vv.addEventListener('resize', onResize);
        return () => vv.removeEventListener('resize', onResize);
    }, []);

    const stickyVisible = showStickyCta && !keyboardOpen;

    // The "add the names" nudge goes away as soon as both names are in.
    useEffect(() => {
        if (!name || !sender) return;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setStatus((st) => (st.names ? { phase: 'idle', message: '' } : st));
    }, [name, sender]);

    // Tell the rest of the page (the floating film pill) when the bar is up,
    // so two CTAs never stack in one corner.
    useEffect(() => {
        try {
            window.dispatchEvent(new CustomEvent('bgen:paywall_sticky', { detail: { visible: stickyVisible } }));
        } catch { }
        return () => {
            try {
                window.dispatchEvent(new CustomEvent('bgen:paywall_sticky', { detail: { visible: false } }));
            } catch { }
        };
    }, [stickyVisible]);

    const fail = (message) => setStatus({ phase: 'error', message });

    // Verification outcome unknown (network died after a possible payment):
    // never invite a retry. Lock the button, point at a human, and keep
    // polling quietly in case the webhook confirms it.
    const verifyUnknown = (err, order) => {
        track('grant_stuck', { amount: order?.amount, currency: order?.currency, label: 'universe_unconfirmed' });
        setStatus({ phase: 'unknown', message: err?.message || 'We could not confirm your payment. Do not pay again.' });
        if (order?.orderId && order?.pollToken) {
            pollOrderStatus(order.orderId, { token: order.pollToken, maxAttempts: 20, intervalMs: 3000 })
                .then((r) => {
                    if (r?.unlockKey) finishUnlock(r);
                })
                .catch(() => { });
        }
    };

    const validateContact = () => {
        const email = contact.email.trim();
        const phone = contact.phone.trim();
        if (!validEmail(email)) {
            setContactOpen(true);
            setContactError('That email looks incomplete. Fix it or leave it blank.');
            return null;
        }
        if (!validPhone(phone)) {
            setContactOpen(true);
            setContactError('That phone number looks incomplete. Fix it or leave it blank.');
            return null;
        }
        setContactError('');
        const saved = saveBuyerContact({ ...contact, email, phone });
        if ((email || phone) && !contactTracked.current) {
            contactTracked.current = true;
            track('paywall_contact_added');
        }
        return saved;
    };

    // `order` is the paid order. When no key came back (verify could not
    // persist the receipt), the pending entry STAYS and the order travels to
    // the page, which keeps polling its status for the key the webhook mints.
    function finishUnlock(receipt, snapshotUrl = null, order = null) {
        const key = receipt?.unlockKey || null;
        if (key) {
            try { localStorage.removeItem(PENDING_ORDER_KEY); } catch { }
        }
        markPaidDevice();
        track('premium_unlock');
        onUnlocked?.({
            testMode: false,
            unlockKey: key,
            receiptKept: !!key,
            snapshotUrl: typeof snapshotUrl === 'string' ? snapshotUrl : null,
            order: !key && order?.orderId && order?.pollToken ? { orderId: order.orderId, pollToken: order.pollToken } : null,
        });
    }

    const snapshot = () => {
        try {
            return (typeof getSnapshotUrl === 'function' && getSnapshotUrl()) || '';
        } catch {
            return '';
        }
    };

    // An earlier checkout for THIS universe that never finished: reopen that
    // exact order (same Razorpay order, same amount) instead of a new one,
    // so a payment that landed late can never be charged twice.
    // → true when this handled the tap (opened, unlocked or explained);
    //   false → the caller makes a new order.
    const reopenPending = async (pending) => {
        let data = null;
        try {
            const r = await fetch(`/api/premium/order/resume?orderId=${encodeURIComponent(pending.orderId)}&rt=${encodeURIComponent(pending.pollToken)}`);
            data = await r.json();
        } catch {
            return false;
        }
        if (!data?.success) {
            if (data?.code === 'superseded') {
                // The same letter is already paid (this order, or one made on
                // another device): never a second payment.
                setAlreadyPaid(true);
                setStatus({ phase: 'idle', message: '' });
                return true;
            }
            return false;
        }
        if (data.paid) {
            const paid = await pollPendingOrder(pending.orderId, pending.pollToken, { attempts: 2, intervalMs: 1500 });
            if (paid?.unlockKey) {
                finishUnlock(paid, pending.snap);
                return true;
            }
            setAlreadyPaid(true);
            setStatus({ phase: 'idle', message: '' });
            return true;
        }
        if (!data.keyId) return false;
        // Another currency than the one on screen: the buyer switched on
        // purpose, so this is a new order (the old one stays reopenable from
        // its recovery email).
        const wanted = region === 'IN' ? 'INR' : 'USD';
        if (data.order?.currency && data.order.currency !== wanted) return false;
        const snapshotUrl = snapshot() || null;
        try { localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify({ orderId: pending.orderId, pollToken: pending.pollToken, ts: Date.now(), snap: snapshotUrl })); } catch { }
        await reopenOrder({ ...data.order, keyId: data.keyId, pollToken: pending.pollToken }, { snapshotUrl, saved: false });
        return true;
    };

    const checkout = async () => {
        if (busy) return;

        // Counts every checkout attempt, including the sticky re-offer.
        track('paywall_cta_click');

        // The link is bound to the recipient's name and signed with the
        // giver's: both have to be real before anything is charged.
        if (!name || !sender) {
            const missing = !name ? 'to' : 'from';
            setStatus({
                phase: 'error',
                names: true,
                message: missing === 'to'
                    ? 'Add their name first. The private link is made just for them.'
                    : 'Sign it with your name, so they know it is from you.',
            });
            onNeedNames?.(missing);
            return;
        }

        const savedContact = validateContact();
        if (!savedContact) return;
        const buyerContact = formatBuyerContact(savedContact);
        preloadReadyPanel();

        // A tap during the background check takes over from it. Past that
        // window the order is still read straight from storage: an unpaid
        // order for THIS recipient is always reopened (REUSE_TTL_MS), never
        // replaced by a second one, because the first can still be paid late.
        const background = recoveryRef.current;
        if (background) {
            background.ctl.abort();
            recoveryRef.current = null;
            setRecovering(false);
        }
        const pending = background || readPendingEntry();
        if (pending && snapRecipient(pending.snap) === name.toLowerCase()) {
            setStatus({ phase: 'verifying', message: 'Reopening your earlier checkout…' });
            if (await reopenPending(pending)) return;
            setStatus({ phase: 'idle', message: '' });
        }

        setStatus({ phase: 'verifying', message: 'Contacting secure checkout…' });
        let order = null;
        try {
            // The BUILT magic link (all current edits, no key) so the receipt
            // email carries exactly what the giver made.
            const snapshotUrl = snapshot() || null;
            try {
                order = await createPremiumOrder(region, { tier: 'universe', snapshotUrl, buyerContact, boundTo: name || null });
            } catch (orderErr) {
                if (orderErr?.code !== 'TEST_MODE') {
                    track('order_create_failed');
                    track('order_failed', { amount: price.minor, currency: price.currency, label: codeLabel(orderErr?.serverCode) });
                }
                throw orderErr;
            }
            // Persist order ID + poll token (and the universe being paid for)
            // so we can recover if the browser dies during the UPI app switch.
            try { localStorage.setItem(PENDING_ORDER_KEY, JSON.stringify({ orderId: order.orderId, pollToken: order.pollToken, ts: Date.now(), snap: snapshotUrl })); } catch { }
            track('checkout_start', { amount: order.amount, currency: order.currency });
            setStatus({ phase: 'verifying', message: 'Opening secure checkout…' });

            // Background poll catches payments the Razorpay JS callback misses
            // (common with UPI intent on mobile: tab killed during app switch).
            const abort = new AbortController();
            const poll = pollOrderStatus(order.orderId, { token: order.pollToken, signal: abort.signal });

            let callbackOk = false;
            try {
                const resp = await openRazorpayCheckout({
                    order,
                    keyId: order.keyId,
                    tier: 'universe',
                    region,
                    buyerEmail: savedContact.email,
                    buyerPhone: savedContact.phone,
                    onOpen: () => track('checkout_open', { amount: order.amount, currency: order.currency }),
                });
                callbackOk = true;
                abort.abort();
                setStatus({ phase: 'verifying', message: 'Confirming your payment…' });
                const receipt = await verifyPremiumPayment({
                    provider: 'razorpay',
                    orderId: resp.razorpay_order_id,
                    paymentId: resp.razorpay_payment_id,
                    signature: resp.razorpay_signature,
                    snapshotUrl,
                    buyerContact,
                });
                finishUnlock(receipt, null, order);
            } catch (modalErr) {
                if (callbackOk) {
                    if (modalErr?.code === 'VERIFY_UNKNOWN') verifyUnknown(modalErr, order);
                    else fail(modalErr?.message || 'Verification failed.');
                    return;
                }

                // A concrete decline (card rejected, 3DS failed, …) means no
                // money is pending. Show the real reason immediately instead
                // of making the buyer wait through the UPI recovery window.
                if (modalErr?.code && modalErr.code !== 'DISMISSED') {
                    abort.abort();
                    track('payment_failed', { amount: order.amount, currency: order.currency, label: codeLabel(modalErr.code) });
                    fail(modalErr?.message || 'Payment failed. No money moved.');
                    return;
                }

                // Modal dismissed: the payment may still have gone through
                // via UPI. Give the background poll a few more seconds.
                track('checkout_dismiss', { amount: order.amount, currency: order.currency });
                setStatus({ phase: 'verifying', message: 'Checking payment status…' });
                const pollResult = await Promise.race([
                    poll,
                    new Promise((r) => setTimeout(() => r(null), 15_000)),
                ]);
                abort.abort();
                if (pollResult?.unlockKey) {
                    finishUnlock(pollResult);
                } else {
                    // Keep PENDING_ORDER_KEY for mount-recovery on next visit.
                    fail('Payment window closed. If money was deducted, it will unlock automatically when you revisit this page.');
                }
            }
        } catch (e) {
            if (e?.code === 'TEST_MODE') {
                setTestMode(true);
                setStatus({ phase: 'idle', message: '' });
            } else if (e?.code === 'VERIFY_UNKNOWN') {
                verifyUnknown(e, order);
            } else {
                fail(e?.message || 'Checkout failed. No money moved.');
            }
        }
    };

    // Reopen an existing, unpaid order. Same Razorpay order id, same amount:
    // no duplicate order, no double charge.
    // - saved (the recovery email's order): no snapshotUrl goes to verify.
    //   The order already holds the universe it was created for (and the
    //   name its link is bound to); this page was opened without those
    //   edits, and sending it would overwrite the receipt's link with one
    //   that cannot open.
    // - otherwise (this same universe, reopened here): the current edits
    //   travel, exactly like a fresh checkout.
    const reopenOrder = async (order, { snapshotUrl = null, saved = true } = {}) => {
        const savedContact = validateContact();
        if (!savedContact) return;

        setStatus({ phase: 'verifying', message: saved ? 'Reopening your saved checkout…' : 'Reopening your earlier checkout…' });
        const paidFor = saved ? order.snapshotUrl : snapshotUrl;
        const abort = new AbortController();
        const poll = pollOrderStatus(order.orderId, { token: order.pollToken, signal: abort.signal });
        let callbackOk = false;
        try {
            const resp = await openRazorpayCheckout({
                order,
                keyId: order.keyId,
                tier: 'universe',
                region: order.currency === 'INR' ? 'IN' : 'INTL',
                buyerEmail: savedContact.email,
                buyerPhone: savedContact.phone,
                onOpen: () => track('checkout_open', { amount: order.amount, currency: order.currency }),
            });
            callbackOk = true;
            abort.abort();
            setStatus({ phase: 'verifying', message: 'Confirming your payment…' });
            const receipt = await verifyPremiumPayment({
                provider: 'razorpay',
                orderId: resp.razorpay_order_id,
                paymentId: resp.razorpay_payment_id,
                signature: resp.razorpay_signature,
                ...(saved || !snapshotUrl ? {} : { snapshotUrl }),
                buyerContact: formatBuyerContact(savedContact),
            });
            finishUnlock(receipt, paidFor, order);
        } catch (modalErr) {
            if (callbackOk) {
                if (modalErr?.code === 'VERIFY_UNKNOWN') verifyUnknown(modalErr, order);
                else fail(modalErr?.message || 'Verification failed.');
                return;
            }
            if (modalErr?.code && modalErr.code !== 'DISMISSED') {
                abort.abort();
                track('payment_failed', { amount: order.amount, currency: order.currency, label: codeLabel(modalErr.code) });
                fail(modalErr?.message || 'Payment failed. No money moved.');
                return;
            }
            track('checkout_dismiss', { amount: order.amount, currency: order.currency });
            setStatus({ phase: 'verifying', message: 'Checking payment status…' });
            const pollResult = await Promise.race([
                poll,
                new Promise((r) => setTimeout(r, 15_000)),
            ]);
            abort.abort();
            if (pollResult?.unlockKey) finishUnlock(pollResult, paidFor);
            else fail(saved ? 'Payment window closed. Your saved checkout is still here. Try again anytime.' : 'Payment window closed. If money was deducted, it will unlock automatically when you revisit this page.');
        }
    };

    // Resume the exact unpaid order from the recovery email.
    const resumeCheckout = async () => {
        if (!resume || busy) return;
        track('paywall_resume_click');
        preloadReadyPanel();
        await reopenOrder(resume, { saved: true });
    };

    const simulate = async () => {
        preloadReadyPanel();
        setStatus({ phase: 'verifying', message: 'Simulating payment…' });
        try {
            await verifyPremiumPayment({ provider: 'test' });
            track('premium_unlock');
            onUnlocked?.({ testMode: true, unlockKey: null });
        } catch (e) {
            fail(e?.message || 'Something went wrong.');
        }
    };

    // What they get, stated once, plainly, and true (see entitlements).
    const inside = [
        { t: 'Your letter, in your words', d: 'The centrepiece. Write it like you talk.', done: letterWritten ? 'Written' : '' },
        { t: 'Up to 6 reasons and 3 promises', d: 'The part they screenshot.', done: reasonsCount + vowsCount ? `${reasonsCount + vowsCount} added` : '' },
        { t: 'An album of up to 12 photos', d: 'Instant-film cards that open full screen.', done: photosCount ? `${photosCount} added` : '' },
        { t: `A short film starring ${who}`, d: 'Four scenes and a candle wish, swipeable like a story.', done: '' },
        { t: 'A keepsake image to save', d: '1080 × 1350, made for a wallpaper.', done: '' },
        { t: 'One private link, theirs to keep', d: 'Opens on any phone. No app, no account, and we set no expiry date.', done: '' },
    ];

    const contactSummary = [contact.email, contact.phone].filter(Boolean).join(' · ');

    return (
        <section ref={sectionRef} id="prm-paywall" className="relative scroll-mt-14 px-5 py-20 sm:px-8 sm:py-28" aria-labelledby="prm-paywall-title">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(50%_40%_at_50%_0%,rgba(255,178,62,0.08),transparent_70%)]" aria-hidden="true" />
            <div className="relative mx-auto max-w-5xl">
                <div className="mx-auto max-w-2xl text-center lg:mx-0 lg:max-w-none lg:text-left">
                    <p className="eyebrow-velvet">The Love Letter Universe</p>
                    <h2 id="prm-paywall-title" className="mt-3 font-display text-display-l text-velvet-ink">
                        Give {who} the whole universe
                    </h2>
                    <p className="mx-auto mt-3 max-w-xl text-body-l text-velvet-muted lg:mx-0">
                        Your letter, your reasons, your photos and a short film, sealed at one private link. Preview everything free. Pay only to unlock.
                    </p>
                </div>

                <div className="mt-10 grid items-start gap-10 lg:mt-12 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-14">
                    {/* Their real keepsake, watermarked */}
                    <figure className="mx-auto w-full max-w-[280px] lg:sticky lg:top-20 lg:max-w-[340px]">
                        <KeepsakeCard
                            to={name || sampleName || 'You'}
                            from={fromName}
                            photoUrl={photoUrl}
                            dedication={dedication}
                            occasionLabel={occasionLabel}
                            theme={keepsakeTheme}
                            unlocked={false}
                            hideActions
                        />
                        <figcaption className="mt-3 text-center text-sm text-velvet-muted">
                            {name ? `${name}’s keepsake` : 'Their keepsake'}, made from what you wrote. Watermarked until you unlock.
                        </figcaption>
                    </figure>

                    <div>
                        <ul className="divide-y divide-velvet-line rounded-card border border-velvet-line bg-velvet-2/60">
                            {inside.map((r) => (
                                <li key={r.t} className="flex items-start gap-3.5 px-4 py-3.5 sm:px-5">
                                    <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border border-velvet-line bg-velvet-3">
                                        <Check size={14} {...I} className="text-velvet-ink" />
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-[15px] font-semibold text-velvet-ink">{r.t}</span>
                                        <span className="mt-0.5 block text-sm leading-snug text-velvet-muted">{r.d}</span>
                                    </span>
                                    {r.done ? (
                                        <span className="mt-0.5 shrink-0 rounded-full border border-velvet-line px-2.5 py-1 text-xs font-medium text-velvet-muted">
                                            {r.done}
                                        </span>
                                    ) : null}
                                </li>
                            ))}
                        </ul>

                        <div className="mt-8">
                            <p className="flex items-baseline gap-3">
                                <span className="font-display text-price tabular-nums text-velvet-ink" data-price-tier="universe">{price.label}</span>
                                <span className="text-[15px] text-velvet-muted">one-time, for everything above</span>
                            </p>
                            <p className="mt-1 text-sm text-velvet-muted">Less than a printed greeting card, and it plays their song.</p>
                        </div>

                        {resumeLoading ? (
                            <p className="mt-5 flex items-center gap-2 text-sm text-velvet-muted" role="status">
                                <FlameSpinner size={16} tone="gold" /> Checking your saved checkout…
                            </p>
                        ) : null}
                        {recovering ? (
                            <p className="mt-5 flex items-center gap-2 text-sm text-velvet-muted" role="status">
                                <FlameSpinner size={16} tone="gold" /> Checking an earlier payment in the background…
                            </p>
                        ) : null}
                        {alreadyPaid ? (
                            <div className="mt-5 rounded-2xl border border-gold-600/60 bg-velvet-2 p-4" role="status">
                                <p className="text-[15px] font-semibold text-velvet-ink">This checkout is already paid</p>
                                <p className="mt-1 text-sm leading-relaxed text-velvet-muted">
                                    Do not pay again. Your private link is in your receipt email. Not there? Message us your payment ID and we will send it.
                                </p>
                                <div className="mt-3">
                                    <SupportCard compact />
                                </div>
                            </div>
                        ) : null}
                        {resume ? (
                            <div className="mt-5 rounded-2xl border border-gold-600/60 bg-velvet-2 p-4">
                                <p className="text-[15px] font-semibold text-velvet-ink">Your checkout is still saved</p>
                                <p className="mt-1 text-sm leading-relaxed text-velvet-muted">
                                    Nothing was charged. Pick up the same order. Your card and details are waiting.
                                </p>
                                <Button
                                    variant="velvet"
                                    fullWidth
                                    className="mt-3"
                                    onClick={resumeCheckout}
                                    onPointerDown={preloadRazorpay}
                                    disabled={busy}
                                    leading={<RotateCcw size={18} {...I} />}
                                >
                                    {`Finish my saved checkout · ${formatMoney(resume.amount, resume.currency)}`}
                                </Button>
                            </div>
                        ) : null}

                        {/* Tapped in from Instagram or Facebook? Say once that the browser pays better. Never blocks the button. */}
                        <InAppHint context="universe" className="mt-5" />

                        <div ref={ctaRef} className="mt-5">
                            <Button
                                variant="vip"
                                size="lg"
                                fullWidth
                                onClick={checkout}
                                onPointerDown={preloadRazorpay}
                                loading={verifying}
                                disabled={unknown}
                                aria-label={ctaLabel}
                                className="!h-auto min-h-[56px] py-2.5"
                            >
                                <span className="flex flex-col items-center gap-1 leading-tight">
                                    <span className="text-[17px] font-semibold">{ctaLabel}</span>
                                    <span className="text-[13px] font-medium text-ink/70">Give {who} the full universe</span>
                                </span>
                            </Button>
                        </div>

                        <PayNote region={region} tone="velvet" align="left" oneTime topic="my Love Letter" />

                        {testMode ? (
                            <button
                                type="button"
                                onClick={simulate}
                                disabled={busy}
                                className="press mt-3 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-dashed border-velvet-line px-4 text-sm font-medium text-velvet-muted hover:text-velvet-ink disabled:opacity-60"
                            >
                                <FlaskConical size={16} {...I} />
                                Live payments are not connected yet. Simulate success (test mode)
                            </button>
                        ) : null}

                        <div aria-live="polite">
                            {status.phase === 'verifying' && status.message ? (
                                <p role="status" className="mt-4 flex items-center gap-2 text-sm font-medium text-velvet-ink">
                                    <FlameSpinner size={16} tone="gold" /> {status.message}
                                </p>
                            ) : null}
                        </div>
                        {status.phase === 'error' ? (
                            <p role="alert" className="mt-4 rounded-xl border border-danger/50 bg-danger/10 px-4 py-3 text-sm font-medium text-[#fecaca]">
                                {status.message}
                            </p>
                        ) : null}
                        {unknown ? (
                            <div role="alert" className="mt-4 space-y-3">
                                <p className="rounded-xl border border-gold-600/60 bg-velvet-2 px-4 py-3 text-sm font-medium leading-relaxed text-velvet-ink">
                                    {status.message} We are still checking in the background and will unlock this page by itself if it went through.
                                </p>
                                <SupportCard />
                            </div>
                        ) : null}

                        <TrustRow tone="velvet" compact className="mt-6" />
                        <PriceToggle tone="velvet" className="mt-1" />

                        {/* Receipt details: optional, below the button, out of the way. */}
                        <div className="mt-4 border-t border-velvet-line pt-2">
                            <button
                                type="button"
                                onClick={() => setContactOpen((v) => !v)}
                                aria-expanded={contactOpen}
                                aria-controls="prm-receipt-fields"
                                className="flex min-h-[44px] w-full items-center justify-between gap-3 text-left text-[15px] font-medium text-velvet-ink"
                            >
                                <span className="flex min-w-0 items-center gap-2">
                                    <Mail size={18} {...I} className="shrink-0 text-velvet-muted" />
                                    <span className="truncate">
                                        Email my receipt <span className="text-velvet-muted">(optional)</span>
                                    </span>
                                </span>
                                <ChevronDown size={18} {...I} className={`shrink-0 text-velvet-muted transition-transform duration-240 ${contactOpen ? 'rotate-180' : ''}`} />
                            </button>
                            {!contactOpen && contactSummary ? (
                                <p className="-mt-1 pb-2 pl-[26px] text-sm text-velvet-muted">Receipt goes to {contactSummary}</p>
                            ) : null}
                            <div id="prm-receipt-fields" hidden={!contactOpen} className="pb-2 pt-1">
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                    <div>
                                        <label htmlFor="prm-buyer-email" className="prm-label text-velvet-ink">Email</label>
                                        <input
                                            id="prm-buyer-email"
                                            type="email"
                                            value={contact.email}
                                            onChange={(e) => setContact((c) => ({ ...c, email: e.target.value }))}
                                            onFocus={() => track('paywall_contact_focus')}
                                            placeholder="you@example.com"
                                            autoComplete="email"
                                            inputMode="email"
                                            className="prm-input"
                                        />
                                    </div>
                                    <div>
                                        <label htmlFor="prm-buyer-phone" className="prm-label text-velvet-ink">Phone</label>
                                        <input
                                            id="prm-buyer-phone"
                                            type="tel"
                                            value={contact.phone}
                                            onChange={(e) => setContact((c) => ({ ...c, phone: e.target.value }))}
                                            onFocus={() => track('paywall_contact_focus')}
                                            placeholder="+91…"
                                            autoComplete="tel"
                                            inputMode="tel"
                                            className="prm-input"
                                        />
                                    </div>
                                </div>
                                {contactError ? (
                                    <p role="alert" className="mt-2 text-sm font-medium text-[#fecaca]">{contactError}</p>
                                ) : null}
                                <p className="mt-2 text-sm leading-relaxed text-velvet-muted">
                                    Only for your receipt, and to recover this unlock if checkout is interrupted. Never shown on the gift.
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Sticky mobile re-offer: same checkout, within thumb reach.
                Portaled to <body> so no ancestor can trap or misplace it. */}
            {mounted && stickyVisible
                ? createPortal(
                    <div className="prm-sticky fixed inset-x-0 bottom-0 z-40 sm:hidden">
                        <Button
                            variant="vip"
                            size="lg"
                            fullWidth
                            onClick={resume ? resumeCheckout : checkout}
                            onPointerDown={preloadRazorpay}
                            loading={verifying}
                            disabled={unknown}
                            aria-label={resume ? `Finish my saved checkout · ${formatMoney(resume.amount, resume.currency)}` : ctaLabel}
                        >
                            {resume ? `Finish my saved checkout · ${formatMoney(resume.amount, resume.currency)}` : ctaLabel}
                        </Button>
                        <p className="mt-1.5 text-center text-xs text-velvet-muted">{TRUST.methods}</p>
                    </div>,
                    document.body
                )
                : null}
        </section>
    );
}
