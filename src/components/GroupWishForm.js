'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, PenLine, Plus } from 'lucide-react';
import { track } from '@/lib/track';
import { celebrate, haptic, prefersReducedMotion } from '@/lib/motion';

/**
 * GroupWishForm({ pageId, recipientName })
 *
 * The contributor's gift tag on /b/[id]/add. Themed entirely with the card's
 * [data-theme] variables. Limits: name 40, message 300 (the API enforces the
 * same). POST /api/group-wishes records group_wish_submitted server-side; on
 * success we dispatch 'bgen:group-wish-added' { wish } so the wall below
 * updates at once, then celebrate and offer the next steps.
 */

const EMOJIS = ['🎂', '💜', '🎉', '🥳', '🌟', '😂', '🙌', '💐'];
const NAME_MAX = 40;
const MESSAGE_MAX = 300;

const TAG_STYLE = {
    background: 'var(--card-bg, #fff)',
    border: 'var(--card-border, 1px solid rgba(0,0,0,0.08))',
    color: 'var(--text-primary, #1c1917)',
};
const MUTED = { color: 'var(--text-secondary, #57534e)' };
const INVERSE = { background: 'var(--text-primary, #1c1917)', color: 'var(--bg-primary, #fff)' };
const FIELD_STYLE = {
    background: 'var(--bg-primary, #fff)',
    color: 'var(--text-primary, #1c1917)',
    border: 'var(--card-border, 1px solid rgba(0,0,0,0.14))',
};
const FIELD = 'block w-full rounded-xl px-4 text-base outline-none transition-shadow duration-160 placeholder:opacity-60 focus-visible:ring-2 focus-visible:ring-[color:var(--accent-color,#c5401a)] focus-visible:ring-offset-0';

