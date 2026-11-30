'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { HeartHandshake, Copy, Check, X, Smartphone, ScanLine } from 'lucide-react';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useScrollLock } from '@/hooks/useScrollLock';
import { UPI_ID, SUPPORT_AMOUNTS, buildUpiUrl, upiQrUrl } from '@/lib/support.mjs';

/**
 * Donate trigger + modal. Giver-facing pages ONLY — never rendered on the
 * recipient's surprise page, so the emotional moment stays untouched.
 * All buttons are type="button" so this is safe inside <form> elements.
 *
 * e2e contract (support.spec): trigger /Support BirthdayGen/, dialog
 * 'Support BirthdayGen', radio /249/, link /Pay ₹249 via UPI/i,
 * 'Copy UPI ID' → 'UPI ID copied'; events modal_open, pay_click (+amount), copy_upi.
 */
export default function SupportButton({ variant = 'pill' }) {
    const [open, setOpen] = useState(false);
    const [amount, setAmount] = useState(99);
    const [custom, setCustom] = useState('');
    const [copied, setCopied] = useState(false);
    const panelRef = useRef(null);

    useFocusTrap(panelRef, open, { returnFocus: true });
    useScrollLock(open);

    const customNum = custom ? parseInt(custom, 10) : NaN;
    const effective = Number.isFinite(customNum) ? customNum : amount;
    const validAmount = Number.isFinite(effective) && effective >= 1 && effective <= 100000 ? Math.trunc(effective) : null;
    const upiUrl = buildUpiUrl(UPI_ID, validAmount);

    // Donation-funnel analytics: fire-and-forget (keepalive), never blocks the
    // UI. A pay click measures payment *intent* (UPI gives no success callback).
    const trackSupport = (event, withAmount = false) => {
        track(event, withAmount ? { amount: validAmount } : {});
    };

    const openModal = () => {
        trackSupport('modal_open');
        setOpen(true);
    };

    useEffect(() => {
        if (!open) return;
        const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const copyId = async () => {
        trackSupport('copy_upi');
        try {
            await navigator.clipboard.writeText(UPI_ID);
        } catch {
            try {
                const ta = document.createElement('textarea');
                ta.value = UPI_ID;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            } catch {}
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <>
            {variant === 'pill' && (
                <button
                    type="button"
                    onClick={openModal}
                    className="press inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-brand-50 px-5 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-100 cursor-pointer"
                >
                    <HeartHandshake className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Support BirthdayGen
                </button>
            )}
            {variant === 'link' && (
                <button
                    type="button"
                    onClick={openModal}
                    className="inline-flex min-h-[44px] items-center gap-1.5 underline decoration-dotted decoration-1 underline-offset-4 transition-opacity hover:opacity-80 cursor-pointer"
                >
                    <HeartHandshake className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    Support BirthdayGen
                </button>
            )}
            {variant === 'inline' && (
                <button
                    type="button"
                    onClick={openModal}
                    className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100 cursor-pointer"
                >
                    chip in to keep it free
                </button>
            )}

            {open && typeof document !== 'undefined' && createPortal(
                <div
                    className="fixed inset-0 z-[80] flex items-end justify-center bg-[rgba(28,25,23,.45)] p-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:items-center sm:p-4"
                    onClick={() => setOpen(false)}
                >
                    <div
                        ref={panelRef}
                        role="dialog"
                        aria-modal="true"
                        aria-label="Support BirthdayGen"
                        tabIndex={-1}
                        className="bg-toast-in relative max-h-[90dvh] w-full max-w-sm overflow-y-auto overscroll-contain rounded-card border border-line bg-paper p-6 text-center text-ink shadow-lift outline-none sm:p-7"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            className="press absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors hover:bg-ink/5 hover:text-ink cursor-pointer"
                            aria-label="Close support dialog"
                        >
                            <X className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
                        </button>

                        <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600" aria-hidden="true">
                            <HeartHandshake className="h-6 w-6" strokeWidth={1.75} />
                        </span>
                        <h2 className="mb-1 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink">Keep the candles lit</h2>
                        <p className="mb-5 text-[15px] leading-relaxed text-muted text-pretty">
                            Making a birthday card on BirthdayGen stays free. Your support keeps it running for thousands of birthdays. Thank you.
                        </p>

                        <div className="flex gap-2 justify-center mb-3" role="radiogroup" aria-label="Donation amount in rupees">
                            {SUPPORT_AMOUNTS.map((a) => (
                                <button
                                    key={a}
                                    type="button"
                                    role="radio"
                                    aria-checked={!custom && amount === a}
                                    onClick={() => { setAmount(a); setCustom(''); }}
                                    className={cn(
                                        'press min-h-[44px] flex-1 rounded-xl border-2 text-sm font-extrabold tabular-nums transition-colors cursor-pointer',
                                        !custom && amount === a
                                            ? 'border-brand-600 bg-brand-50 text-brand-700'
                                            : 'border-line-strong bg-surface text-muted hover:border-brand-300'
                                    )}
                                >
                                    ₹{a}
                                </button>
                            ))}
                            <input
                                type="number"
                                min="1"
                                max="100000"
                                value={custom}
                                onChange={(e) => setCustom(e.target.value)}
                                placeholder="Other"
                                aria-label="Custom amount in rupees"
                                className="min-h-[44px] w-20 rounded-xl border-2 border-line-strong bg-surface px-2 text-center text-base font-bold text-ink outline-none focus:border-brand-600"
                            />
                        </div>

                        <a
                            href={upiUrl}
                            onClick={() => trackSupport('pay_click', true)}
                            className="press flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-brand-600 font-semibold text-white transition-colors hover:bg-brand-700"
                        >
                            <Smartphone className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
                            {validAmount ? `Pay ₹${validAmount} via UPI` : 'Pay via UPI'}
                        </a>
                        <p className="mb-4 mt-2 text-xs text-subtle">
                            On mobile this opens GPay, PhonePe or Paytm. On desktop, scan the code below.
                        </p>

                        <div className="mb-4 rounded-2xl border border-line bg-paper-2 p-4">
                            <p className="mb-2 flex items-center justify-center gap-1.5 text-xs font-semibold text-muted">
                                <ScanLine className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" /> Scan with any UPI app
                            </p>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                                src={upiQrUrl(upiUrl)}
                                alt={`UPI QR code to support BirthdayGen${validAmount ? ` with rupees ${validAmount}` : ''}`}
                                width={180}
                                height={180}
                                loading="lazy"
                                className="mx-auto rounded-xl border border-line bg-white"
                            />
                        </div>

                        <button
                            type="button"
                            onClick={copyId}
                            className="press flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 font-mono text-xs font-bold text-ink transition-colors hover:bg-paper-2 cursor-pointer"
                            aria-label={copied ? 'UPI ID copied' : 'Copy UPI ID'}
                        >
                            {copied ? <Check className="w-4 h-4 text-success" strokeWidth={1.75} aria-hidden="true" /> : <Copy className="w-4 h-4 text-muted" strokeWidth={1.75} aria-hidden="true" />}
                            {copied ? 'Copied!' : UPI_ID}
                        </button>
                    </div>
                </div>,
                document.body
            )}
        </>
    );
}
