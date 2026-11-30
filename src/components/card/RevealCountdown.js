'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Lock, PenLine } from 'lucide-react';
import { haptic, prefersReducedMotion } from '@/lib/motion';
import { GateBadge, GiftArt } from './GiftGateStatic';
import { lightBurst } from './GiftGate';

const pad = (n) => String(Math.max(0, n)).padStart(2, '0');

function parts(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return { days, hours, minutes, seconds, total };
}

/** "Tuesday, 2 December", "Tue, 2 Dec" and "12:00 AM", in the viewer's own timezone. */
export function formatReveal(iso) {
    try {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return { date: '', shortDate: '', time: '' };
        const date = d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
        const shortDate = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
        const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        return { date, shortDate, time };
    } catch {
        return { date: '', shortDate: '', time: '' };
    }
}

/**
 * RevealCountdown({ page, revealAt, isOwner, ready = true, clockOffset = 0, onDone, onSkip })
 *
 * Premiere's midnight lock: a sealed, breathing gift with a live
 * "Opens in HH:MM:SS" (tabular numbers, ticking each second). At zero the
 * seal cracks, light blooms, and onDone() hands over to the gift gate.
 * - clockOffset: server clock minus this phone's clock, so the count ends
 *   at the server's midnight even when the phone's clock is off.
 * - ready: false while the card is still sealed on the server. At zero the
 *   gift waits ('Unwrapping your surprise…') and cracks only once the
 *   contents have arrived, so nobody opens an empty card.
 * Owners also get a bar to skip it for their own preview. On a group card,
 * visitors can still sign it ('Add your wish') while it is locked.
 */
export default function RevealCountdown({ page, revealAt, isOwner = false, ready = true, clockOffset = 0, onDone, onSkip }) {
    const target = new Date(revealAt).getTime();
    const [now, setNow] = useState(() => Date.now());
    const [cracking, setCracking] = useState(false);
    const giftRef = useRef(null);
    const doneRef = useRef(false);
    const name = page?.recipientName || 'Friend';
    const { date, shortDate, time } = formatReveal(revealAt);
    const offset = Number.isFinite(clockOffset) ? clockOffset : 0;
    const left = parts(Number.isFinite(target) ? target - (now + offset) : 0);
    const waiting = left.total <= 0 && !ready;
    const group = !isOwner && !!page?.id && !!(page?.isGroup || page?.ent?.groupWall);

    // Tick on whole seconds so the digits change together.
    useEffect(() => {
        let timer = 0;
        const tick = () => {
            const t = Date.now();
            setNow(t);
            timer = window.setTimeout(tick, 1000 - (t % 1000) + 5);
        };
        timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
        return () => window.clearTimeout(timer);
    }, []);

    useEffect(() => {
        if (left.total > 0 || !ready || doneRef.current) return undefined;
        doneRef.current = true;
        if (prefersReducedMotion()) {
            onDone?.();
            return undefined;
        }
        // Seal cracks, then the light, then the gift gate.
        const raf = window.requestAnimationFrame(() => setCracking(true));
        haptic('open');
        const t1 = window.setTimeout(() => lightBurst(giftRef.current, { size: 220, duration: 600 }), 260);
        const t2 = window.setTimeout(() => onDone?.(), 820);
        return () => {
            window.cancelAnimationFrame(raf);
            window.clearTimeout(t1);
            window.clearTimeout(t2);
        };
    }, [left.total, ready, onDone]);

    const cells = [
        ...(left.days > 0 ? [{ v: left.days, l: left.days === 1 ? 'day' : 'days' }] : []),
        { v: pad(left.hours), l: 'hrs' },
        { v: pad(left.minutes), l: 'min' },
        { v: pad(left.seconds), l: 'sec' },
    ];
    const spoken = `${left.days ? `${left.days} days ` : ''}${left.hours} hours ${left.minutes} minutes`;

    return (
        <section className={`bgc-gate${isOwner ? ' is-owner' : ''}`} aria-label={`A sealed birthday surprise for ${name}`}>
            <div className="flex flex-col items-center gap-6">
                <GateBadge page={page} />
                <div className="grid place-items-center" style={{ width: 168, height: 168 }}>
                    <GiftArt sealed cracked={cracking} giftRef={giftRef} breathe={!cracking} />
                </div>
                <h1 className="bgc-gate-name" style={{ maxWidth: '18ch' }}>
                    {name}, something&rsquo;s waiting for you
                </h1>
                {waiting ? (
                    <p className="bgc-muted m-0 text-[17px] font-semibold" role="status">
                        Unwrapping your surprise&hellip;
                    </p>
                ) : (
                    <div className="flex flex-col items-center gap-3">
                        <p className="bgc-muted m-0 text-[15px] font-semibold" aria-hidden="true">Opens in</p>
                        <div className="bgc-count" aria-hidden="true">
                            {cells.map((c) => (
                                <span key={c.l} className="bgc-count-cell">
                                    <span className="bgc-count-num">{c.v}</span>
                                    <span className="bgc-count-label">{c.l}</span>
                                </span>
                            ))}
                        </div>
                        <p className="sr-only">Opens in {spoken}</p>
                        {date ? (
                            <p className="bgc-muted m-0 text-[15px]">
                                {date} at {time}
                            </p>
                        ) : null}
                    </div>
                )}
            </div>

            {group && !waiting ? (
                <div className="mt-8 flex w-full max-w-sm flex-col items-center gap-3 text-center">
                    <p className="bgc-muted m-0 text-[15px] leading-snug" style={{ textWrap: 'balance' }}>
                        Signing the card for {name}? Add your wish now. It appears on the card when it opens.
                    </p>
                    <Link href={`/b/${page.id}/add`} className="bgc-btn bgc-btn-accent h-12 px-6 text-[15px]">
                        <PenLine size={18} strokeWidth={1.75} aria-hidden="true" />
                        <span>Add your wish</span>
                    </Link>
                </div>
            ) : null}

            {isOwner ? (
                <div className="bgc-solid mt-8 flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl px-4 py-4 text-center">
                    <p className="m-0 flex items-center gap-2 text-[15px] font-semibold leading-snug" style={{ textWrap: 'balance' }}>
                        <Lock size={16} strokeWidth={1.75} className="bgc-ink shrink-0" aria-hidden="true" />
                        <span>Locked for them until {time || '12:00 AM'} {shortDate}</span>
                    </p>
                    <button type="button" onClick={onSkip} className="bgc-btn bgc-btn-ghost h-11 px-5 text-sm">
                        Skip (creator preview)
                    </button>
                </div>
            ) : null}
        </section>
    );
}
