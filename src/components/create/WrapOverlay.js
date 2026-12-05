'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EASE } from '@/lib/motion';
import { useScrollLock } from '@/hooks/useScrollLock';
import Button from '@/components/ui/Button';

const noopSubscribe = () => () => { };

function copyFor(phase, uploaded, total) {
    if (phase === 'upload' && total > 0) return `Wrapping photo ${Math.min(uploaded + 1, total)} of ${total}`;
    if (phase === 'lights') return 'Writing their name in lights';
    return 'Tying the ribbon';
}

function progressFor(phase, uploaded, total) {
    if (phase === 'lights') return 1;
    if (phase === 'upload' && total > 0) return 0.08 + (uploaded / total) * 0.72;
    return total > 0 ? 0.86 : 0.55;
}

const MAX_NAMES = 3;

// 'None of your 3 photos uploaded.' / 'Didn't upload: a.jpg, b.jpg and 2 more.'
function failedPhotos(error, total) {
    const names = Array.isArray(error?.names) ? error.names.filter((n) => typeof n === 'string' && n.trim()) : [];
    if (names.length) {
        const shown = names.slice(0, MAX_NAMES).map((n) => n.trim());
        const more = names.length - shown.length;
        return `Didn’t upload: ${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`;
    }
    if (total > 0) return total === 1 ? 'Your photo didn’t upload.' : `None of your ${total} photos uploaded.`;
    return '';
}

function GiftMark({ reduce, progress, showRing }) {
    const draw = (delay) => (reduce
        ? { initial: false, animate: { pathLength: 1 } }
        : {
            initial: { pathLength: 0 },
            animate: { pathLength: 1 },
            transition: { duration: 0.9, delay, ease: EASE.out },
        });
    return (
        <svg width="168" height="168" viewBox="0 0 160 160" fill="none" aria-hidden="true" focusable="false">
            {showRing ? (
                <>
                    <circle cx="80" cy="80" r="72" stroke="rgba(28,25,23,.08)" strokeWidth="3" />
                    <circle
                        cx="80"
                        cy="80"
                        r="72"
                        stroke="#C5401A"
                        strokeWidth="3"
                        strokeLinecap="round"
                        pathLength="1"
                        strokeDasharray="1"
                        strokeDashoffset={1 - progress}
                        transform="rotate(-90 80 80)"
                        style={{ transition: reduce ? 'none' : 'stroke-dashoffset 480ms cubic-bezier(0.16,1,0.3,1)' }}
                    />
                </>
            ) : null}
            {/* The gift */}
            <rect x="52" y="80" width="56" height="42" rx="4" fill="#FFFFFF" stroke="#1C1917" strokeWidth="2" />
            <rect x="46" y="66" width="68" height="15" rx="4" fill="#FFFFFF" stroke="#1C1917" strokeWidth="2" />
            {/* The Ribbon: draws over the box, then the bow */}
            <motion.path d="M80 66 V122" stroke="#C5401A" strokeWidth="5" strokeLinecap="round" {...draw(0)} />
            <motion.path
                d="M80 66 C72 52 54 50 58 61 C61 69 73 68 80 66"
                stroke="#C5401A"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                {...draw(0.35)}
            />
            <motion.path
                d="M80 66 C88 52 106 50 102 61 C99 69 87 68 80 66"
                stroke="#C5401A"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                {...draw(0.35)}
            />
        </svg>
    );
}

/**
 * WrapOverlay({ open, phase: 'upload'|'ribbon'|'lights', uploaded, total, name,
 *               error: null | { kind: 'photos'|'create', message, names? }, onRetry, onSkipPhotos, onBack })
 *
 * 'Wrapping your surprise': a full-screen paper overlay (z 60, role=status,
 * aria-live polite) shown while Generate uploads photos and creates the card.
 * The Ribbon strokes on over 900ms inside an upload progress ring; the copy
 * follows the real work. Reduced motion: static art, text and a progress bar.
 * Failures render inline, never a browser dialog, and always offer a way back:
 * 'Try again', 'Create without photos' (photo failures) and 'Back to editing'
 * (also Escape), because the form behind the overlay is inert. A photo failure
 * says how many photos did not go through, and names them when the caller
 * passes error.names (file names).
 */
