'use client';

import { useId, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { CalendarClock, Check, Gift, Mic, Moon, MoonStar } from 'lucide-react';
import Button from '@/components/ui/Button';
import VoiceRecorder from '@/components/ui/VoiceRecorder';
import { toast } from '@/components/ui/toast';
import NightSkyStep from '@/components/scenes/birth/NightSkyStep';
import { COUNTS } from '@/lib/pricing';
import { uploadFile } from '@/lib/upload';
import { track } from '@/lib/track';
import { cn } from '@/lib/utils';
import { Switch } from './ReminderToggle';
import { readEditToken, planPath } from './useCardCheckout';

const TONES = {
    velvet: {
        shell: 'rounded-card border border-velvet-line bg-velvet-2 text-velvet-ink',
        sub: 'text-velvet-muted',
        rule: 'border-velvet-line',
        field: 'border-velvet-line bg-velvet-3 text-velvet-ink placeholder:text-velvet-muted/70 focus-visible:outline-gold-300 [color-scheme:dark]',
        badge: 'border-velvet-ink/25 text-velvet-muted',
        link: 'text-velvet-ink decoration-velvet-muted/60 hover:decoration-velvet-ink',
        button: 'velvet',
        icon: 'text-velvet-muted',
    },
    paper: {
        shell: 'rounded-card border border-line bg-surface text-ink',
        sub: 'text-muted',
        rule: 'border-line',
        field: 'border-line-strong bg-surface text-ink placeholder:text-subtle focus-visible:outline-brand-600',
        badge: 'border-line-strong text-muted',
        link: 'text-ink decoration-ink/30 hover:decoration-ink',
        button: 'secondary',
        icon: 'text-muted',
    },
};

/** 'YYYY-MM-DD' (or an ISO string) → local midnight Date, or null. */
function localMidnight(dateStr) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
    return Number.isNaN(d.getTime()) ? null : d;
}

function shortDate(dateStr) {
    const d = localMidnight(dateStr);
    if (!d) return '';
    try {
        return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(d).replace(/ /g, '\u00a0');
    } catch {
        return String(dateStr).slice(0, 10);
    }
}

