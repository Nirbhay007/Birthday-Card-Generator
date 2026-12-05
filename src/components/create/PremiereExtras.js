'use client';

import { useId, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown, Gift, Mic, MoonStar, Stars } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DUR, EASE, haptic } from '@/lib/motion';
import { COUNTS, PREMIERE_ENABLED, isFutureBirthday } from '@/lib/pricing';
import { setPlanIntent } from '@/lib/prefill';
import VoiceRecorder from '@/components/ui/VoiceRecorder';
import BirthDataFields from '@/components/scenes/birth/BirthDataFields';
import { Price } from '@/components/ui/Price';

/** 'YYYY-MM-DD' → local Date at 00:00, or null. */
export function parseLocalDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
    if (!m) return null;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(d.getTime()) ? null : d;
}

// The midnight that opens the card is still ahead of us. One definition for
// the create flow and the paywall (pricing.js), re-exported for older imports.
export { isFutureBirthday };

export function formatBirthday(value) {
    const d = parseLocalDate(value);
    if (!d) return '';
    try {
        return d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    } catch {
        return value;
    }
}

function Tag() {
    return (
        <span className="inline-flex items-center rounded-full border border-gold-600/40 bg-gold-soft px-2 py-0.5 text-xs font-semibold leading-4 text-gold-800">
            Premiere
        </span>
    );
}

function Row({ icon: Icon, title, labelFor, children }) {
    const TitleTag = labelFor ? 'label' : 'p';
    return (
        <div>
            <TitleTag htmlFor={labelFor} className="flex items-start gap-2 text-[15px] font-semibold leading-6 text-ink">
                <Icon size={18} strokeWidth={1.75} aria-hidden="true" className="mt-[3px] shrink-0 text-gold-600" />
                <span>{title}</span>
            </TitleTag>
            <div className="mt-2.5">{children}</div>
        </div>
    );
}

/**
 * PremiereExtras({ open, onOpenChange, birthdayDate, revealAtMidnight, onRevealChange,
 *                  voice, onVoiceChange, secretGift, onSecretGiftChange,
 *                  born, onBornChange, age, onGoToDate, onEvent })
 *
 * A collapsed card under the photos. Everything is captured free now so the
 * post-create sheet can say 'saved, one tap away'; it switches on with
 * Premiere. Using any input records the 'premiere' plan intent. No file inputs.
 * Hidden entirely when PREMIERE_ENABLED is false.
 *   born          the birth details for the night sky, a client Born
 *                 ({ on, time, tz, place } or null); onBornChange(born | null).
 *                 `age` (the age they turn) and birthdayDate suggest the birth date.
 *   onEvent       (name, extra?) => void; also receives sky_birth_added and sky_teaser_view.
 */
