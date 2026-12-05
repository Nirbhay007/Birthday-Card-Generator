'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Bell, Check } from 'lucide-react';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { saveBuyerContact, loadBuyerContact } from '@/lib/payments';
import { track } from '@/lib/track';
import { cn, isValidEmail } from '@/lib/utils';
import { readEditToken } from './useCardCheckout';

/**
 * Switch({ checked, onChange, label, description, tone = 'velvet'|'paper', disabled })
 * A real role="switch" button: the whole row is the 44px+ target.
 */
export function Switch({ checked, onChange, label, description, tone = 'velvet', disabled = false, className, id }) {
    const velvet = tone !== 'paper';
    return (
        <button
            id={id}
            type="button"
            role="switch"
            aria-checked={checked}
            disabled={disabled}
            onClick={() => onChange?.(!checked)}
            className={cn(
                'press flex min-h-[52px] w-full items-center justify-between gap-4 rounded-2xl text-left disabled:cursor-not-allowed disabled:opacity-50',
                className,
            )}
        >
            <span className="min-w-0">
                <span className={cn('block text-[15px] font-semibold leading-snug', velvet ? 'text-velvet-ink' : 'text-ink')}>{label}</span>
                {description ? (
                    <span className={cn('mt-0.5 block text-sm leading-snug text-pretty', velvet ? 'text-velvet-muted' : 'text-muted')}>{description}</span>
                ) : null}
            </span>
            <span
                aria-hidden="true"
                className={cn(
                    'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors duration-160 ease-std',
                    checked
                        ? (velvet ? 'border-velvet-ink bg-velvet-ink' : 'border-brand-600 bg-brand-600')
                        : (velvet ? 'border-velvet-ink/30 bg-velvet-3' : 'border-line-strong bg-paper-2'),
                )}
            >
                <span
                    className={cn(
                        'absolute left-[3px] h-5 w-5 rounded-full shadow-soft transition-transform duration-240 ease-expo motion-reduce:transition-none',
                        checked ? 'translate-x-5' : 'translate-x-0',
                        checked ? (velvet ? 'bg-velvet' : 'bg-white') : (velvet ? 'bg-velvet-muted' : 'bg-white'),
                    )}
                />
            </span>
        </button>
    );
}

const FIELD = 'h-[52px] w-full rounded-xl border border-velvet-line bg-velvet-3 px-4 text-base text-velvet-ink placeholder:text-velvet-muted/70 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold-300';

/**
 * ReminderToggle({ cardId, birthdayDate, saved = null })
 *
 * One switch, OFF by default: "Email me about this card". Turning it on is a
 * promise of exactly three kinds of email, each only about this card, and the
 * copy says so: a note when they open it (once), a day-before note while the
 * card can still be made to open at midnight (once, only below Premiere), and
 * a reminder the week before next year's birthday. Unsubscribe covers all
 * three (reminderOptOutAt).
 * `saved` ({ email, phone? }) is a reminder the card already has (from the
 * owner GET): the switch starts ON with it, so turning it off really opts out.
 * Turning it on reveals the email (prefilled from this browser's receipt
 * details) and an optional WhatsApp number; the reminder saves itself once
 * the email is valid (PATCH with the edit token). Nothing is ever saved while
 * the switch is off, and closing the sheet never opts anyone in silently.
 */
