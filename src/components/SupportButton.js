'use client';

import { useCallback, useState } from 'react';
import dynamic from 'next/dynamic';
import { HeartHandshake } from 'lucide-react';
import { track } from '@/lib/track';

// The dialog (portal, focus trap, scroll lock, UPI helpers, QR) is its own
// chunk: fetched on hover/press of a trigger, mounted only while open.
const loadDialog = () => import('./SupportDialog');
const SupportDialog = dynamic(loadDialog, { ssr: false });
const warm = () => { loadDialog().catch(() => { }); };

/**
 * Donate trigger (+ the lazily loaded SupportDialog). Giver-facing pages
 * ONLY — never rendered on the recipient's surprise page, so the emotional
 * moment stays untouched. All buttons are type="button" so this is safe
 * inside <form> elements.
 *
 * e2e contract (support.spec): trigger /Support BirthdayGen/, dialog
 * 'Support BirthdayGen', radio /249/, link /Pay ₹249 via UPI/i,
 * 'Copy UPI ID' → 'UPI ID copied'; events modal_open, pay_click (+amount), copy_upi.
 */
export default function SupportButton({ variant = 'pill' }) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);

    const openModal = () => {
        track('modal_open', {});
        setOpen(true);
    };

    const triggerProps = { type: 'button', onClick: openModal, onPointerEnter: warm, onPointerDown: warm, onFocus: warm };

    return (
        <>
            {variant === 'pill' && (
                <button
                    {...triggerProps}
                    className="press inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-brand-50 px-5 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-100 cursor-pointer"
                >
                    <HeartHandshake className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" /> Support BirthdayGen
                </button>
            )}
            {variant === 'link' && (
                <button
                    {...triggerProps}
                    className="inline-flex min-h-[44px] items-center gap-1.5 underline decoration-dotted decoration-1 underline-offset-4 transition-opacity hover:opacity-80 cursor-pointer"
                >
                    <HeartHandshake className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    Support BirthdayGen
                </button>
            )}
            {variant === 'inline' && (
                <button
                    {...triggerProps}
                    className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-100 cursor-pointer"
                >
                    chip in to keep it free
                </button>
            )}

            {open ? <SupportDialog onClose={close} /> : null}
        </>
    );
}
