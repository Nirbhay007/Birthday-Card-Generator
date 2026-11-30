'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const TOAST_EVENT = 'bgen:toast';
const MAX_VISIBLE = 3;
const QUEUE_KEY = '__bgenToastQueue';
const MOUNTED_KEY = '__bgenToasterMounted';

let seq = 0;

/**
 * toast({ title, description, tone = 'neutral'|'success'|'error', action, durationMs = 4000 })
 *   action: { label, onClick } | { label, href }
 *   durationMs <= 0 keeps the toast until dismissed.
 * Returns the toast id. Communicates with <Toaster /> through window 'bgen:toast';
 * toasts fired before the Toaster mounts are queued and shown on mount.
 */
export function toast({ title, description, tone = 'neutral', action, durationMs = 4000 } = {}) {
    if (typeof window === 'undefined') return null;
    seq += 1;
    const detail = {
        id: `t${Date.now().toString(36)}${seq}`,
        title,
        description,
        tone: tone === 'success' || tone === 'error' ? tone : 'neutral',
        action: action && action.label ? action : null,
        durationMs: Number.isFinite(durationMs) ? durationMs : 4000,
    };
    if (!window[MOUNTED_KEY]) {
        window[QUEUE_KEY] = [...(window[QUEUE_KEY] || []), detail].slice(-MAX_VISIBLE);
        return detail.id;
    }
    window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail }));
    return detail.id;
}

const TONE_ICON = {
    success: <CheckCircle2 size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />,
    error: <AlertCircle size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />,
    neutral: null,
};

function ToastItem({ item, onDismiss }) {
    const timer = useRef(null);
    const remaining = useRef(item.durationMs);
    const startedAt = useRef(0);

    const clear = () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
    };
    const start = useCallback(() => {
        if (timer.current || !(remaining.current > 0)) return;
        startedAt.current = Date.now();
        timer.current = setTimeout(() => onDismiss(item.id), remaining.current);
    }, [item.id, onDismiss]);
    const pause = () => {
        if (!timer.current) return;
        clear();
        remaining.current -= Date.now() - startedAt.current;
    };

    useEffect(() => {
        start();
        return clear;
    }, [start]);

    const { action } = item;
    const actionClass = 'press inline-flex min-h-[36px] items-center rounded-full px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50';

    return (
        <li
            className="bg-toast-in pointer-events-auto flex w-full items-start gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-ink shadow-lift"
            onPointerEnter={pause}
            onPointerLeave={start}
            onFocus={pause}
            onBlur={start}
        >
            {TONE_ICON[item.tone]}
            <div className="min-w-0 flex-1">
                {item.title ? <p className="text-[15px] font-semibold leading-snug">{item.title}</p> : null}
                {item.description ? <p className="mt-0.5 text-sm leading-snug text-muted">{item.description}</p> : null}
                {action ? (
                    <div className="-ml-3 mt-1">
                        {action.href ? (
                            <a href={action.href} className={actionClass} onClick={() => onDismiss(item.id)}>
                                {action.label}
                            </a>
                        ) : (
                            <button
                                type="button"
                                className={actionClass}
                                onClick={() => {
                                    try {
                                        action.onClick?.();
                                    } finally {
                                        onDismiss(item.id);
                                    }
                                }}
                            >
                                {action.label}
                            </button>
                        )}
                    </div>
                ) : null}
            </div>
            <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => onDismiss(item.id)}
                className="press -mr-2 -mt-1 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-subtle hover:bg-ink/5 hover:text-ink"
            >
                <X size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
        </li>
    );
}

/**
 * <Toaster /> — mounted once at the end of <body> in layout.js.
 * At most 3 visible. Mobile: top-centre at 72px (below the nav).
 * Desktop: bottom-right. Neutral/success announce politely, errors assertively.
 */
export function Toaster() {
    const [items, setItems] = useState([]);

    const dismiss = useCallback((id) => {
        setItems((prev) => prev.filter((t) => t.id !== id));
    }, []);

    useEffect(() => {
        window[MOUNTED_KEY] = true;
        const onToast = (event) => {
            const detail = event?.detail;
            if (!detail || !detail.id) return;
            setItems((prev) => [...prev.filter((t) => t.id !== detail.id), detail].slice(-MAX_VISIBLE));
        };
        window.addEventListener(TOAST_EVENT, onToast);
        // Toasts fired before this mounted (e.g. from page effects) were queued.
        const queued = window[QUEUE_KEY] || [];
        window[QUEUE_KEY] = [];
        if (queued.length) queueMicrotask(() => queued.forEach((detail) => onToast({ detail })));
        return () => {
            window[MOUNTED_KEY] = false;
            window.removeEventListener(TOAST_EVENT, onToast);
        };
    }, []);

    const polite = items.filter((t) => t.tone !== 'error');
    const assertive = items.filter((t) => t.tone === 'error');

    return (
        <section
            aria-label="Notifications"
            className="pointer-events-none fixed inset-x-0 top-[72px] z-[90] flex flex-col items-center gap-2 px-4 md:inset-x-auto md:bottom-6 md:right-6 md:top-auto md:w-[380px] md:items-end md:px-0"
        >
            {/* Both live regions stay rendered (never display:none) so screen
                readers already track them when the first toast is inserted. */}
            <ol aria-live="assertive" aria-relevant="additions text" className={cn('flex w-full max-w-[420px] flex-col gap-2', !assertive.length && '-mb-2')}>
                {assertive.map((t) => (
                    <ToastItem key={t.id} item={t} onDismiss={dismiss} />
                ))}
            </ol>
            <ol aria-live="polite" aria-relevant="additions text" className="flex w-full max-w-[420px] flex-col gap-2">
                {polite.map((t) => (
                    <ToastItem key={t.id} item={t} onDismiss={dismiss} />
                ))}
            </ol>
        </section>
    );
}

export default Toaster;
