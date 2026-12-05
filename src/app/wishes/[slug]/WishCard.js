'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { writePrefill } from '@/lib/prefill';
import { toast } from '@/components/ui/toast';
import { useInView } from '@/hooks/useInView';

/*
 * Client islands for the SEO hubs (/wishes, /ages, /anniversary). They live in
 * this one module so every hub page stays a server component and only these
 * small pieces hydrate:
 *   - WishCard (default)   a copyable wish with 'Use In Card'
 *   - CopyTextButton       clipboard + toast with a follow-up action
 *   - PrefillLink          writes the generator prefill / plan intent, then navigates
 *   - InViewMark           sets data-inview once visible (drives the .gold-ignite sweep)
 */

const COPIED_MS = 1500;

async function copyText(text) {
    try {
        if (navigator?.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch { }
    // Fallback for WebViews without the async clipboard (older WhatsApp/Instagram browsers).
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
    } catch {
        return false;
    }
}

function currentPath() {
    try {
        return window.location.pathname || '/';
    } catch {
        return '/';
    }
}

/**
 * CopyTextButton({ text, action: { label, href }, label = 'Copy', className })
 * 44px, 14px text. Copies, shows toast({ title: 'Copied', action }), fires
 * track('wish_copy', { path }) and reads 'Copied' for 1.5s.
 */
export function CopyTextButton({ text, action, label = 'Copy', ariaLabel, className }) {
    const [copied, setCopied] = useState(false);
    const timer = useRef(null);

    useEffect(() => () => clearTimeout(timer.current), []);

    const onCopy = async () => {
        const ok = await copyText(text);
        if (!ok) {
            toast({ title: 'Could not copy', description: 'Press and hold the text to copy it instead.', tone: 'error' });
            return;
        }
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), COPIED_MS);
        track('wish_copy', { path: currentPath() });
        toast({ title: 'Copied', action: action && action.href ? action : undefined });
    };

    return (
        <button
            type="button"
            onClick={onCopy}
            aria-label={copied ? 'Copied' : ariaLabel || undefined}
            className={cn(
                'press inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-sm font-semibold',
                copied
                    ? 'border-success/30 bg-success/[0.06] text-success'
                    : 'border-line-strong bg-surface text-ink hover:bg-paper-2',
                className,
            )}
        >
            {copied ? (
                <Check size={16} strokeWidth={1.75} aria-hidden="true" />
            ) : (
                <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span aria-live="polite">{copied ? 'Copied' : label}</span>
        </button>
    );
}

/**
 * PrefillLink({ href, prefill, trackEvent, trackPath, trackLabel, className, children, ...rest })
 * A next/link that hands context to the generator before navigating:
 * writePrefill(prefill) (no PII: relationship / plan / source only) and an
 * optional analytics event (`trackLabel` names the CTA for 'cta_click').
 * Server components pass plain data, never handlers.
 */
export function PrefillLink({ href, prefill, trackEvent, trackPath, trackLabel, className, children, ...rest }) {
    const onClick = () => {
        try {
            if (prefill && typeof prefill === 'object') writePrefill(prefill);
        } catch { }
        if (trackEvent) track(trackEvent, { path: trackPath || currentPath(), ...(trackLabel ? { label: trackLabel } : {}) });
    };
    return (
        <Link href={href} onClick={onClick} className={className} {...rest}>
            {children}
        </Link>
    );
}

/**
 * InViewMark({ as = 'div', className, children, ...rest })
 * Renders data-inview="false" until 35% visible, then "true" (once). The
 * .gold-ignite ring inside sweeps a single time; under reduced motion the
 * ring is static and always drawn (globals.css).
 */
export function InViewMark({ as: Tag = 'div', className, children, ...rest }) {
    const ref = useRef(null);
    const inView = useInView(ref, { threshold: 0.35 });
    return (
        <Tag ref={ref} data-inview={inView ? 'true' : 'false'} className={className} {...rest}>
            {children}
        </Tag>
    );
}

/**
 * WishCard({ wish: { id, text, tags }, source: 'wishes/<slug>' | 'ages/<n>', revealIndex, fill = false })
 *
 * 'Use In Card' keeps the exact text and the URL contract
 * /?wish=<text>&from=<source>#create (wishes.spec depends on it).
 * fill: the card fills its grid cell's height (cards in a row line up and
 * their action rows sit on one baseline) instead of masonry spacing.
 */
export default function WishCard({ wish, source, revealIndex, fill = false }) {
    const createCardUrl = `/?wish=${encodeURIComponent(wish.text)}${source ? `&from=${encodeURIComponent(source)}` : ''}#create`;
    const tags = Array.isArray(wish.tags) ? wish.tags.slice(0, 2) : [];
    const reveal = Number.isFinite(revealIndex);

    return (
        <div
            data-reveal={reveal ? '' : undefined}
            style={reveal ? { '--i': Math.min(revealIndex, 5) } : undefined}
            className={cn('hover-lift mb-4 break-inside-avoid rounded-card sm:mb-5', fill && 'flex flex-1 flex-col')}
        >
            <article className={cn('relative flex flex-col rounded-card border border-line bg-surface px-5 pb-4 pt-5 shadow-soft transition-[scale] duration-90 ease-expo active:[scale:0.99] motion-reduce:active:[scale:1] sm:px-6 sm:pt-6', fill && 'flex-1')}>
                <div className="flex items-start justify-between gap-3">
                    <span
                        aria-hidden="true"
                        className="-ml-0.5 select-none font-display text-[3.25rem] font-extrabold leading-[0.7] text-brand-600"
                    >
                        &ldquo;
                    </span>
                    {tags.length > 0 ? (
                        <ul className="flex flex-wrap justify-end gap-1.5" aria-label="Tags">
                            {tags.map((tag) => (
                                <li key={tag} className="rounded-full bg-paper-2 px-2.5 py-1 text-xs font-medium leading-none text-muted">
                                    {tag}
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </div>

                <blockquote className={cn('mt-3 text-[1.0625rem] leading-[1.6] text-ink text-pretty', fill && 'flex-1')}>
                    {wish.text}
                </blockquote>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-line pt-4">
                    <CopyTextButton
                        text={wish.text}
                        ariaLabel="Copy wish to clipboard"
                        action={{ label: 'Turn it into a card', href: createCardUrl }}
                    />
                    <Link
                        href={createCardUrl}
                        onClick={() => track('wish_use', { path: currentPath() })}
                        className="press group/use inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-brand-50 px-4 text-sm font-semibold text-brand-700 hover:bg-brand-100"
                    >
                        <span>Use In Card</span>
                        <ArrowRight
                            size={16}
                            strokeWidth={1.75}
                            aria-hidden="true"
                            className="transition-transform duration-160 ease-expo fine:group-hover/use:translate-x-0.5"
                        />
                    </Link>
                </div>
            </article>
        </div>
    );
}
