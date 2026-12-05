'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { CalendarClock, Check, ChevronDown, Lock, Mail, Send, X } from 'lucide-react';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { track } from '@/lib/track';
import { loadBuyerContact } from '@/lib/payments';
import { cn, isValidEmail } from '@/lib/utils';

/**
 * Scheduled delivery (owner only; WP6 never renders it for recipients).
 *
 * Entitled (Premiere+, or legacy VIP rows): two honest paths, matching the backend:
 *   - recipient email → we send the card automatically at the chosen time.
 *   - creator email   → we email the creator a ready-to-send WhatsApp link.
 * No WhatsApp provider is connected, so the UI never promises an automatic
 * WhatsApp message.
 *
 * Not entitled: a locked teaser row, "Deliver at 12:00 AM on {date} · Premiere",
 * that opens the upgrade sheet (vip:open { plan:'premiere', source:'delivery' }).
 *
 * Styled from the card's own [data-theme] variables so it sits inside any look.
 */

// --card-border is a full border shorthand in themes.css; field hairlines mix
// the theme's text colour (the class border colour is the fallback where
// color-mix is unsupported, because an invalid inline value is dropped).
const SURFACE = {
    background: 'var(--card-bg, rgba(255,255,255,0.86))',
    color: 'var(--text-primary, #1c1917)',
    border: 'var(--card-border, 1px solid rgba(28,25,23,0.12))',
};
const HAIRLINE = 'color-mix(in srgb, var(--text-primary, #1c1917) 18%, transparent)';
const FIELD = {
    background: 'var(--bg-primary, #ffffff)',
    color: 'var(--text-primary, #1c1917)',
    borderColor: HAIRLINE,
};
const SUB = { color: 'var(--text-secondary, #57534e)' };
// --accent-ink is each look's text-safe accent (--accent-color can fail
// contrast as text on the light looks).
const ACCENT = { color: 'var(--accent-ink, var(--accent-color, #c5401a))' };

function pad(n) {
    return String(n).padStart(2, '0');
}

function parseDay(birthdayDate) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(birthdayDate || ''));
    return m ? { y: Number(m[1]), mo: Number(m[2]), d: Number(m[3]) } : null;
}

