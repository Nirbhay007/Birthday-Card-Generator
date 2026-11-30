'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Sparkles, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useScrollLock } from '@/hooks/useScrollLock';

const SEEN_KEY = 'birthdaygen-changelog-seen';

// The changelog list is loaded on demand, so it never ships in first-load JS.
let changelogPromise = null;
const loadChangelog = () => {
    if (!changelogPromise) changelogPromise = import('@/lib/changelog');
    return changelogPromise;
};

function whenIdle(fn) {
    if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(fn, { timeout: 4000 });
        return () => window.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(fn, 1500);
    return () => window.clearTimeout(t);
}

/**
 * "What's new" nav entry + changelog dialog.
 *
 * Shows an unread dot until the visitor has seen the current CHANGELOG_VERSION
 * (localStorage `birthdaygen-changelog-seen`). The changelog module is
 * imported lazily: on idle (to check the version) and on open (the content).
 * Dialog: Escape to close, focus trap, scroll lock, focus returns to the
 * trigger. All buttons are type="button" so this is safe inside <form>.
 */
export default function WhatsNew({ className, showLabel = false }) {
    const [open, setOpen] = useState(false);
    const [unseen, setUnseen] = useState(false);
    const [log, setLog] = useState(null);
    const panelRef = useRef(null);
    const titleId = useId();

    useEffect(() => whenIdle(() => {
        loadChangelog().then((m) => {
            try {
                if (localStorage.getItem(SEEN_KEY) !== m.CHANGELOG_VERSION) setUnseen(true);
            } catch { }
        }).catch(() => { });
    }), []);

    useScrollLock(open);
    useFocusTrap(panelRef, open, { returnFocus: true });

    useEffect(() => {
        if (!open) return undefined;
        const onKey = (e) => {
            if (e.key === 'Escape' && !e.defaultPrevented) {
                e.preventDefault();
                setOpen(false);
            }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [open]);

    const handleOpen = () => {
        setOpen(true);
        setUnseen(false);
        loadChangelog().then((m) => {
            setLog(m.CHANGELOG);
            try { localStorage.setItem(SEEN_KEY, m.CHANGELOG_VERSION); } catch { }
        }).catch(() => setLog([]));
    };

    return (
        <>
            <button
                type="button"
                onClick={handleOpen}
                onPointerEnter={loadChangelog}
                aria-haspopup="dialog"
                aria-label={unseen ? "See what's new in BirthdayGen (new updates)" : "See what's new in BirthdayGen"}
                className={cn(
                    'press relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium text-muted transition-colors duration-160 hover:bg-ink/[0.04] hover:text-ink',
                    className,
                )}
            >
                <Sparkles className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span className={showLabel ? '' : 'hidden sm:inline'}>What&apos;s new</span>
                {unseen ? (
                    <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-brand-600 ring-2 ring-paper" aria-hidden="true" />
                ) : null}
            </button>

            {open && typeof document !== 'undefined' && createPortal(
                <div
                    className="fixed inset-0 z-[80] flex items-end justify-center bg-[rgba(28,25,23,.45)] p-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:items-center sm:p-4"
                    onClick={() => setOpen(false)}
                >
                    <div
                        ref={panelRef}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby={titleId}
                        tabIndex={-1}
                        className="bg-toast-in relative max-h-[85dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-card border border-line bg-paper p-6 text-left text-ink shadow-lift outline-none sm:p-7"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <button
                            type="button"
                            onClick={() => setOpen(false)}
                            className="press absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors duration-160 hover:bg-ink/5 hover:text-ink"
                            aria-label="Dismiss"
                        >
                            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                        </button>

                        <p className="eyebrow">Changelog</p>
                        <h2 id={titleId} className="mt-2 font-display text-display-m text-ink">What&apos;s new</h2>
                        <p className="mt-1.5 text-[15px] text-muted">Fresh out of the oven. Making a card stays free.</p>

                        {log === null ? (
                            <div className="skeleton-sheen mt-6 space-y-3" aria-hidden="true">
                                <div className="skeleton h-3 w-24" />
                                <div className="skeleton h-4 w-3/4" />
                                <div className="skeleton h-4 w-2/3" />
                                <div className="skeleton h-4 w-4/5" />
                            </div>
                        ) : (
                            <ol className="mt-6 space-y-6">
                                {log.map((entry, i) => (
                                    <li key={entry.title} className="relative border-l border-line-strong pl-5">
                                        <span
                                            className={cn(
                                                'absolute -left-[5px] top-1 h-[9px] w-[9px] rounded-full',
                                                i === 0 ? 'bg-brand-600' : 'bg-paper-2 ring-1 ring-line-strong',
                                            )}
                                            aria-hidden="true"
                                        />
                                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-subtle">{entry.date}</p>
                                        <p className="mt-1 font-display text-lg font-bold leading-snug tracking-[-0.01em] text-ink">{entry.title}</p>
                                        <ul className="mt-2.5 space-y-2">
                                            {entry.items.map((item) => (
                                                <li key={item} className="flex gap-2.5 text-[15px] leading-snug text-muted">
                                                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" strokeWidth={1.75} aria-hidden="true" />
                                                    <span className="text-pretty">{item}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </div>
                </div>,
                document.body,
            )}
        </>
    );
}
