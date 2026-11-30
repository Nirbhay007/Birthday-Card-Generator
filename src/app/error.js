'use client';

// Kept tiny on purpose: this boundary ships with every page's first load,
// so no next/link and no icon library (a plain <a> reloads cleanly anyway).
import React, { useEffect } from 'react';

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

export default function GlobalAppErrorBoundary({ error, reset }) {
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

            console.error('Application error captured:', error);
            const errKey = `bgen-app-err-${error?.digest || error?.message || 'unknown'}`;
            if (sessionStorage.getItem(errKey)) return;
            sessionStorage.setItem(errKey, '1');

            fetch('/api/alerts/client-error', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    error: error?.message || 'Application rendering failed',
                    digest: error?.digest,
                    stack: error?.stack,
                    url: typeof window !== 'undefined' ? window.location.href : '',
                }),
                keepalive: true,
            }).catch(() => { });
        } catch { }
    }, [error, reset]);

    return (
        <main className="flex min-h-screen items-center justify-center bg-paper px-4 py-16 text-ink">
            <div className="w-full max-w-md rounded-3xl border border-line bg-surface p-8 text-center shadow-lift">
                <p className="mb-4 text-3xl" aria-hidden="true">🕯️</p>
                <h1 className="mb-2 font-display text-2xl font-semibold">Something went wrong</h1>
                <p className="mb-6 text-[15px] leading-relaxed text-muted">
                    A temporary error occurred. Our team has been notified.
                </p>
                <div className="flex flex-col justify-center gap-3 sm:flex-row">
                    <button
                        type="button"
                        onClick={() => (typeof reset === 'function' ? reset() : window.location.reload())}
                        className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-full bg-brand-600 px-6 text-[15px] font-semibold text-white hover:bg-brand-700"
                    >
                        Try again
                    </button>
                    {/* A full reload, not a client navigation: the app just failed. */}
                    {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                    <a
                        href="/"
                        className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-line px-6 text-[15px] font-semibold text-ink hover:bg-ink/5"
                    >
                        Home
                    </a>
                </div>
            </div>
        </main>
    );
}

