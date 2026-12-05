'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useBackToClose } from '@/hooks/useBackToClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useScrollLock } from '@/hooks/useScrollLock';
import './song-player.css';

// Open sheets, oldest first: only the top one answers Escape.
const openStack = [];
let seq = 0;
const noopSubscribe = () => () => { };

/**
 * SongSheet({ open, onClose, labelledBy, ariaLabel, variant = 'sheet'|'full', dismissible = true,
 *             closeLabel = 'Close', backToClose = false, footer, className, children })
 *
 * The song surfaces' dialog, in the Midnight studio palette: a bottom sheet on
 * phones, a centred panel from 768px ('full' fills the screen: the lyric
 * player). It is a small sibling of ui/Sheet (which only has the paper and
 * velvet tones, and pulls in framer-motion that a card page must not load):
 * focus trap, Escape (top sheet only), scroll lock, focus returned to the
 * trigger, optional back-gesture close, role="dialog" aria-modal. Entrances are
 * CSS transitions; under reduced motion they are a 120 ms fade.
 */
export default function SongSheet({
    open,
    onClose,
    labelledBy,
    ariaLabel,
    variant = 'sheet',
    dismissible = true,
    closeLabel = 'Close',
    backToClose = false,
    footer,
    className = '',
    children,
}) {
    const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
    const [mounted, setMounted] = useState(open);
    const [shown, setShown] = useState(false);
    const panelRef = useRef(null);
    // Mount in the same render that opens (derived state); unmount after the exit transition.
    if (open && !mounted) setMounted(true);
    const latest = useRef({ onClose, dismissible });

    useEffect(() => {
        latest.current = { onClose, dismissible };
    });

    useEffect(() => {
        if (open) {
            const raf = window.requestAnimationFrame(() => setShown(true));
            return () => window.cancelAnimationFrame(raf);
        }
        const timer = window.setTimeout(() => {
            setMounted(false);
            setShown(false);
        }, 260);
        return () => window.clearTimeout(timer);
    }, [open]);

    useScrollLock(mounted);
    useFocusTrap(panelRef, mounted && open, { initialFocusRef: panelRef, returnFocus: true });
    useBackToClose(mounted && open && !!backToClose && dismissible, () => latest.current.onClose?.(), 'song');

    useEffect(() => {
        if (!mounted || !open) return undefined;
        seq += 1;
        const mine = seq;
        openStack.push(mine);
        const onKeyDown = (event) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (openStack[openStack.length - 1] !== mine || !latest.current.dismissible) return;
            event.preventDefault();
            event.stopPropagation();
            latest.current.onClose?.();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('keydown', onKeyDown);
            const at = openStack.lastIndexOf(mine);
            if (at !== -1) openStack.splice(at, 1);
        };
    }, [mounted, open]);

    if (!mounted || !isClient) return null;

    return createPortal(
        <div className="sg-root sg-sheet-root" data-open={shown && open ? 'true' : 'false'} data-variant={variant}>
            <div className="sg-sheet-scrim" aria-hidden="true" onClick={dismissible ? () => onClose?.() : undefined} />
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={labelledBy || undefined}
                aria-label={labelledBy ? undefined : ariaLabel}
                tabIndex={-1}
                className={`sg-sheet-panel ${className}`.trim()}
            >
                <button type="button" onClick={() => onClose?.()} aria-label={closeLabel} className="sg-sheet-close">
                    <X size={20} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <div className="sg-sheet-body">{children}</div>
                {footer ? <div className="sg-sheet-footer">{footer}</div> : null}
            </div>
        </div>,
        document.body,
    );
}

export { SongSheet };
