'use client';

import { useId, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { cn, isValidEmail } from '@/lib/utils';
import { track } from '@/lib/track';
import { supportWhatsAppUrl } from '@/lib/supportContact';

/**
 * TeamsLeadForm: the /teams enquiry. POSTs { name, email, company, teamSize,
 * message, website } to /api/teams/lead. `website` is the honeypot: a field
 * people never see (off-screen, aria-hidden, not tabbable) that bots fill.
 * Success replaces the form; a failed send says so and offers WhatsApp, so
 * nobody is told "we got it" when we did not.
 */

const SIZES = [
    { value: '1-10', label: '1 to 10 people' },
    { value: '11-50', label: '11 to 50 people' },
    { value: '51-200', label: '51 to 200 people' },
    { value: '201-1000', label: '201 to 1,000 people' },
    { value: '1000+', label: 'More than 1,000' },
];

const field = 'h-[52px] w-full rounded-xl border bg-surface px-4 text-base text-ink placeholder:text-subtle transition-[border-color,box-shadow] duration-160 focus:outline-none focus:ring-4';
const ok = 'border-line-strong focus:border-brand-600 focus:ring-brand-600/15';
const bad = 'border-danger focus:border-danger focus:ring-danger/15';
const labelCls = 'block text-[15px] font-semibold leading-6 text-ink';

export default function TeamsLeadForm() {
    const ids = { name: useId(), email: useId(), company: useId(), size: useId(), message: useId() };
    const [values, setValues] = useState({ name: '', email: '', company: '', teamSize: '', message: '', website: '' });
    const [errors, setErrors] = useState({});
    const [phase, setPhase] = useState('idle'); // idle | sending | sent | failed
    const [failure, setFailure] = useState('');
    const firstError = useRef(null);

    const set = (key) => (event) => {
        setValues((v) => ({ ...v, [key]: event.target.value }));
        if (errors[key]) setErrors((e) => ({ ...e, [key]: '' }));
    };

    const validate = () => {
        const next = {};
        if (!values.name.trim()) next.name = 'Please add your name.';
        if (!isValidEmail(values.email)) next.email = 'Please add a valid work email.';
        if (!values.teamSize) next.teamSize = 'Please choose a team size.';
        return next;
    };

    const onSubmit = async (event) => {
        event.preventDefault();
        if (phase === 'sending') return;
        const found = validate();
        setErrors(found);
        if (Object.keys(found).length) {
            const first = ['name', 'email', 'teamSize'].find((k) => found[k]);
            const el = document.getElementById(ids[first === 'teamSize' ? 'size' : first]);
            if (el) el.focus();
            return;
        }
        setPhase('sending');
        setFailure('');
        try {
            const res = await fetch('/api/teams/lead', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(values),
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.ok) {
                track('teams_lead', { path: '/teams', label: `size_${values.teamSize.replace('+', 'plus')}` });
                setPhase('sent');
                return;
            }
            if (data?.field && data?.error) {
                setErrors({ [data.field]: data.error });
                setPhase('idle');
                return;
            }
            setFailure(data?.error || 'We could not send this just now.');
            setPhase('failed');
        } catch {
            setFailure('We could not send this just now. Check your connection and try again.');
            setPhase('failed');
        }
    };

    if (phase === 'sent') {
        return (
            <div role="status" className="rounded-card border border-line bg-surface p-6 shadow-soft sm:p-8">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-success/10 text-success">
                    <Check size={22} strokeWidth={2} aria-hidden="true" />
                </span>
                <h3 className="mt-4 font-display text-display-m text-ink">Thanks, {values.name.trim().split(/\s+/)[0]}.</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted text-pretty">
                    We have your note and will write to {values.email.trim()}, usually within a day.
                </p>
            </div>
        );
    }

    const whatsapp = supportWhatsAppUrl('Hi BirthdayGen, I would like to talk about BirthdayGen for Teams.');

    return (
        <form onSubmit={onSubmit} noValidate className="relative rounded-card border border-line bg-surface p-5 shadow-soft sm:p-8" aria-label="Tell us about your team">
            <div className="grid gap-5 sm:grid-cols-2">
                <div>
                    <label htmlFor={ids.name} className={labelCls}>Your name</label>
                    <input
                        id={ids.name}
                        name="name"
                        autoComplete="name"
                        maxLength={80}
                        value={values.name}
                        onChange={set('name')}
                        aria-invalid={errors.name ? true : undefined}
                        aria-describedby={errors.name ? `${ids.name}-error` : undefined}
                        className={cn(field, 'mt-2', errors.name ? bad : ok)}
                    />
                    {errors.name ? <p id={`${ids.name}-error`} role="alert" className="mt-1.5 text-sm font-medium text-danger">{errors.name}</p> : null}
                </div>
                <div>
                    <label htmlFor={ids.email} className={labelCls}>Work email</label>
                    <input
                        id={ids.email}
                        name="email"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        maxLength={255}
                        value={values.email}
                        onChange={set('email')}
                        aria-invalid={errors.email ? true : undefined}
                        aria-describedby={errors.email ? `${ids.email}-error` : undefined}
                        className={cn(field, 'mt-2', errors.email ? bad : ok)}
                    />
                    {errors.email ? <p id={`${ids.email}-error`} role="alert" className="mt-1.5 text-sm font-medium text-danger">{errors.email}</p> : null}
                </div>
                <div>
                    <label htmlFor={ids.company} className={labelCls}>Company <span className="font-normal text-muted">(optional)</span></label>
                    <input
                        id={ids.company}
                        name="company"
                        autoComplete="organization"
                        maxLength={120}
                        value={values.company}
                        onChange={set('company')}
                        className={cn(field, 'mt-2', ok)}
                    />
                </div>
                <div>
                    <label htmlFor={ids.size} className={labelCls}>Team size</label>
                    <select
                        id={ids.size}
                        name="teamSize"
                        value={values.teamSize}
                        onChange={set('teamSize')}
                        aria-invalid={errors.teamSize ? true : undefined}
                        aria-describedby={errors.teamSize ? `${ids.size}-error` : undefined}
                        className={cn(field, 'mt-2', errors.teamSize ? bad : ok, !values.teamSize && 'text-subtle')}
                    >
                        <option value="">Choose one</option>
                        {SIZES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                    {errors.teamSize ? <p id={`${ids.size}-error`} role="alert" className="mt-1.5 text-sm font-medium text-danger">{errors.teamSize}</p> : null}
                </div>
            </div>

            <div className="mt-5">
                <label htmlFor={ids.message} className={labelCls}>Anything we should know <span className="font-normal text-muted">(optional)</span></label>
                <textarea
                    id={ids.message}
                    name="message"
                    rows={4}
                    maxLength={1000}
                    value={values.message}
                    onChange={set('message')}
                    placeholder="How many birthdays a year, and who organises them?"
                    className={cn(field, 'mt-2 h-auto min-h-[112px] py-3 leading-relaxed', ok)}
                />
            </div>

            {/* Honeypot: invisible to people, tempting to bots. Sent as `website`
                (the API's field); the input's own name is not one browsers autofill. */}
            <div aria-hidden="true" className="absolute -left-[9999px] top-auto h-px w-px overflow-hidden">
                <label>
                    Website
                    <input type="text" name="contact_url_confirm" tabIndex={-1} autoComplete="off" value={values.website} onChange={set('website')} />
                </label>
            </div>

            {phase === 'failed' ? (
                <p role="alert" className="mt-5 rounded-xl border border-danger/30 bg-danger/5 px-4 py-3 text-[15px] text-danger">
                    {failure}{' '}
                    {whatsapp ? (
                        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">WhatsApp us instead</a>
                    ) : null}
                </p>
            ) : null}

            <button
                type="submit"
                disabled={phase === 'sending'}
                className="press mt-6 inline-flex h-14 w-full items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-base font-semibold text-white hover:bg-brand-700 fine:hover:shadow-glow-flame disabled:cursor-progress sm:w-auto"
            >
                {phase === 'sending' ? <FlameSpinner size={18} tone="velvet" /> : null}
                {phase === 'sending' ? 'Sending…' : 'Send to the BirthdayGen team'}
            </button>
            <p className="mt-3 text-sm text-muted">We use your details only to reply about Teams. Nothing is added to a mailing list.</p>
        </form>
    );
}
