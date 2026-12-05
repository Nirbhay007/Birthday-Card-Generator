'use client';

import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useDragControls, useIsPresent, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EASE, SPRING } from '@/lib/motion';
import { useBackToClose } from '@/hooks/useBackToClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useScrollLock } from '@/hooks/useScrollLock';

const DESKTOP_QUERY = '(min-width: 768px)';
const noopSubscribe = () => () => { };

function subscribeDesktop(onChange) {
    const mq = window.matchMedia(DESKTOP_QUERY);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
}
const getDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;

// Open sheets, oldest first: only the top one answers Escape.
const openStack = [];

const OVERLAY = {
    paper: 'rgba(28,25,23,.45)',
    velvet: 'rgba(18,14,12,.72)',
};

const DESKTOP_WIDTH = {
    sm: 'md:max-w-[420px]',
    md: 'md:max-w-[560px]',
    lg: 'md:max-w-[720px]',
    full: 'md:max-w-[1100px]',
};

/**
 * Sheet({ open, onClose, labelledBy, ariaLabel, describedBy, size = 'md'|'sm'|'lg'|'full',
 *         tone = 'paper'|'velvet', dismissible = true, initialFocusRef, closeLabel = 'Close',
 *         hideClose = false, backToClose = false, footer, className, children })
 *
 * Below 768px: a bottom sheet (max 92dvh, drag handle, drag down to dismiss).
 * From 768px: a centred dialog. Portalled to <body> at z-index 70 and mounted
 * only while open. role="dialog" + aria-modal, Escape to close, focus trap,
 * scroll lock, focus returns to the trigger. Exactly one X button, named
 * `closeLabel` (unless hideClose). `dismissible={false}` disables the overlay
 * click, Escape and drag (the X still calls onClose; hide it with hideClose).
 * Reduced motion: opacity only over 120ms, no drag.
 * `backToClose` (true, or a string naming the history entry) makes the phone's
 * back gesture close the sheet instead of leaving the page (useBackToClose).
 * Opt-in, and ignored while `dismissible` is false.
 */
export default function Sheet(props) {
    const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
    if (!isClient) return null;
    return createPortal(
        <AnimatePresence>{props.open ? <SheetLayer key="bgen-sheet" {...props} /> : null}</AnimatePresence>,
        document.body,
    );
}

