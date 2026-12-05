'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { writePrefill } from '@/lib/prefill';

const TONES = {
    primary: 'bg-brand-600 text-white hover:bg-brand-700 fine:hover:shadow-glow-flame',
    secondary: 'border border-line-strong bg-surface text-ink hover:bg-paper-2',
    velvet: 'bg-velvet-ink text-ink hover:bg-white',
};
const BASE = 'press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full px-7 text-center text-base font-semibold leading-snug';

/**
 * ToolCta({ children, prefill, tone = 'primary'|'secondary'|'velvet', className })
 *
 * The tools' "Make their card" link: hands the generator what the tool worked
 * out (the card's date and age, source 'tool') through the sessionStorage
 * prefill, never through the URL, then goes to /#create. Records
 * cta_click / tool_create; the event never carries a name, date or age.
 */
export default function ToolCta({ children, prefill, tone = 'primary', className }) {
    const onClick = () => {
        try {
            writePrefill({ source: 'tool', ...(prefill || {}) });
        } catch { }
        track('cta_click', { label: 'tool_create' });
    };
    return (
        <Link
            href="/#create"
            onClick={onClick}
            className={cn(
                BASE,
                TONES[tone] || TONES.primary,
                className,
            )}
        >
            {children}
            <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
        </Link>
    );
}

export { ToolCta };
