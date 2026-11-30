'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { RefreshCw, Home, Gift } from 'lucide-react';

// DOM mutations caused by Google Translate, Grammarly, Password Managers, or in-app webviews
const BENIGN_DOM_MUTATION = /not a child of this node|removeChild|insertBefore|appendChild/i;

const IGNORED_CLIENT_PATTERNS = [
    BENIGN_DOM_MUTATION,
    /ResizeObserver loop/i,
    /chrome-extension:\/\//i,
    /moz-extension:\/\//i,
    /safari-extension:\/\//i,
    /AbortError/i,
    /operation was aborted/i,
    /Failed to fetch/i,
    /NetworkError/i,
    /Load failed/i,
    /play\(\) failed/i,
    /NotAllowedError/i,
    /QuotaExceededError/i,
];

export default function CardErrorBoundary({ error, reset }) {
    useEffect(() => {
        try {
            const msg = error?.message || '';
            const stack = error?.stack || '';
            const combined = `${msg} ${stack}`;

            // If it's a DOM mismatch caused by translation/extensions, silently reset once to recover
            if (BENIGN_DOM_MUTATION.test(combined)) {
                if (typeof reset === 'function') {
                    reset();
                    return;
                }
            }

            // Skip known false-positive noise
            if (IGNORED_CLIENT_PATTERNS.some((p) => p.test(combined))) {
                return;
            }

            console.error('Card page error captured:', error);
            const errKey = `bgen-err-${error?.digest || error?.message || 'unknown'}`;
            if (sessionStorage.getItem(errKey)) return;
            sessionStorage.setItem(errKey, '1');

            fetch('/api/alerts/client-error', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    error: error?.message || 'Card rendering failed',
                    digest: error?.digest,
                    stack: error?.stack,
                    url: typeof window !== 'undefined' ? window.location.href : '',
                }),
                keepalive: true,
            }).catch(() => { });
        } catch { }
    }, [error, reset]);

    return (
        <main className="flex min-h-[100dvh] items-center justify-center bg-paper px-5 py-16 text-ink">
            <div className="w-full max-w-sm text-center">
                <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-paper-2">
                    <Gift size={26} strokeWidth={1.75} className="text-brand-600" aria-hidden="true" />
                </div>
                <h1 className="m-0 font-display text-display-m">This surprise needs a second try</h1>
                <p className="m-0 mt-2 text-[15px] leading-relaxed text-muted">
                    Something went wrong while opening the card. Your card is safe. Tap below to load it again.
                </p>
                <div className="mt-6 flex flex-col gap-3">
                    <button
                        type="button"
                        onClick={() => (typeof reset === 'function' ? reset() : window.location.reload())}
                        className="press inline-flex h-14 items-center justify-center gap-2 rounded-full bg-brand-600 px-6 text-base font-semibold text-white hover:bg-brand-700"
                    >
                        <RefreshCw size={18} strokeWidth={1.75} aria-hidden="true" />
                        <span>Tap to reload</span>
                    </button>
                    <Link
                        href="/"
                        className="press inline-flex h-12 items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-6 text-[15px] font-semibold text-ink hover:bg-paper-2"
                    >
                        <Home size={18} strokeWidth={1.75} aria-hidden="true" />
                        <span>Create a Card</span>
                    </Link>
                </div>
            </div>
        </main>
    );
}