function SheetLayer({
    onClose,
    labelledBy,
    ariaLabel,
    describedBy,
    size = 'md',
    tone = 'paper',
    dismissible = true,
    initialFocusRef,
    closeLabel = 'Close',
    hideClose = false,
    backToClose = false,
    footer,
    className,
    children,
}) {
    const isPresent = useIsPresent();
    const reduce = useReducedMotion();
    const desktop = useSyncExternalStore(subscribeDesktop, getDesktop, () => false);
    const panelRef = useRef(null);
    const dragControls = useDragControls();
    const id = useId();
    const velvet = tone === 'velvet';
    const full = size === 'full';

    const latest = useRef({ onClose, dismissible });
    useEffect(() => {
        latest.current = { onClose, dismissible };
    });

    useScrollLock(isPresent);
    useFocusTrap(panelRef, isPresent, { initialFocusRef: initialFocusRef || panelRef, returnFocus: true });
    useBackToClose(
        isPresent && !!backToClose && dismissible,
        () => latest.current.onClose?.(),
        typeof backToClose === 'string' ? backToClose : 'sheet',
    );

    useEffect(() => {
        if (!isPresent) return undefined;
        openStack.push(id);
        const onKeyDown = (event) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (openStack[openStack.length - 1] !== id) return;
            if (!latest.current.dismissible) return;
            event.preventDefault();
            event.stopPropagation();
            latest.current.onClose?.();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
            const at = openStack.lastIndexOf(id);
            if (at !== -1) openStack.splice(at, 1);
        };
    }, [isPresent, id]);

    const close = () => latest.current.onClose?.();
    const canDrag = !desktop && !reduce && dismissible;

    const fade = reduce ? 0.12 : 0.24;
    const overlayMotion = {
        initial: { opacity: 0 },
        animate: { opacity: 1, transition: { duration: fade, ease: EASE.out } },
        exit: { opacity: 0, transition: { duration: fade, ease: EASE.in } },
    };

    let panelMotion;
    if (reduce) {
        panelMotion = {
            initial: { opacity: 0 },
            animate: { opacity: 1, transition: { duration: 0.12 } },
            exit: { opacity: 0, transition: { duration: 0.12 } },
        };
    } else if (desktop) {
        panelMotion = {
            initial: { opacity: 0, scale: 0.98 },
            animate: { opacity: 1, scale: 1, transition: { duration: 0.24, ease: EASE.out } },
            exit: { opacity: 0, scale: 0.98, transition: { duration: 0.16, ease: EASE.in } },
        };
    } else {
        panelMotion = {
            initial: { y: '100%' },
            animate: { y: 0, transition: SPRING.sheet },
            exit: { y: '100%', transition: { duration: 0.24, ease: EASE.in } },
        };
    }

    const dragProps = canDrag
        ? {
            drag: 'y',
            dragControls,
            dragListener: false,
            dragConstraints: { top: 0, bottom: 0 },
            dragElastic: { top: 0, bottom: 1 },
            dragMomentum: false,
            onDragEnd: (_event, info) => {
                if (info.offset.y > 120 || info.velocity.y > 600) close();
            },
        }
        : {};

    const safeBottom = 'pb-[max(16px,env(safe-area-inset-bottom))]';

    return (
        <div className="fixed inset-0 z-[70]" data-sheet-tone={tone}>
            <motion.div
                aria-hidden="true"
                className="absolute inset-0"
                style={{ backgroundColor: OVERLAY[tone] || OVERLAY.paper }}
                onClick={dismissible ? close : undefined}
                {...overlayMotion}
            />
            <div className="pointer-events-none absolute inset-0 flex items-end justify-center md:items-center md:p-6">
                <motion.div
                    ref={panelRef}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby={labelledBy || undefined}
                    aria-label={labelledBy ? undefined : ariaLabel}
                    aria-describedby={describedBy || undefined}
                    tabIndex={-1}
                    data-sheet=""
                    className={cn(
                        'pointer-events-auto relative flex w-full flex-col overflow-hidden outline-none focus-visible:outline-0',
                        full
                            ? 'h-[100dvh] max-h-[100dvh] md:h-full md:max-h-full md:rounded-sheet'
                            : 'max-h-[92dvh] rounded-t-sheet md:max-h-[88dvh] md:rounded-sheet',
                        DESKTOP_WIDTH[size] || DESKTOP_WIDTH.md,
                        velvet
                            ? 'room-velvet border border-b-0 border-velvet-line md:border-b'
                            : 'bg-paper text-ink shadow-sheet',
                        className,
                    )}
                    {...panelMotion}
                    {...dragProps}
                >
                    {!desktop ? (
                        <div
                            className={cn('flex h-7 shrink-0 items-center justify-center', canDrag && 'cursor-grab touch-none active:cursor-grabbing')}
                            onPointerDown={canDrag ? (event) => dragControls.start(event) : undefined}
                            data-sheet-handle=""
                            aria-hidden="true"
                        >
                            <span className={cn('h-1 w-10 rounded-full', velvet ? 'bg-velvet-ink/25' : 'bg-ink/15')} />
                        </div>
                    ) : null}

                    {!hideClose ? (
                        <button
                            type="button"
                            onClick={close}
                            aria-label={closeLabel}
                            className={cn(
                                'press absolute right-2 top-2 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full md:right-3 md:top-3',
                                velvet ? 'text-velvet-muted hover:bg-velvet-ink/10 hover:text-velvet-ink' : 'text-muted hover:bg-ink/5 hover:text-ink',
                            )}
                        >
                            <X size={20} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                    ) : null}

                    <div
                        className={cn(
                            'min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 md:px-7',
                            desktop ? 'pt-7' : 'pt-1',
                            footer ? 'pb-4' : safeBottom,
                        )}
                    >
                        {children}
                    </div>

                    {footer ? (
                        <div
                            className={cn(
                                'shrink-0 border-t px-5 pt-3 md:px-7',
                                safeBottom,
                                velvet ? 'border-velvet-line' : 'border-line bg-paper',
                            )}
                        >
                            {footer}
                        </div>
                    ) : null}
                </motion.div>
            </div>
        </div>
    );
}

export { Sheet };
