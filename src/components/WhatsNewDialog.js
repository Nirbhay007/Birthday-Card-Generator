'use client';

import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useScrollLock } from '@/hooks/useScrollLock';
import { CHANGELOG, CHANGELOG_VERSION } from '@/lib/changelog';

const SEEN_KEY = 'birthdaygen-changelog-seen';

/**
 * The "What's new" changelog dialog. Loaded on demand by WhatsNew (it is its
 * own chunk, so the portal, focus trap, scroll lock and changelog copy never
 * ship in first-load JS) and mounted only while open.
 * Escape and backdrop click close it; focus returns to the trigger.
 */
export default function WhatsNewDialog({ onClose }) {
    const panelRef = useRef(null);
    const titleId = useId();

    useScrollLock(true);
    useFocusTrap(panelRef, true, { returnFocus: true });

    useEffect(() => {
        try { localStorage.setItem(SEEN_KEY, CHANGELOG_VERSION); } catch { }
    }, []);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape' && !e.defaultPrevented) {
                e.preventDefault();
                onClose();
            }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    return createPortal(
        <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-[rgba(28,25,23,.45)] p-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:items-center sm:p-4"
            onClick={onClose}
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
                    onClick={onClose}
                    className="press absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full text-muted transition-colors duration-160 hover:bg-ink/5 hover:text-ink"
                    aria-label="Dismiss"
                >
                    <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                </button>

                <p className="eyebrow">Changelog</p>
                <h2 id={titleId} className="mt-2 font-display text-display-m text-ink">What&apos;s new</h2>
                <p className="mt-1.5 text-[15px] text-muted">Fresh out of the oven. Making a card stays free.</p>

                <ol className="mt-6 space-y-6">
                    {CHANGELOG.map((entry, i) => (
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
            </div>
        </div>,
        document.body,
    );
}