export default function ReminderToggle({ cardId, birthdayDate = null, saved = null }) {
    const [on, setOn] = useState(false);
    const [email, setEmail] = useState('');
    const [phone, setPhone] = useState('');
    const [date, setDate] = useState(birthdayDate || '');
    const [status, setStatus] = useState({ phase: 'idle', message: '' });
    const savedRef = useRef(null); // last saved signature, or null when nothing is saved
    const [touched, setTouched] = useState(false);

    // A reminder the server already has: start ON from it (until they touch the switch).
    const savedEmail = typeof saved?.email === 'string' ? saved.email.trim() : '';
    const savedPhone = typeof saved?.phone === 'string' ? saved.phone.trim() : '';
    const savedSig = savedEmail ? `${savedEmail}|${savedPhone}|${date}` : '';
    const [appliedSig, setAppliedSig] = useState('');
    if (savedSig && savedSig !== appliedSig && !touched) {
        setAppliedSig(savedSig);
        setOn(true);
        setEmail(savedEmail);
        setPhone(savedPhone);
    }
    useEffect(() => {
        if (appliedSig && !savedRef.current) savedRef.current = appliedSig;
    }, [appliedSig]);
    const timerRef = useRef(0);
    const emailId = useId();
    const phoneId = useId();
    const dateId = useId();

    const needsDate = !birthdayDate;

    const save = async ({ enable, keepalive = false } = {}) => {
        const token = readEditToken(cardId);
        const cleanEmail = email.trim();
        const cleanPhone = phone.trim();
        const signature = enable ? `${cleanEmail}|${cleanPhone}|${date}` : 'off';
        if (savedRef.current === signature) return;
        if (enable && (!isValidEmail(cleanEmail) || (needsDate && !date))) return;

        const payload = { ...(token ? { editToken: token } : {}), remindNextYear: !!enable };
        if (enable) {
            payload.reminderEmail = cleanEmail;
            if (needsDate && date) payload.birthdayDate = date;
            if (cleanPhone) payload.reminderPhone = cleanPhone;
        }

        setStatus({ phase: 'saving', message: 'Saving your reminder…' });
        try {
            const res = await fetch(`/api/birthday/${cardId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                keepalive,
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || 'Could not save your reminder.');
            savedRef.current = enable ? signature : null;
            track(enable ? 'reminder_optin' : 'reminder_optout', { path: '/b/[id]' });
            if (enable) track('open_alert_optin', { path: '/b/[id]', cardId });
            if (enable) {
                try { saveBuyerContact({ ...loadBuyerContact(), email: cleanEmail }); } catch { }
            }
            setStatus({
                phase: 'saved',
                message: enable ? `Saved. We'll email ${cleanEmail} about this card.` : 'Emails for this card are turned off.',
            });
        } catch (err) {
            setStatus({ phase: 'error', message: err?.message || 'Could not save your reminder.' });
        }
    };

    // Debounced auto-save while ON and valid.
    const latestSave = useRef(save);
    useEffect(() => {
        latestSave.current = save;
    });
    useEffect(() => {
        if (!on) return undefined;
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => {
            timerRef.current = 0;
            latestSave.current({ enable: true });
        }, 700);
        return () => clearTimeout(timerRef.current);
    }, [on, email, phone, date]);

    // Closing mid-debounce: flush only when the switch is ON and the email is valid.
    useEffect(() => () => {
        if (timerRef.current) {
            clearTimeout(timerRef.current);
            latestSave.current({ enable: true, keepalive: true });
        }
    }, []);

    const toggle = (next) => {
        setTouched(true);
        setOn(next);
        if (next) {
            if (!email) {
                try {
                    const saved = loadBuyerContact();
                    if (saved.email) setEmail(saved.email);
                    if (saved.phone && !phone) setPhone(saved.phone);
                } catch { }
            }
            setStatus({ phase: 'idle', message: '' });
        } else {
            clearTimeout(timerRef.current);
            timerRef.current = 0;
            if (savedRef.current) save({ enable: false });
            else setStatus({ phase: 'idle', message: '' });
        }
    };

    const emailInvalid = on && email.trim() && !isValidEmail(email.trim());

    return (
        <section aria-label="Emails about this card" className="rounded-2xl border border-velvet-line bg-velvet-2 px-4 py-2">
            <Switch
                checked={on}
                onChange={toggle}
                label={(
                    <span className="flex items-start gap-2">
                        <Bell size={16} strokeWidth={1.75} aria-hidden="true" className="mt-[3px] shrink-0 text-velvet-muted" />
                        Email me about this card
                    </span>
                )}
                description="When they open it (once). The day before their birthday, if it is not Premiere yet. A week before next year's. Their photos stay saved too. Unsubscribe anytime."
            />
            {on ? (
                <div className="flex flex-col gap-3 pb-3 pt-1">
                    {needsDate ? (
                        <div className="flex flex-col gap-1.5">
                            <label htmlFor={dateId} className="text-sm font-medium text-velvet-muted">Their birthday</label>
                            <input id={dateId} type="date" value={date} onChange={(e) => setDate(e.target.value)} className={cn(FIELD, '[color-scheme:dark]')} />
                        </div>
                    ) : null}
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={emailId} className="text-sm font-medium text-velvet-muted">Your email</label>
                        <input
                            id={emailId}
                            type="email"
                            inputMode="email"
                            autoComplete="email"
                            placeholder="you@example.com"
                            value={email}
                            aria-invalid={emailInvalid ? true : undefined}
                            onChange={(e) => setEmail(e.target.value)}
                            className={cn(FIELD, emailInvalid && 'border-danger')}
                        />
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <label htmlFor={phoneId} className="text-sm font-medium text-velvet-muted">WhatsApp number <span className="font-normal">(optional)</span></label>
                        <input
                            id={phoneId}
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            placeholder="+91 98765 43210"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            className={FIELD}
                        />
                    </div>
                </div>
            ) : null}
            <p
                className={cn(
                    'flex min-h-0 items-center gap-1.5 text-sm leading-snug',
                    status.phase === 'error' ? 'pb-3 text-[#F4A29A]' : 'text-velvet-muted',
                    status.message && status.phase !== 'error' && 'pb-3',
                )}
                role={status.phase === 'error' ? 'alert' : 'status'}
                aria-live={status.phase === 'error' ? 'assertive' : 'polite'}
            >
                {status.phase === 'saving' ? <FlameSpinner size={14} tone="gold" /> : null}
                {status.phase === 'saved' ? <Check size={14} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" /> : null}
                {emailInvalid && status.phase !== 'error' ? 'Check the email address.' : status.message}
            </p>
        </section>
    );
}

export { ReminderToggle };
