'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { Copy, ExternalLink, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import { chromeIntentUrl, detectInAppBrowser, hintCopy } from '@/lib/inAppBrowser';
import { track } from '@/lib/track';
import { cn } from '@/lib/utils';

/**
 * InAppHint({ context = 'card'|'pass'|'universe', className })
 *
 * "Open this in your browser" for a buyer who tapped our link inside
 * Instagram, Facebook and friends (see lib/inAppBrowser.js for why). Renders
 * nothing in a normal browser and on the server, so HTML and the first client
 * render always match; it appears right after hydration.
 *
 * It NEVER blocks payment: the pay button stays live, the hint can be
 * dismissed for the tab session, and Android gets a one-tap Chrome link that
 * falls back to the same page if Chrome is missing. Tracking: inapp_hint_shown
 * (once per session) and inapp_open_browser_click, labelled with the app and
 * the action ('instagram:open' | 'instagram:copy'); never the URL.
 */

const DISMISS_KEY = 'bgen-inapp-dismissed';
const DISMISS_EVENT = 'bgen:inapp-dismiss';
const SHOWN_KEY = 'bgen-viewonce:inapp_hint_shown'; // same scheme as trackOnce()

// Analytics buckets, not per-card URLs.
const PATHS = { card: '/b/[id]', pass: '/pass', universe: '/premium' };

let cachedInfo;
function readInfo() {
    if (cachedInfo === undefined) cachedInfo = detectInAppBrowser(navigator.userAgent);
    return cachedInfo;
}

function readDismissed() {
    try {
        return window.sessionStorage.getItem(DISMISS_KEY) === '1';
    } catch {
        return false;
    }
}

const noopSubscribe = () => () => { };

function subscribe(onChange) {
    window.addEventListener(DISMISS_EVENT, onChange);
    return () => window.removeEventListener(DISMISS_EVENT, onChange);
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch { }
    // Some in-app browsers block the async clipboard: the old way still works there.
    try {
        const field = document.createElement('textarea');
        field.value = text;
        field.setAttribute('readonly', '');
        field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
        document.body.appendChild(field);
        field.select();
        const ok = document.execCommand('copy');
        field.remove();
        return ok;
    } catch {
        return false;
    }
}

export default function InAppHint({ context = 'card', className }) {
    const info = useSyncExternalStore(noopSubscribe, readInfo, () => null);
    const dismissed = useSyncExternalStore(subscribe, readDismissed, () => true);
    const visible = !!info && !dismissed;
    const path = PATHS[context] || PATHS.card;

    useEffect(() => {
        if (!visible) return;
        try {
            if (window.sessionStorage.getItem(SHOWN_KEY)) return;
            window.sessionStorage.setItem(SHOWN_KEY, '1');
        } catch { }
        track('inapp_hint_shown', { label: info.app, path });
    }, [visible, info, path]);

    if (!visible) return null;

    const copy = hintCopy(info);
    const href = typeof window !== 'undefined' ? window.location.href : '';
    const intent = info.platform === 'android' ? chromeIntentUrl(href) : null;

    const dismiss = () => {
        try { window.sessionStorage.setItem(DISMISS_KEY, '1'); } catch { }
        window.dispatchEvent(new Event(DISMISS_EVENT));
    };

    const onCopy = async () => {
        track('inapp_open_browser_click', { label: `${info.app}:copy`, path });
        const ok = await copyText(window.location.href);
        toast(ok
            ? { title: 'Link copied', description: `Paste it into ${copy.browser} to pay there.`, tone: 'success' }
            : { title: 'Could not copy the link', description: copy.steps, tone: 'neutral', durationMs: 7000 });
    };

    return (
        <div
            role="note"
            data-inapp-hint={info.app}
            className={cn('relative rounded-2xl border border-gold-400/40 bg-velvet-2 p-4 pr-12 text-left', className)}
        >
            <p className="flex items-start gap-2 text-[15px] font-semibold leading-snug text-velvet-ink">
                <ExternalLink size={16} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 text-gold-300" />
                <span className="text-pretty">{copy.title}</span>
            </p>
            <p className="mt-1.5 text-sm leading-snug text-velvet-muted text-pretty">{copy.body}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
                {intent ? (
                    <Button
                        as="a"
                        href={intent}
                        variant="velvet"
                        onClick={() => track('inapp_open_browser_click', { label: `${info.app}:open`, path })}
                        leading={<ExternalLink size={16} strokeWidth={1.75} aria-hidden="true" />}
                    >
                        Open in {copy.browser}
                    </Button>
                ) : null}
                <Button
                    variant="velvet"
                    onClick={onCopy}
                    leading={<Copy size={16} strokeWidth={1.75} aria-hidden="true" />}
                >
                    Copy link
                </Button>
            </div>
            <p className="mt-2.5 text-sm leading-snug text-velvet-muted text-pretty">{copy.steps}</p>
            <button
                type="button"
                onClick={dismiss}
                className="press absolute right-1 top-1 inline-flex h-11 w-11 items-center justify-center rounded-full text-velvet-muted hover:text-velvet-ink"
            >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
                <span className="sr-only">Dismiss. I will pay here.</span>
            </button>
        </div>
    );
}

export { InAppHint };