/** A Date as the `YYYY-MM-DDTHH:mm` value a datetime-local input takes (local time). */
function toLocalInput(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Midnight on their birthday (the Premiere promise), else tomorrow 9:00 AM. */
function defaultLocalDateTime(birthdayDate) {
    const now = new Date();
    let target = null;
    const day = parseDay(birthdayDate);
    if (day) {
        const midnight = new Date(day.y, day.mo - 1, day.d, 0, 0, 0, 0);
        if (midnight.getTime() > now.getTime() + 5 * 60 * 1000) target = midnight;
    }
    if (!target) {
        target = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        target.setHours(9, 0, 0, 0);
    }
    return toLocalInput(target);
}

function formatSchedule(value) {
    if (!value) return '';
    try {
        return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
    } catch {
        return '';
    }
}

function shortDay(birthdayDate) {
    const day = parseDay(birthdayDate);
    if (!day) return '';
    try {
        // Non-breaking: "Dec 2" never splits across lines.
        return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(new Date(day.y, day.mo - 1, day.d)).replace(/ /g, '\u00a0');
    } catch {
        return `${day.d}/${day.mo}`;
    }
}

function readToken(pageId) {
    try { return localStorage.getItem(`bgen_edit_token_${pageId}`) || ''; } catch { return ''; }
}

/** True while 12:00 AM on their birthday is still ahead (never promise a past midnight). */
function midnightAhead(birthdayDate) {
    const day = parseDay(birthdayDate);
    if (!day) return false;
    return new Date(day.y, day.mo - 1, day.d, 0, 0, 0, 0).getTime() > Date.now() + 5 * 60 * 1000;
}

/** A card made before edit links existed: nobody can prove they own it, so the server refuses to schedule. */
function LegacyLocked() {
    return (
        <section className="mb-14 px-4" aria-label="Scheduled delivery">
            <div className="mx-auto flex max-w-xl items-start gap-3 rounded-2xl p-4 shadow-soft" style={SURFACE}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[rgba(127,127,127,0.35)]" style={{ ...ACCENT, borderColor: HAIRLINE }}>
                    <Lock size={18} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug">Scheduling is not available on this card</span>
                    <span className="mt-0.5 block text-sm leading-snug" style={SUB}>
                        This card was made before editing links existed, so we cannot tell it is yours.{' '}
                        <a href="/contact" className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4" style={ACCENT}>
                            Contact support
                        </a>{' '}
                        and we will help.
                    </span>
                </span>
            </div>
        </section>
    );
}

function LockedTeaser({ pageId, birthdayDate }) {
    const known = !!parseDay(birthdayDate);
    const day = midnightAhead(birthdayDate) ? shortDay(birthdayDate) : '';
    // Known date whose midnight has passed: no 12:00 AM promise, just the feature.
    const title = day
        ? `Deliver at 12:00 AM on ${day}`
        : known ? 'Schedule the delivery' : 'Deliver at 12:00 AM on their birthday';
    const open = () => {
        track('delivery_teaser_click', { path: '/b/[id]#premiere' });
        try {
            window.dispatchEvent(new CustomEvent('vip:open', { detail: { plan: 'premiere', source: 'delivery' } }));
        } catch { }
    };
    return (
        <section className="mb-14 px-4" aria-label="Scheduled delivery" data-page={pageId}>
            <button
                type="button"
                onClick={open}
                className="press mx-auto flex w-full max-w-xl items-center gap-3 rounded-2xl p-4 text-left shadow-soft"
                style={SURFACE}
            >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-600/40 bg-gold-soft text-gold-800">
                    <Lock size={18} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug">
                        {title}
                        <span className="font-normal" style={SUB}> · Premiere</span>
                    </span>
                    <span className="mt-0.5 block text-sm leading-snug" style={SUB}>
                        {day || !known
                            ? <>We send it the minute their birthday starts, so you don&apos;t have to stay up.</>
                            : 'Pick the exact moment it lands in their inbox.'}
                    </span>
                </span>
                <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" className="-rotate-90 shrink-0" style={SUB} />
            </button>
        </section>
    );
}

/**
 * DeliveryScheduler({ pageId, entitled, plan, birthdayDate, defaultCreatorEmail = '', autoOpen = false })
 * The legacy `isVip` prop is still accepted: entitled = entitled ?? isVip.
 */
export default function DeliveryScheduler({
    pageId,
    entitled,
    isVip,
    plan = null,
    birthdayDate = null,
    defaultCreatorEmail = '',
    autoOpen = false,
}) {
    const allowed = entitled ?? isVip ?? false;
    const [needsPremiere, setNeedsPremiere] = useState(false);
    const [legacyLocked, setLegacyLocked] = useState(false);
    const markNeedsPremiere = useCallback(() => setNeedsPremiere(true), []);
    const markLegacyLocked = useCallback(() => setLegacyLocked(true), []);

    if (!pageId) return null;
    if (!allowed || needsPremiere) return <LockedTeaser pageId={pageId} birthdayDate={birthdayDate} />;
    if (legacyLocked) return <LegacyLocked />;
    return (
        <Scheduler
            pageId={pageId}
            birthdayDate={birthdayDate}
            defaultCreatorEmail={defaultCreatorEmail}
            autoOpen={autoOpen}
            onNeedsPremiere={markNeedsPremiere}
            onLegacyLocked={markLegacyLocked}
        />
    );
}

function Scheduler({ pageId, birthdayDate, defaultCreatorEmail, autoOpen, onNeedsPremiere, onLegacyLocked }) {
    const [open, setOpen] = useState(!!autoOpen);
    const [loading, setLoading] = useState(false);
    const [delivery, setDelivery] = useState(null);
    const [scheduledAt, setScheduledAt] = useState(() => defaultLocalDateTime(birthdayDate));
    const [recipientEmail, setRecipientEmail] = useState('');
    const [creatorEmail, setCreatorEmail] = useState(() => {
        if (defaultCreatorEmail) return defaultCreatorEmail;
        try { return loadBuyerContact().email || ''; } catch { return ''; }
    });
    const [status, setStatus] = useState({ phase: 'idle', message: '' });
    const rootRef = useRef(null);
    // Set once the owner touches a field, so a slow schedule load never
    // overwrites what they are typing.
    const edited = useRef(false);
    const panelId = useId();
    const whenId = useId();
    const toId = useId();
    const ccId = useId();

    const timezone = useMemo(() => {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata'; } catch { return 'Asia/Kolkata'; }
    }, []);

    // ?schedule=1: bring it into view, already expanded.
    useEffect(() => {
        if (!autoOpen) return undefined;
        const t = setTimeout(() => {
            const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            rootRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
        }, 350);
        return () => clearTimeout(t);
    }, [autoOpen]);

    useEffect(() => {
        const token = readToken(pageId);
        if (!token) return undefined;
        let alive = true;
        fetch(`/api/delivery?pageId=${encodeURIComponent(pageId)}`, { headers: { 'x-edit-token': token } })
            .then(async (r) => {
                const data = await r.json().catch(() => ({}));
                if (!alive) return;
                if (r.status === 402 && data?.code === 'needs_premiere') {
                    onNeedsPremiere?.();
                    return;
                }
                if (r.status === 403 && data?.code === 'legacy_card_locked') {
                    onLegacyLocked?.();
                    return;
                }
                if (data?.success && data.delivery && data.delivery.status !== 'cancelled') {
                    setDelivery(data.delivery);
                    if (edited.current) return;
                    setRecipientEmail(data.delivery.recipientEmail || '');
                    setCreatorEmail(data.delivery.creatorEmail || '');
                    // Editing keeps the time they chose. A time already past (a
                    // delivery that went out) can't be re-saved, so that one
                    // falls back to the default.
                    const when = new Date(data.delivery.scheduledAt);
                    if (!Number.isNaN(when.getTime()) && when.getTime() > Date.now()) setScheduledAt(toLocalInput(when));
                }
            })
            .catch(() => { });
        return () => { alive = false; };
    }, [pageId, onNeedsPremiere, onLegacyLocked]);

    const save = async () => {
        const token = readToken(pageId);
        if (!token) {
            setStatus({ phase: 'error', message: 'Open this card from the browser where you created it to schedule delivery.' });
            return;
        }
        if (!scheduledAt) {
            setStatus({ phase: 'error', message: 'Pick a delivery date and time.' });
            return;
        }
        const to = String(recipientEmail || '').trim();
        const cc = String(creatorEmail || '').trim();
        if (to && !isValidEmail(to)) {
            setStatus({ phase: 'error', message: 'Enter a valid recipient email, or leave it blank.' });
            return;
        }
        if (cc && !isValidEmail(cc)) {
            setStatus({ phase: 'error', message: 'Enter a valid email for your send reminder.' });
            return;
        }
        if (!to && !cc) {
            setStatus({ phase: 'error', message: 'Add their email for automatic delivery, or your own for a send reminder.' });
            return;
        }

        setLoading(true);
        setStatus({ phase: 'saving', message: 'Saving the schedule…' });
        try {
            const res = await fetch('/api/delivery', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'x-edit-token': token },
                body: JSON.stringify({
                    pageId,
                    scheduledAt: new Date(scheduledAt).toISOString(),
                    timezone,
                    recipientEmail: to || null,
                    creatorEmail: cc || null,
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.status === 402 && data?.code === 'needs_premiere') {
                onNeedsPremiere?.();
                return;
            }
            if (res.status === 403 && data?.code === 'legacy_card_locked') {
                onLegacyLocked?.();
                return;
            }
            if (!res.ok || !data.success) throw new Error(data.error || 'Could not save the schedule.');
            setDelivery(data.delivery);
            setStatus({
                phase: 'saved',
                message: to
                    ? `Scheduled. We'll email the card to ${to} within 5 minutes of the chosen time.`
                    : `Scheduled. We'll email you a ready-to-send WhatsApp link within 5 minutes of the chosen time.`,
            });
            track('delivery_scheduled', { path: '/b/[id]' });
        } catch (err) {
            setStatus({ phase: 'error', message: err?.message || 'Could not save the schedule.' });
        } finally {
            setLoading(false);
        }
    };

    const cancel = async () => {
        const token = readToken(pageId);
        if (!token) return;
        setLoading(true);
        try {
            const res = await fetch(`/api/delivery?pageId=${encodeURIComponent(pageId)}`, {
                method: 'DELETE',
                headers: { 'x-edit-token': token },
            });
            const data = await res.json().catch(() => ({}));
            if (res.status === 403 && data?.code === 'legacy_card_locked') {
                onLegacyLocked?.();
                return;
            }
            if (!res.ok || !data.success) throw new Error(data.error || 'Could not cancel the schedule.');
            setDelivery(null);
            setStatus({ phase: 'saved', message: 'Scheduled delivery cancelled.' });
            track('delivery_cancelled', { path: '/b/[id]' });
        } catch (err) {
            setStatus({ phase: 'error', message: err?.message || 'Could not cancel the schedule.' });
        } finally {
            setLoading(false);
        }
    };

    const active = delivery && delivery.status !== 'cancelled' ? delivery : null;
    const fieldClass = 'h-[52px] w-full rounded-xl border border-[rgba(127,127,127,0.35)] px-4 text-base focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2';

    return (
        <section ref={rootRef} className="mb-14 scroll-mt-24 px-4" aria-label="Scheduled delivery">
            <div className="mx-auto max-w-xl rounded-2xl p-4 shadow-soft sm:p-5" style={SURFACE}>
                <button
                    type="button"
                    onClick={() => setOpen((v) => !v)}
                    className="press flex min-h-[48px] w-full items-center justify-between gap-3 text-left"
                    aria-expanded={open}
                    aria-controls={panelId}
                >
                    <span className="flex items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[rgba(127,127,127,0.35)]" style={{ ...ACCENT, borderColor: HAIRLINE }}>
                            <CalendarClock size={18} strokeWidth={1.75} aria-hidden="true" />
                        </span>
                        <span>
                            <span className="block text-[15px] font-semibold">Schedule the delivery</span>
                            <span className="mt-0.5 block text-sm leading-snug" style={SUB}>
                                {active
                                    ? `Set for ${formatSchedule(active.scheduledAt)}`
                                    : 'Send it at the right moment, even if you are busy.'}
                            </span>
                        </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-sm font-semibold" style={ACCENT}>
                        {open ? 'Hide' : active ? 'Edit' : 'Set up'}
                        <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className={cn('transition-transform duration-240 ease-expo motion-reduce:transition-none', open && 'rotate-180')} />
                    </span>
                </button>

                {open ? (
                    <div id={panelId} className="mt-4 flex flex-col gap-4">
                        {active ? (
                            <p className="flex items-start gap-2 rounded-xl border border-[rgba(127,127,127,0.35)] px-3.5 py-3 text-sm" style={FIELD}>
                                <Check size={16} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" style={ACCENT} />
                                <span>
                                    <span className="font-semibold">{formatSchedule(active.scheduledAt)}</span>
                                    {active.recipientEmail ? ` · email to ${active.recipientEmail}` : ' · WhatsApp reminder to you'}
                                    {active.status === 'sent' ? ' · sent' : ''}
                                </span>
                            </p>
                        ) : null}

                        <div className="flex flex-col gap-1.5">
                            <label htmlFor={whenId} className="text-sm font-semibold">Delivery time</label>
                            <input
                                id={whenId}
                                type="datetime-local"
                                value={scheduledAt}
                                onChange={(e) => { edited.current = true; setScheduledAt(e.target.value); }}
                                className={fieldClass}
                                style={FIELD}
                            />
                            <span className="text-sm leading-snug" style={SUB}>
                                Times are in {timezone}. Cards go out within 5 minutes of this time.
                            </span>
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label htmlFor={toId} className="text-sm font-semibold">
                                Their email <span className="font-normal" style={SUB}>(best: it sends itself)</span>
                            </label>
                            <input
                                id={toId}
                                type="email"
                                inputMode="email"
                                autoComplete="off"
                                placeholder="their@email.com"
                                value={recipientEmail}
                                onChange={(e) => { edited.current = true; setRecipientEmail(e.target.value); }}
                                className={fieldClass}
                                style={FIELD}
                            />
                        </div>

                        <div className="flex flex-col gap-1.5">
                            <label htmlFor={ccId} className="text-sm font-semibold">
                                Your email <span className="font-normal" style={SUB}>(for a WhatsApp send reminder)</span>
                            </label>
                            <input
                                id={ccId}
                                type="email"
                                inputMode="email"
                                autoComplete="email"
                                placeholder="you@email.com"
                                value={creatorEmail}
                                onChange={(e) => { edited.current = true; setCreatorEmail(e.target.value); }}
                                className={fieldClass}
                                style={FIELD}
                            />
                        </div>

                        <p className="flex items-start gap-2 text-sm leading-relaxed" style={SUB}>
                            <Mail size={16} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" />
                            <span>With their email, the card sends itself. Without it, we email you a ready-to-send WhatsApp link. We never message them from an unknown number.</span>
                        </p>

                        {status.phase === 'error' ? (
                            <p role="alert" className="text-sm font-semibold text-danger">{status.message}</p>
                        ) : null}
                        {status.phase === 'saved' ? (
                            <p role="status" className="text-sm font-semibold" style={ACCENT}>{status.message}</p>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={save}
                                disabled={loading}
                                aria-busy={loading || undefined}
                                className="press inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-[15px] font-semibold disabled:opacity-60"
                                style={{ background: 'var(--text-primary, #1c1917)', color: 'var(--bg-primary, #ffffff)' }}
                            >
                                {loading ? <FlameSpinner size={16} tone="ink" className="!text-current" /> : <Send size={16} strokeWidth={1.75} aria-hidden="true" />}
                                {active ? 'Update schedule' : 'Schedule delivery'}
                            </button>
                            {active ? (
                                <button
                                    type="button"
                                    onClick={cancel}
                                    disabled={loading}
                                    className="press inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[rgba(127,127,127,0.35)] px-4 text-[15px] font-semibold disabled:opacity-60"
                                    style={FIELD}
                                >
                                    <X size={16} strokeWidth={1.75} aria-hidden="true" />
                                    Cancel delivery
                                </button>
                            ) : null}
                        </div>
                    </div>
                ) : null}
            </div>
        </section>
    );
}
