'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { track } from '@/lib/track';
import { toast } from '@/components/ui/toast';
import { copyText } from './clipboard';
import { COPY_DONE, COPY_IDLE } from './wishStyles';

const COPIED_MS = 1500;
const DONE_CLASSES = COPY_DONE.split(' ');
const IDLE_CLASSES = COPY_IDLE.split(' ');

function currentPath() {
    try {
        return window.location.pathname || '/';
    } catch {
        return '/';
    }
}

/** Show the "Copied" state on a server-rendered copy button, then put it back. */
function flashCopied(button, copiedLabel, timers) {
    const label = button.querySelector('[data-wish-copy-label]');
    const previous = timers.get(button);
    if (previous) clearTimeout(previous.id);
    const idleLabel = previous ? previous.idleLabel : label?.textContent || '';
    const idleAria = previous ? previous.idleAria : button.getAttribute('aria-label') || '';
    button.classList.remove(...IDLE_CLASSES);
    button.classList.add(...DONE_CLASSES);
    button.setAttribute('aria-label', copiedLabel);
    if (label) label.textContent = copiedLabel;
    button.querySelector('[data-icon="copy"]')?.classList.add('hidden');
    button.querySelector('[data-icon="check"]')?.classList.remove('hidden');
    const id = setTimeout(() => {
        button.classList.remove(...DONE_CLASSES);
        button.classList.add(...IDLE_CLASSES);
        if (idleAria) button.setAttribute('aria-label', idleAria);
        if (label) label.textContent = idleLabel;
        button.querySelector('[data-icon="copy"]')?.classList.remove('hidden');
        button.querySelector('[data-icon="check"]')?.classList.add('hidden');
        timers.delete(button);
    }, COPIED_MS);
    timers.set(button, { id, idleLabel, idleAria });
}

/**
 * WishActions({ labels, children })
 *
 * The one client island of a hub: it wires every server-rendered WishArticle
 * inside it, so 60 wishes cost one component instead of 60.
 *   [data-wish-copy]  copies the sibling [data-wish-text], toasts, tracks wish_copy
 *   [data-wish-use]   an <a href> that works without JS; with JS it tracks
 *                     (data-track-event / data-track-label, default wish_use)
 *                     and navigates client-side
 * labels: { copied, copyFailed, copyFailedHint, turnIntoCard }, already in the page's language.
 */
export default function WishActions({ labels, children }) {
    const router = useRouter();
    const timers = useRef(new Map());

    useEffect(() => {
        const pending = timers.current;
        return () => pending.forEach((entry) => clearTimeout(entry.id));
    }, []);

    const onClick = useCallback(async (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        const copyButton = target.closest('[data-wish-copy]');
        if (copyButton) {
            const article = copyButton.closest('[data-wish]');
            const text = article?.querySelector('[data-wish-text]')?.textContent?.trim();
            if (!text) return;
            const ok = await copyText(text);
            if (!ok) {
                toast({ title: labels.copyFailed, description: labels.copyFailedHint, tone: 'error' });
                return;
            }
            flashCopied(copyButton, labels.copied, timers.current);
            track('wish_copy', { path: currentPath() });
            const href = article.querySelector('[data-wish-use]')?.getAttribute('href');
            toast({ title: labels.copied, action: href ? { label: labels.turnIntoCard, href } : undefined });
            return;
        }

        const use = target.closest('[data-wish-use]');
        if (use) {
            const label = use.getAttribute('data-track-label');
            track(use.getAttribute('data-track-event') || 'wish_use', { path: currentPath(), ...(label ? { label } : {}) });
            const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
            const href = use.getAttribute('href');
            if (href && !modified && !event.defaultPrevented) {
                event.preventDefault();
                router.push(href);
            }
        }
    }, [labels, router]);

    return <div onClick={onClick}>{children}</div>;
}