function todayInputValue() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function patchCard(pageId, body) {
    const token = readEditToken(pageId);
    const res = await fetch(`/api/birthday/${encodeURIComponent(pageId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'x-edit-token': token } : {}) },
        body: JSON.stringify({ ...body, ...(token ? { editToken: token } : {}) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success) throw new Error(data?.error || 'Could not save. Please try again.');
    return data;
}

/** Numbered badge that draws a check once the item is saved. */
function StepBadge({ n, done, tone }) {
    const reduce = useReducedMotion();
    const t = TONES[tone] || TONES.velvet;
    if (!done) {
        return (
            <span aria-hidden="true" className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-semibold tabular-nums', t.badge)}>
                {n}
            </span>
        );
    }
    return (
        <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gold-400 text-ink">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <motion.path
                    d="M3.5 8.5l3 3 6-7"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    initial={reduce ? false : { pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                />
            </svg>
        </span>
    );
}

export function StepHead({ n, done, tone, icon: Icon, title, children }) {
    const t = TONES[tone] || TONES.velvet;
    return (
        <div className="flex items-start gap-3">
            <StepBadge n={n} done={done} tone={tone} />
            <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-[15px] font-semibold leading-tight">
                    <Icon size={16} strokeWidth={1.75} aria-hidden="true" className={t.icon} />
                    {title}
                    {done ? <span className="sr-only"> (saved)</span> : null}
                </p>
                <p className={cn('mt-1 text-sm leading-snug text-pretty', t.sub)}>{children}</p>
            </div>
        </div>
    );
}

/**
 * PremiereSetup({ pageId, birthdayDate, initial: { voiceUrl, revealAt, secretGift, born, age }, onSaved, tone = 'velvet'|'paper' })
 *
 * The four Premiere touches, each saved on its own via PATCH /api/birthday/{id}
 * (edit token from localStorage bgen_edit_token_<id>):
 *   (a) Midnight reveal: revealAt = local midnight of their birthday, ISO.
 *   (b) Voice note: VoiceRecorder → uploadFile(kind 'voice') → voiceUrl.
 *   (c) Secret gift: up to 140 characters, scratched to reveal after the candles.
 *   (d) The sky they were born under: `born` (client Born) saved by NightSkyStep;
 *       `age` is the age they turn, used only to suggest the birth year.
 * Toast + check-draw on each save; tracks premiere_setup_saved.
 * Exported for WP6's PremiereSettingsSheet. onSaved({ field, value }); for the
 * birth details field is 'born' and value the stored client Born (null: removed).
 * `embedded`: inside a host that already has its own title (the card's
 * Premiere settings sheet): no card shell and no second header.
 */
export default function PremiereSetup({ pageId, birthdayDate = null, initial = {}, onSaved, tone = 'velvet', embedded = false, className }) {
    const t = TONES[tone] || TONES.velvet;
    const init = initial || {};
    const giftId = useId();
    const dateId = useId();
    const titleId = useId();

    const [date, setDate] = useState(() => String(birthdayDate || '').slice(0, 10));
    const [revealOn, setRevealOn] = useState(!!init.revealAt);
    const [voice, setVoice] = useState(init.voiceUrl ? { url: init.voiceUrl, remote: true, mimeType: '', durationMs: 0 } : null);
    const [gift, setGift] = useState(init.secretGift || '');
    const [done, setDone] = useState({ reveal: !!init.revealAt, voice: !!init.voiceUrl, gift: !!init.secretGift, born: !!init.born });
    const [busy, setBusy] = useState({ reveal: false, voice: false, gift: false });
    const [savedGift, setSavedGift] = useState(init.secretGift || '');
    const removeIntent = useRef(false);
    const [mountedAt] = useState(() => Date.now());

    // Owner data often arrives after mount: adopt it while the creator has not
    // touched the field yet ("adjust state on prop change", no effect).
    const [seen, setSeen] = useState(init);
    if (initial && initial !== seen && (initial.voiceUrl !== seen?.voiceUrl || initial.revealAt !== seen?.revealAt || initial.secretGift !== seen?.secretGift || initial.born?.on !== seen?.born?.on)) {
        setSeen(initial);
        if (initial.revealAt && !done.reveal) { setRevealOn(true); setDone((d) => ({ ...d, reveal: true })); }
        if (initial.voiceUrl && !voice) { setVoice({ url: initial.voiceUrl, remote: true, mimeType: '', durationMs: 0 }); setDone((d) => ({ ...d, voice: true })); }
        if (initial.secretGift && !gift) { setGift(initial.secretGift); setSavedGift(initial.secretGift); setDone((d) => ({ ...d, gift: true })); }
        if (initial.born && !done.born) setDone((d) => ({ ...d, born: true }));
    }

    const DONE_KEY = { revealAt: 'reveal', voiceUrl: 'voice', secretGift: 'gift', born: 'born' };
    const saved = (field, value, message) => {
        setDone((d) => ({ ...d, [DONE_KEY[field]]: value != null && value !== '' }));
        track('premiere_setup_saved', { path: planPath('premiere') });
        if (message) toast({ title: message, tone: 'success' });
        onSaved?.({ field, value });
    };
    const failed = (err) => toast({ title: 'Not saved', description: err?.message || 'Please try again.', tone: 'error' });

    // (a) Midnight reveal
    // The time is the creator's own local midnight (this phone's time zone),
    // so the copy says "your time". A midnight that is today or past cannot be set.
    const midnight = localMidnight(date);
    const midnightGone = !!midnight && midnight.getTime() <= mountedAt + 5 * 60 * 1000 && !revealOn;
    const label = date ? `Open at 12:00 AM, your time, on ${shortDate(date)}` : 'Open at 12:00 AM, your time, on their birthday';
    const setReveal = async (next) => {
        if (busy.reveal) return;
        if (next) {
            const target = localMidnight(date);
            if (!target) {
                toast({ title: 'Pick their birthday first', tone: 'error' });
                return;
            }
            if (target.getTime() <= Date.now() + 5 * 60 * 1000) {
                toast({ title: 'That midnight has passed', description: 'Pick a date that is still ahead.', tone: 'error' });
                return;
            }
            setBusy((b) => ({ ...b, reveal: true }));
            setRevealOn(true);
            try {
                const iso = target.toISOString();
                const data = await patchCard(pageId, { revealAt: iso, ...(birthdayDate ? {} : { birthdayDate: date }) });
                // The server stores null when the time is out of range: trust
                // what it kept, never what we sent.
                const stored = data?.page && 'revealAt' in data.page ? data.page.revealAt : iso;
                if (!stored) throw new Error('That time could not be set. Pick a date that is still ahead.');
                saved('revealAt', new Date(stored).toISOString(), `Opens at 12:00 AM, your time, on ${shortDate(date)}`);
            } catch (err) {
                setRevealOn(false);
                failed(err);
            } finally {
                setBusy((b) => ({ ...b, reveal: false }));
            }
        } else {
            setBusy((b) => ({ ...b, reveal: true }));
            setRevealOn(false);
            try {
                await patchCard(pageId, { revealAt: null });
                saved('revealAt', null, 'Midnight reveal turned off');
            } catch (err) {
                setRevealOn(true);
                failed(err);
            } finally {
                setBusy((b) => ({ ...b, reveal: false }));
            }
        }
    };

    // (b) Voice note
    const onVoice = async (value) => {
        setVoice(value);
        if (!value) {
            if (!removeIntent.current) return; // a re-record replaces the take; keep the saved one until then
            removeIntent.current = false;
            if (!done.voice) return;
            setBusy((b) => ({ ...b, voice: true }));
            try {
                await patchCard(pageId, { voiceUrl: null });
                saved('voiceUrl', null, 'Voice note removed');
            } catch (err) {
                failed(err);
            } finally {
                setBusy((b) => ({ ...b, voice: false }));
            }
            return;
        }
        if (value.remote || !value.blob) return;
        setBusy((b) => ({ ...b, voice: true }));
        try {
            const url = await uploadFile(value.blob, { kind: 'voice' });
            const data = await patchCard(pageId, { voiceUrl: url });
            const stored = data?.page && 'voiceUrl' in data.page ? data.page.voiceUrl : url;
            if (!stored) throw new Error('Your voice note could not be saved. Please record it again.');
            saved('voiceUrl', stored, 'Voice note saved');
        } catch (err) {
            failed(err);
        } finally {
            setBusy((b) => ({ ...b, voice: false }));
        }
    };

    // (c) Secret gift
    const giftTrim = gift.trim();
    const giftDirty = giftTrim !== savedGift.trim();
    const saveGift = async () => {
        if (busy.gift || !giftDirty) return;
        setBusy((b) => ({ ...b, gift: true }));
        try {
            const data = await patchCard(pageId, { secretGift: giftTrim || null });
            const stored = data?.page && 'secretGift' in data.page ? (data.page.secretGift || '') : giftTrim;
            setSavedGift(stored);
            if (stored !== giftTrim) setGift(stored);
            saved('secretGift', stored || null, stored ? 'Secret gift saved' : 'Secret gift removed');
        } catch (err) {
            failed(err);
        } finally {
            setBusy((b) => ({ ...b, gift: false }));
        }
    };

    const fieldClass = cn('w-full rounded-xl border px-4 text-base focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2', t.field);
    const items = [done.reveal, done.voice, done.gift, done.born].filter(Boolean).length;

    return (
        <section
            aria-labelledby={embedded ? undefined : titleId}
            aria-label={embedded ? 'Premiere touches' : undefined}
            className={cn(!embedded && cn('p-4 sm:p-5', t.shell), className)}
        >
            {embedded ? (
                <p className={cn('text-sm font-semibold tabular-nums', t.sub)} aria-live="polite">{items} of 4 set · each saves on its own</p>
            ) : (
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 id={titleId} className="font-display text-xl font-bold leading-tight tracking-[-0.02em]">Make it a midnight surprise</h3>
                        <p className={cn('mt-1 text-sm leading-snug', t.sub)}>Each touch saves on its own. Change them any time.</p>
                    </div>
                    <p className={cn('shrink-0 pt-1 text-sm font-semibold tabular-nums', t.sub)} aria-live="polite">{items}/4</p>
                </div>
            )}

            <ol className={embedded ? 'mt-1' : 'mt-3'}>
                <li className={cn('border-b py-4', t.rule)}>
                    <StepHead n={1} done={done.reveal} tone={tone} icon={Moon} title="Midnight reveal">
                        The link works now and counts down to midnight in your time zone. Then it opens.
                    </StepHead>
                    <div className="mt-2">
                        {!birthdayDate ? (
                            <div className="mt-2 flex flex-col gap-1.5">
                                <label htmlFor={dateId} className={cn('text-sm font-medium', t.sub)}>Their birthday</label>
                                <input
                                    id={dateId}
                                    type="date"
                                    min={todayInputValue()}
                                    value={date}
                                    onChange={(e) => setDate(e.target.value)}
                                    disabled={revealOn}
                                    className={cn(fieldClass, 'h-[52px]')}
                                />
                            </div>
                        ) : null}
                        {midnightGone ? (
                            <p className={cn('mt-2 text-sm leading-snug text-pretty', t.sub)}>
                                {shortDate(date)} has already begun, so this card can&apos;t wait for midnight. It opens as soon as they tap the link, with your voice, film and secret gift.
                            </p>
                        ) : (
                            <Switch
                                className="mt-1"
                                tone={tone}
                                checked={revealOn}
                                disabled={busy.reveal || (!midnight && !revealOn)}
                                onChange={setReveal}
                                label={label}
                            />
                        )}
                    </div>
                </li>

                <li className={cn('border-b py-4', t.rule)}>
                    <StepHead n={2} done={done.voice} tone={tone} icon={Mic} title="Your voice note">
                        Up to {COUNTS.voiceSeconds} seconds. It plays when they open the card.
                    </StepHead>
                    <div
                        className="mt-3"
                        onClickCapture={(event) => {
                            removeIntent.current = !!event.target?.closest?.('button[aria-label="Remove voice note"]');
                        }}
                    >
                        <VoiceRecorder tone={tone} maxSeconds={COUNTS.voiceSeconds} value={voice} onChange={onVoice} />
                    </div>
                    {busy.voice ? <p className={cn('mt-2 flex items-center gap-2 text-sm', t.sub)} role="status">Saving your voice note…</p> : null}
                </li>

                <li className={cn('border-b py-4', t.rule)}>
                    <StepHead n={3} done={done.gift} tone={tone} icon={Gift} title="Secret gift">
                        They scratch it to reveal after the candles.
                    </StepHead>
                    <label htmlFor={giftId} className="sr-only">Secret gift message</label>
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                        <input
                            id={giftId}
                            type="text"
                            maxLength={COUNTS.secretGiftChars}
                            placeholder="Dinner's on me Saturday"
                            value={gift}
                            onChange={(e) => setGift(e.target.value.slice(0, COUNTS.secretGiftChars))}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveGift(); } }}
                            className={cn(fieldClass, 'h-[52px] min-w-0 sm:flex-1')}
                        />
                        <Button
                            variant={t.button}
                            loading={busy.gift}
                            disabled={!giftDirty}
                            onClick={saveGift}
                            className="sm:h-[52px]"
                            leading={!giftDirty && savedGift ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : null}
                        >
                            {!giftDirty && savedGift ? 'Saved' : giftTrim || !savedGift ? 'Save gift' : 'Remove gift'}
                        </Button>
                    </div>
                    <p className={cn('mt-1.5 text-right text-xs tabular-nums', t.sub)} aria-live="polite">
                        {gift.length}/{COUNTS.secretGiftChars}
                    </p>
                </li>

                <li className="py-4">
                    <StepHead n={4} done={done.born} tone={tone} icon={MoonStar} title="The sky they were born under">
                        The real night sky from the day they were born, with their name in stars after the candles.
                    </StepHead>
                    <NightSkyStep
                        pageId={pageId}
                        initial={init.born || null}
                        age={init.age ?? null}
                        birthdayDate={birthdayDate}
                        tone={tone}
                        onSaved={(value) => saved('born', value, null)}
                    />
                </li>
            </ol>

            <a
                href={`/b/${pageId}?vip=1&schedule=1`}
                className={cn('press mt-1 inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold underline decoration-1 underline-offset-4', t.link)}
            >
                <CalendarClock size={16} strokeWidth={1.75} aria-hidden="true" />
                Schedule delivery by email
            </a>
        </section>
    );
}

export { PremiereSetup };
