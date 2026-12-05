'use client';

import { useCallback, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { HeartHandshake } from 'lucide-react';
import { track } from '@/lib/track';

// The dialog (portal, focus trap, scroll lock, UPI helpers, QR) is its own
// chunk: fetched on hover/press of a trigger, mounted only while open.
const loadDialog = () => import('./SupportDialog');
const SupportDialog = dynamic(loadDialog, { ssr: false });
const warm = () => { loadDialog().catch(() => { }); };

/*
 * Who is offered the donation: the donate button competes with a VIP upgrade
 * (₹29/99/249 vs ₹49) for the same wallet, so a visitor who has already made
 * a card here only sees it again after a paid upgrade. Ownership is what the
 * browser already holds (localStorage bgen_edit_token_<id> / bgen_owner_<id>,
 * written at create time); a paid upgrade is the persistent flag below or this
 * session's bgen_vip_<id>. Only localStorage / sessionStorage KEYS are read:
 * no owner-only module is imported into the marketing bundle.
 */
const PAID_FLAG = 'bgen-paid-v1';

function startsWithAny(storage, prefixes) {
    for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i) || '';
        if (prefixes.some((p) => key.startsWith(p))) return true;
    }
    return false;
}

function shouldOffer() {
    try {
        const local = window.localStorage;
        if (!startsWithAny(local, ['bgen_edit_token_', 'bgen_owner_'])) return true; // never made a card here
        if (local.getItem(PAID_FLAG) === '1') return true; // upgraded: welcome back
        return startsWithAny(window.sessionStorage, ['bgen_vip_']);
    } catch {
        return true;
    }
}

const subscribeStorage = (onChange) => {
    window.addEventListener('storage', onChange);
    return () => window.removeEventListener('storage', onChange);
};

/**
 * Donate trigger (+ the lazily loaded SupportDialog). Giver-facing pages
 * ONLY — never rendered on the recipient's surprise page, so the emotional
 * moment stays untouched. All buttons are type="button" so this is safe
 * inside <form> elements. Hidden for browsers that already made a card here
 * (see shouldOffer) until they have paid for an upgrade.
 *
 * e2e contract (support.spec): trigger /Support BirthdayGen/, dialog
 * 'Support BirthdayGen', radio /249/, link /Pay ₹249 via UPI/i,
 * 'Copy UPI ID' → 'UPI ID copied'; events modal_open, pay_click (+amount), copy_upi.
 */
export default function SupportButton({ variant = 'pill' }) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    // Server HTML always has the button (true); creators lose it after hydration.
    const offered = useSyncExternalStore(subscribeStorage, shouldOffer, () => true);

    const openModal = () => {
        track('modal_open', {});
        setOpen(true);
    };

    if (!offered && !open) return null;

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
