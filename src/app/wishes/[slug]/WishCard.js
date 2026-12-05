'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { writePrefill } from '@/lib/prefill';
import { toast } from '@/components/ui/toast';
import { useInView } from '@/hooks/useInView';
import { copyText } from '@/components/hubs/clipboard';
import {
    COPY_BASE, COPY_DONE, COPY_IDLE, USE_ARROW, USE_LINK, WISH_ARTICLE, WISH_FOOTER, WISH_QUOTE_MARK, WISH_TAG, WISH_TEXT, WISH_WRAP,
    wishCardUrl,
} from '@/components/hubs/wishStyles';

/*
 * Client islands for the pages that still show a handful of wishes (/ages,
 * the /wishes index, /anniversary's letter links) and for the shared hub
 * buttons. The hubs themselves (40-60 wishes) render server markup and one
 * delegated island (components/hubs/WishActions.js) instead, so a long hub does not
 * hydrate one component per wish.
 *   - WishCard (default)   a copyable wish with 'Use in card'
 *   - CopyTextButton       clipboard + toast with a follow-up action
 *   - PrefillLink          writes the generator prefill / plan intent, then navigates
 *   - InViewMark           sets data-inview once visible (drives the .gold-ignite sweep)
 */

const COPIED_MS = 1500;

function currentPath() {
    try {
        return window.location.pathname || '/';
    } catch {
        return '/';
    }
}

/**
 * CopyTextButton({ text, action: { label, href }, label = 'Copy', copiedLabel = 'Copied',
 *                  failTitle, failHint, ariaLabel, className })
 * 44px, 14px text. Copies, shows toast({ title: copiedLabel, action }), fires
 * track('wish_copy', { path }) and reads `copiedLabel` for 1.5s.
 */
export function CopyTextButton({
    text,
    action,
    label = 'Copy',
    copiedLabel = 'Copied',
    failTitle = 'Could not copy',
    failHint = 'Press and hold the text to copy it instead.',
    ariaLabel,
    className,
}) {
    const [copied, setCopied] = useState(false);
    const timer = useRef(null);

    useEffect(() => () => clearTimeout(timer.current), []);

    const onCopy = async () => {
        const ok = await copyText(text);
        if (!ok) {
            toast({ title: failTitle, description: failHint, tone: 'error' });
            return;
        }
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), COPIED_MS);
        track('wish_copy', { path: currentPath() });
        toast({ title: copiedLabel, action: action && action.href ? action : undefined });
    };

    return (
        <button
            type="button"
            onClick={onCopy}
            aria-label={copied ? copiedLabel : ariaLabel || undefined}
            className={cn(COPY_BASE, copied ? COPY_DONE : COPY_IDLE, className)}
        >
            {copied ? (
                <Check size={16} strokeWidth={1.75} aria-hidden="true" />
            ) : (
                <Copy size={16} strokeWidth={1.75} aria-hidden="true" />
            )}
            <span aria-live="polite">{copied ? copiedLabel : label}</span>
        </button>
    );
}

/**
 * PrefillLink({ href, prefill, trackEvent, trackPath, trackLabel, className, children, ...rest })
 * A next/link that hands context to the generator before navigating:
 * writePrefill(prefill) (no PII: relationship / theme / occasion / date / plan /
 * source only) and an optional analytics event (`trackLabel` names the CTA for
 * 'cta_click'). Server components pass plain data, never handlers.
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

const DEFAULT_LABELS = {
    copy: 'Copy',
    copied: 'Copied',
    copyAria: 'Copy wish to clipboard',
    use: 'Use in card',
    turnIntoCard: 'Turn it into a card',
    tags: 'Tags',
};

/**
 * WishCard({ wish: { id, text, tags }, source: 'wishes/<slug>' | 'ages/<n>', revealIndex, fill = false,
 *            labels, useHref })
 *
 * 'Use in card' keeps the exact text and the URL contract
 * /?wish=<text>&from=<source>#create (wishes.spec depends on it), as a
 * rel="nofollow" link: those URLs are not pages to index.
 * fill: the card fills its grid cell's height (cards in a row line up and
 * their action rows sit on one baseline) instead of masonry spacing.
 * labels: per-language strings (any subset of DEFAULT_LABELS).
 * useHref: a different destination than the card maker (e.g. a letter).
 */
export default function WishCard({ wish, source, revealIndex, fill = false, labels, useHref }) {
    const L = { ...DEFAULT_LABELS, ...labels };
    const createCardUrl = useHref || wishCardUrl(source, wish.text);
    const tags = Array.isArray(wish.tags) ? wish.tags.slice(0, 2) : [];
    const reveal = Number.isFinite(revealIndex);

    return (
        <div
            data-reveal={reveal ? '' : undefined}
            style={reveal ? { '--i': Math.min(revealIndex, 5) } : undefined}
            className={cn(WISH_WRAP, fill && 'flex flex-1 flex-col')}
        >
            <article className={cn(WISH_ARTICLE, fill && 'flex-1')}>
                <div className="flex items-start justify-between gap-3">
                    <span aria-hidden="true" className={WISH_QUOTE_MARK}>
                        &ldquo;
                    </span>
                    {tags.length > 0 ? (
                        <ul className="flex flex-wrap justify-end gap-1.5" aria-label={L.tags}>
                            {tags.map((tag) => (
                                <li key={tag} className={WISH_TAG}>
                                    {tag}
                                </li>
                            ))}
                        </ul>
                    ) : null}
                </div>

                <blockquote className={cn(WISH_TEXT, fill && 'flex-1')}>
                    {wish.text}
                </blockquote>

                <div className={WISH_FOOTER}>
                    <CopyTextButton
                        text={wish.text}
                        label={L.copy}
                        copiedLabel={L.copied}
                        ariaLabel={L.copyAria}
                        action={{ label: L.turnIntoCard, href: createCardUrl }}
                    />
                    <Link
                        href={createCardUrl}
                        rel="nofollow"
                        prefetch={false}
                        onClick={() => track('wish_use', { path: currentPath() })}
                        className={USE_LINK}
                    >
                        <span>{L.use}</span>
                        <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className={USE_ARROW} />
                    </Link>
                </div>
            </article>
        </div>
    );
}