/** The tag's hole and string (decorative). */
function TagHole() {
    return (
        <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2">
            <svg width="64" height="64" viewBox="0 0 64 64" className="absolute -top-12 left-1/2 -translate-x-1/2" fill="none">
                <path d="M32 62 C 32 40, 14 34, 20 6" stroke="var(--accent-color, #c5401a)" strokeWidth="1.75" strokeLinecap="round" />
                <path d="M32 62 C 32 44, 50 36, 44 10" stroke="var(--accent-color, #c5401a)" strokeWidth="1.75" strokeLinecap="round" opacity="0.6" />
            </svg>
            <span
                className="absolute left-1/2 top-4 block h-4 w-4 -translate-x-1/2 rounded-full"
                style={{ background: 'var(--bg-primary, #faf9f7)', boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.25), 0 0 0 3px var(--accent-color, #c5401a)' }}
            />
        </span>
    );
}

export default function GroupWishForm({ pageId, recipientName = '' }) {
    const [name, setName] = useState('');
    const [message, setMessage] = useState('');
    const [emoji, setEmoji] = useState('');
    const [status, setStatus] = useState({ phase: 'idle', message: '' });
    const [submitted, setSubmitted] = useState(false);
    const [origin, setOrigin] = useState('');
    const tagRef = useRef(null);
    const doneRef = useRef(null);
    const messageRef = useRef(null);
    const focusMessage = useRef(false);
    const inFlight = useRef(false);

    useEffect(() => {
        try {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setOrigin(window.location.origin);
        } catch { }
    }, []);

    useEffect(() => {
        if (submitted) {
            doneRef.current?.focus({ preventScroll: true });
            // The success tag is shorter than the form: if the submit button
            // was low on the page, bring the tag's top (and its tick) back into view.
            const top = tagRef.current?.getBoundingClientRect().top;
            if (typeof top === 'number' && top < 0) {
                window.scrollTo({ top: Math.max(0, window.scrollY + top - 56), behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
            }
            celebrate('small', { el: tagRef.current });
        } else if (focusMessage.current) {
            focusMessage.current = false;
            messageRef.current?.focus();
        }
    }, [submitted]);

    const saving = status.phase === 'saving';
    const left = MESSAGE_MAX - message.length;
    const limitNotice = left <= 0 ? 'Character limit reached' : left <= 10 ? '10 characters left' : left <= 20 ? '20 characters left' : '';

    const submit = async (e) => {
        e.preventDefault();
        if (saving || inFlight.current) return;
        const cleanName = name.trim();
        const cleanMessage = message.trim();
        if (!cleanName) {
            setStatus({ phase: 'error', message: 'Add your name so they know who it is from.' });
            return;
        }
        if (!cleanMessage) {
            setStatus({ phase: 'error', message: 'Write a short birthday wish first.' });
            return;
        }

        setStatus({ phase: 'saving', message: 'Adding your wish…' });
        inFlight.current = true;
        try {
            const res = await fetch('/api/group-wishes', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ pageId, name: cleanName, message: cleanMessage, emoji: emoji || null }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || 'Could not add your wish.');
            haptic('success');
            setSubmitted(true);
            setStatus({ phase: 'saved', message: 'Your wish is on the wall.' });
            try {
                window.dispatchEvent(new CustomEvent('bgen:group-wish-added', { detail: { wish: data.wish || null } }));
            } catch { }
        } catch (err) {
            setStatus({ phase: 'error', message: err?.message || 'Could not add your wish. Please try again.' });
        } finally {
            inFlight.current = false;
        }
    };

    const addUrl = origin ? `${origin}/b/${pageId}/add` : `/b/${pageId}/add`;
    const shareText = recipientName ? `Sign ${recipientName}’s birthday card: ${addUrl}` : `Sign the birthday card: ${addUrl}`;

    if (submitted) {
        return (
            <div ref={tagRef} className="relative mx-auto mt-12 rounded-[28px] px-5 pb-7 pt-14 text-center shadow-[0_24px_48px_-28px_rgba(0,0,0,0.5)] sm:px-8" style={TAG_STYLE}>
                <TagHole />
                <span
                    className="mx-auto grid h-14 w-14 place-items-center rounded-full"
                    style={{ background: 'var(--accent-color, #c5401a)', color: 'var(--bg-primary, #fff)' }}
                    aria-hidden="true"
                >
                    <Check size={28} strokeWidth={2} />
                </span>
                <h1
                    ref={doneRef}
                    tabIndex={-1}
                    className="mt-4 text-[1.875rem] font-bold leading-tight outline-none"
                    style={{ fontFamily: 'var(--font-heading, inherit)' }}
                >
                    Your wish is on {recipientName ? `${recipientName}’s` : 'the'} card
                </h1>
                <p className="mx-auto mt-2 max-w-sm text-[15px] leading-relaxed" style={MUTED}>
                    {recipientName ? `${recipientName} will see it` : 'They will see it'} on the card, alongside everyone else&apos;s.
                </p>

                <div className="mx-auto mt-6 flex max-w-sm flex-col gap-3">
                    <Link
                        href={`/b/${pageId}`}
                        className="press inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full px-6 text-base font-semibold"
                        style={INVERSE}
                    >
                        Open the card <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                    </Link>
                    <a
                        href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="press inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-whatsapp px-6 text-base font-semibold text-ink hover:bg-[#1FBF5B]"
                    >
                        Share this link with the group
                    </a>
                    <button
                        type="button"
                        onClick={() => {
                            focusMessage.current = true;
                            setSubmitted(false);
                            setMessage('');
                            setEmoji('');
                            setStatus({ phase: 'idle', message: '' });
                        }}
                        className="press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold"
                        style={{ border: 'var(--card-border, 1px solid rgba(0,0,0,0.14))' }}
                    >
                        <Plus size={18} strokeWidth={1.75} aria-hidden="true" /> Add another
                    </button>
                </div>

                <p className="mx-auto mt-7 max-w-sm border-t pt-5 text-[15px]" style={{ ...MUTED, borderColor: 'rgba(127,127,127,0.22)' }}>
                    Want a card for someone in your life?{' '}
                    <Link
                        href="/#create"
                        onClick={() => track('recipient_create_click', { path: '/b/[id]/add' })}
                        className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4"
                        style={{ color: 'var(--text-primary, #1c1917)' }}
                    >
                        Make one free
                    </Link>
                </p>
            </div>
        );
    }

    return (
        <form
            ref={tagRef}
            onSubmit={submit}
            noValidate
            className="relative mx-auto mt-12 rounded-[28px] px-5 pb-7 pt-14 shadow-[0_24px_48px_-28px_rgba(0,0,0,0.5)] sm:px-8"
            style={TAG_STYLE}
            aria-describedby="gw-visibility"
        >
            <TagHole />
            <span aria-hidden="true" className="pointer-events-none absolute inset-2 rounded-[22px] border border-dashed opacity-20" style={{ borderColor: 'currentColor' }} />

            <div className="relative text-center">
                <h1 style={{ fontFamily: 'var(--font-heading, inherit)' }}>
                    <span className="block text-sm font-semibold uppercase tracking-[0.16em]" style={MUTED}>
                        Sign the birthday card for
                    </span>{' '}
                    <span className="mt-1 block text-[2.25rem] font-bold leading-tight tracking-[-0.01em] sm:text-[2.75rem]">
                        {recipientName || 'the birthday star'}
                    </span>
                </h1>
                <p className="mx-auto mt-2 max-w-sm text-[15px] leading-relaxed" style={MUTED}>
                    Everyone&apos;s messages go on one card. Keep it warm, funny, or both.
                </p>
            </div>

            <div className="relative mt-7 space-y-5">
                <div>
                    <label htmlFor="gw-name" className="mb-1.5 block text-sm font-semibold" style={MUTED}>
                        Your name
                    </label>
                    <input
                        id="gw-name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        maxLength={NAME_MAX}
                        placeholder="e.g. Priya from the design team"
                        autoComplete="name"
                        enterKeyHint="next"
                        className={`${FIELD} h-[52px]`}
                        style={FIELD_STYLE}
                    />
                </div>

                <div>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                        <label htmlFor="gw-message" className="block text-sm font-semibold" style={MUTED}>
                            Your wish
                        </label>
                        <span className="text-xs tabular-nums" style={MUTED}>
                            {message.length}/{MESSAGE_MAX}
                        </span>
                        {/* Screen readers hear the limit only at 20, 10 and 0 left, not every keystroke. */}
                        <span className="sr-only" role="status" aria-live="polite">{limitNotice}</span>
                    </div>
                    <textarea
                        id="gw-message"
                        ref={messageRef}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        maxLength={MESSAGE_MAX}
                        rows={4}
                        placeholder={`Happy birthday, ${recipientName || 'friend'}! Wishing you…`}
                        className={`${FIELD} min-h-[128px] resize-none py-3 leading-relaxed`}
                        style={FIELD_STYLE}
                    />
                </div>

                <fieldset>
                    <legend className="mb-2 block text-sm font-semibold" style={MUTED}>Add a mood (optional)</legend>
                    <div className="flex flex-wrap gap-2">
                        {EMOJIS.map((value) => {
                            const on = emoji === value;
                            return (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => setEmoji((current) => (current === value ? '' : value))}
                                    aria-pressed={on}
                                    aria-label={`Add ${value}`}
                                    className="press grid h-11 w-11 place-items-center rounded-xl text-xl"
                                    style={{
                                        border: on ? '2px solid var(--accent-color, #c5401a)' : 'var(--card-border, 1px solid rgba(0,0,0,0.12))',
                                        background: on ? 'var(--bg-secondary, #f3efe9)' : 'transparent',
                                    }}
                                >
                                    {value}
                                </button>
                            );
                        })}
                    </div>
                </fieldset>

                {status.phase === 'error' ? (
                    <p role="alert" className="rounded-xl px-3 py-2 text-sm font-semibold" style={{ background: 'rgba(180,35,24,0.1)', color: 'var(--text-primary, #1c1917)' }}>
                        {status.message}
                    </p>
                ) : null}

                <button
                    type="submit"
                    disabled={saving}
                    aria-busy={saving || undefined}
                    className="press inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full px-6 text-base font-semibold disabled:cursor-progress disabled:opacity-80"
                    style={INVERSE}
                >
                    <PenLine size={18} strokeWidth={1.75} aria-hidden="true" />
                    {saving ? 'Adding your wish…' : 'Add my wish'}
                </button>
                <p id="gw-visibility" className="text-center text-sm" style={MUTED}>
                    Your name and wish are visible to anyone with the card link.
                </p>
            </div>
        </form>
    );
}