export default function WrapOverlay({ open, phase = 'ribbon', uploaded = 0, total = 0, name, error, onRetry, onSkipPhotos, onBack }) {
    const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
    const reduce = useReducedMotion();
    const rootRef = useRef(null);
    const retryRef = useRef(null);
    useScrollLock(!!open);

    useEffect(() => {
        if (!open) return;
        const target = error ? retryRef.current : rootRef.current;
        try {
            target?.focus({ preventScroll: true });
        } catch { }
    }, [open, error]);

    if (!isClient || !open) return null;

    const text = copyFor(phase, uploaded, total);
    const progress = progressFor(phase, uploaded, total);
    const who = (name || '').trim();
    const failed = error?.kind === 'photos' ? failedPhotos(error, total) : '';

    return createPortal(
        <div
            ref={rootRef}
            role="status"
            aria-live="polite"
            tabIndex={-1}
            data-wrap-overlay=""
            onKeyDown={(event) => {
                if (error && event.key === 'Escape') {
                    event.preventDefault();
                    onBack?.();
                }
            }}
            className="fixed inset-0 z-[60] flex flex-col items-center justify-center bg-paper px-6 text-center outline-none"
            style={{ backgroundImage: 'var(--grain-paper)', backgroundSize: '128px 128px' }}
        >
            {error ? (
                <div role="alert" className="w-full max-w-sm rounded-card border border-line bg-surface p-6 text-left shadow-lift">
                    <span aria-hidden="true" className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-danger/10 text-danger">
                        <AlertCircle size={20} strokeWidth={1.75} />
                    </span>
                    <p className="mt-4 font-display text-display-m text-ink">
                        {error.kind === 'photos' ? 'We couldn’t upload your photos' : 'We couldn’t create the card'}
                    </p>
                    <p className="mt-2 text-[15px] leading-relaxed text-muted [text-wrap:pretty]">
                        {error.message || 'Please check your connection and try again.'} Your words, look and photos are still here.
                    </p>
                    {failed ? (
                        <p className="mt-2 break-words text-[15px] font-medium leading-relaxed text-ink [text-wrap:pretty]">{failed}</p>
                    ) : null}
                    <div className="mt-6 flex flex-col gap-2">
                        <Button ref={retryRef} variant="primary" size="lg" fullWidth onClick={onRetry}>
                            Try again
                        </Button>
                        {error.kind === 'photos' ? (
                            <Button variant="secondary" size="lg" fullWidth onClick={onSkipPhotos}>
                                Create without photos
                            </Button>
                        ) : null}
                        <Button variant="ghost" size="lg" fullWidth onClick={onBack}>
                            Back to editing
                        </Button>
                    </div>
                </div>
            ) : (
                <>
                    <GiftMark reduce={reduce} progress={progress} showRing={!reduce} />
                    <div className="mt-6 min-h-[84px]">
                        <AnimatePresence mode="wait" initial={false}>
                            <motion.p
                                key={text}
                                initial={reduce ? { opacity: 1 } : { opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0, transition: { duration: reduce ? 0 : 0.32, ease: EASE.out } }}
                                exit={reduce ? { opacity: 1 } : { opacity: 0, y: -6, transition: { duration: 0.16, ease: EASE.in } }}
                                className="font-display text-display-m text-ink [text-wrap:balance]"
                            >
                                {text}
                            </motion.p>
                        </AnimatePresence>
                        <p className="mt-2 text-[15px] text-muted">
                            {who ? `${who}’s surprise is almost ready.` : 'Your surprise is almost ready.'} Keep this tab open.
                        </p>
                    </div>
                    {reduce ? (
                        <div className="mt-4 h-1.5 w-56 overflow-hidden rounded-full bg-ink/10" aria-hidden="true">
                            <div className={cn('h-full origin-left rounded-full bg-brand-600')} style={{ transform: `scaleX(${progress})` }} />
                        </div>
                    ) : null}
                </>
            )}
        </div>,
        document.body,
    );
}

export { WrapOverlay };