export default function PremiereExtras({
    open,
    onOpenChange,
    birthdayDate,
    revealAtMidnight,
    onRevealChange,
    voice,
    onVoiceChange,
    secretGift,
    onSecretGiftChange,
    born,
    onBornChange,
    age,
    onGoToDate,
    onEvent,
}) {
    const reduce = useReducedMotion();
    const panelId = useId();
    const giftId = useId();
    const [now] = useState(() => new Date());
    if (!PREMIERE_ENABLED) return null;

    const future = isFutureBirthday(birthdayDate, now);
    const intent = () => setPlanIntent('premiere');

    const toggleReveal = () => {
        const next = !revealAtMidnight;
        haptic('select');
        intent();
        onRevealChange?.(next);
        if (next) onEvent?.('reveal_lock_set');
    };

    const changeBorn = (next) => {
        intent();
        if (next && !born) onEvent?.('sky_birth_added', { label: next.place ? 'place' : 'noplace' });
        onBornChange?.(next);
    };

    return (
        <section
            aria-label="Premiere extras"
            className={cn(
                'rounded-card border bg-surface transition-colors duration-240',
                open ? 'border-gold-600/40 shadow-soft' : 'border-line',
            )}
        >
            <button
                type="button"
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => onOpenChange?.(!open)}
                className="flex min-h-[64px] w-full items-center gap-3 rounded-card px-4 py-3 text-left sm:px-5"
            >
                <span aria-hidden="true" className="inline-flex h-10 w-10 shrink-0 items-center justify-center self-start rounded-full bg-velvet text-gold-300">
                    <MoonStar size={18} strokeWidth={1.75} />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-6 text-ink">Make it a midnight surprise</span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Tag />
                        <span className="text-sm leading-5 text-muted">Midnight, your voice, a secret gift, their birth sky</span>
                    </span>
                </span>
                <ChevronDown
                    size={20}
                    strokeWidth={1.75}
                    aria-hidden="true"
                    className={cn('shrink-0 text-muted transition-transform duration-240 ease-expo motion-reduce:transition-none', open && 'rotate-180')}
                />
            </button>

            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div
                        id={panelId}
                        key="premiere-panel"
                        initial={reduce ? { opacity: 0 } : { opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: reduce ? 0 : DUR.state, ease: EASE.out } }}
                        exit={{ opacity: 0, transition: { duration: reduce ? 0 : DUR.hover, ease: EASE.in } }}
                    >
                        <div className="flex flex-col gap-6 border-t border-line px-4 pb-5 pt-5 sm:px-5">
                            <Row icon={MoonStar} title="Opens at exactly 12:00 AM">
                                {future ? (
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={!!revealAtMidnight}
                                        onClick={toggleReveal}
                                        className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border border-line-strong bg-paper px-4 text-left"
                                    >
                                        <span className="text-[15px] text-ink">
                                            Open at 12:00 AM, your time, on <span className="whitespace-nowrap">{formatBirthday(birthdayDate)}</span>
                                        </span>
                                        <span
                                            aria-hidden="true"
                                            className={cn(
                                                'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-160',
                                                revealAtMidnight ? 'bg-brand-600' : 'bg-ink/20',
                                            )}
                                        >
                                            <span
                                                className={cn(
                                                    'absolute left-0.5 h-6 w-6 rounded-full bg-white shadow-soft transition-transform duration-240 ease-expo motion-reduce:transition-none',
                                                    revealAtMidnight ? 'translate-x-5' : 'translate-x-0',
                                                )}
                                            />
                                        </span>
                                    </button>
                                ) : (
                                    <p className="text-sm leading-relaxed text-muted">
                                        {birthdayDate ? 'Midnight opening needs a birthday after today. ' : ''}
                                        <button
                                            type="button"
                                            onClick={onGoToDate}
                                            className="inline-flex min-h-[44px] items-center font-semibold text-brand-700 underline decoration-brand-700/30 underline-offset-4 fine:hover:decoration-brand-700"
                                        >
                                            {birthdayDate ? 'Change the date in step 1' : 'Add their birthday in step 1 to schedule it'}
                                        </button>
                                    </p>
                                )}
                                <p className="mt-2 text-sm leading-relaxed text-muted">The link works now and counts down to midnight in your time zone.</p>
                            </Row>

                            <Row icon={Mic} title="Your voice plays when they open it">
                                <VoiceRecorder
                                    maxSeconds={COUNTS.voiceSeconds}
                                    value={voice}
                                    onChange={(next) => {
                                        intent();
                                        onVoiceChange?.(next);
                                        if (next && next.blob) onEvent?.('voice_note_recorded');
                                    }}
                                />
                            </Row>

                            <Row
                                icon={Gift}
                                labelFor={giftId}
                                title={<>A secret gift they scratch to reveal <span className="font-normal text-muted">(optional)</span></>}
                            >
                                <input
                                    id={giftId}
                                    name="secretGift"
                                    type="text"
                                    maxLength={COUNTS.secretGiftChars}
                                    autoComplete="off"
                                    enterKeyHint="done"
                                    placeholder="Dinner’s on me this Saturday"
                                    value={secretGift || ''}
                                    onChange={(e) => {
                                        intent();
                                        onSecretGiftChange?.(e.target.value);
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            e.currentTarget.blur();
                                        }
                                    }}
                                    onBlur={(e) => {
                                        if (e.target.value.trim()) onEvent?.('secret_gift_added');
                                    }}
                                    className="h-[52px] w-full rounded-xl border border-line-strong bg-surface px-4 text-base text-ink placeholder:text-subtle focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                                />
                                <p className="mt-1.5 flex justify-between gap-3 text-xs text-muted">
                                    <span>Revealed after they blow out the candles.</span>
                                    <span className="tabular-nums">{(secretGift || '').length}/{COUNTS.secretGiftChars}</span>
                                </p>
                            </Row>

                            <Row icon={Stars} title={<>The sky the night they were born <span className="font-normal text-muted">(optional)</span></>}>
                                <p className="mb-4 text-sm leading-relaxed text-muted">
                                    The real moon, planets and stars from that night, with their name lighting up in gold after the candles.
                                </p>
                                <BirthDataFields
                                    value={born || null}
                                    onChange={changeBorn}
                                    age={age}
                                    birthdayDate={birthdayDate}
                                    tone="light"
                                    onEvent={onEvent}
                                />
                            </Row>

                            <p className="rounded-2xl bg-gold-soft px-4 py-3 text-sm leading-relaxed text-gold-800 [text-wrap:pretty]">
                                These switch on with Premiere (<Price tier="card_premiere" />) after you create. Your free card works without them.
                            </p>
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </section>
    );
}

export { PremiereExtras };
