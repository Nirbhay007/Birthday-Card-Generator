'use client';

import { Check, Copy, MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { supportWhatsAppNumber } from '@/lib/supportContact';

// Country code included (a bare 10-digit Indian number gets 91): wa.me
// does not open a number without one.
const NUMBER = supportWhatsAppNumber();
const NAME = process.env.NEXT_PUBLIC_SUPPORT_NAME || 'BirthdayGen';

function waLink(text) {
    return `https://wa.me/${NUMBER}?text=${encodeURIComponent(text)}`;
}

/**
 * The human safety net under the paywall and the gift link: lost links,
 * failed payments, doubts. Set NEXT_PUBLIC_SUPPORT_WHATSAPP=9198XXXXXXXX
 * (+ optional NEXT_PUBLIC_SUPPORT_NAME) to enable the button; without it,
 * honest guidance renders instead of a dead button.
 */
export default function SupportCard({ compact = false }) {
    const [copied, setCopied] = useState(false);

    const copyNumber = async () => {
        try {
            await navigator.clipboard.writeText(`+${NUMBER}`);
        } catch {
            try {
                const ta = document.createElement('textarea');
                ta.value = `+${NUMBER}`;
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            } catch { }
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    if (compact) {
        return (
            <p className="text-sm leading-relaxed text-velvet-muted">
                Lost this link later? We can find it for you.{' '}
                {NUMBER ? (
                    <a
                        href={waLink('Hi! I need help with my Love Letter Universe link.')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-velvet-ink underline decoration-velvet-muted/60 underline-offset-4 hover:decoration-velvet-ink"
                    >
                        WhatsApp us anytime
                    </a>
                ) : (
                    'Keep your payment screenshot safe and message us.'
                )}
            </p>
        );
    }

    return (
        <div className="rounded-card border border-velvet-line bg-velvet-2 p-5 text-left sm:p-6">
            <p className="flex items-center gap-2 font-display text-lg font-semibold text-velvet-ink">
                <MessageCircle size={20} strokeWidth={1.75} aria-hidden="true" className="text-velvet-muted" />
                Stuck, or lost your link?
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-velvet-muted">
                Paid and the universe will not open? Message us your payment ID. A real person replies, usually within a day.
            </p>
            {NUMBER ? (
                <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                    <a
                        href={waLink('Hi! I need help with my Love Letter Universe payment or link.')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-whatsapp px-5 text-[15px] font-semibold text-ink hover:bg-[#1FBF5B]"
                    >
                        <MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" />
                        Chat on WhatsApp
                    </a>
                    <button
                        type="button"
                        onClick={copyNumber}
                        className="press inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full px-4 text-sm font-medium text-velvet-muted hover:text-velvet-ink"
                    >
                        {copied ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={16} strokeWidth={1.75} aria-hidden="true" />}
                        {copied ? 'Copied' : `+${NUMBER}`}
                    </button>
                </div>
            ) : (
                <p className="mt-3 text-sm text-velvet-muted">
                    Tip from {NAME}: save your magic link in your notes the moment you get it. It never expires.
                </p>
            )}
        </div>
    );
}
