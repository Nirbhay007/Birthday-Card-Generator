import { useEffect, useRef } from 'react';

const FOCUSABLE = [
    'a[href]',
    'area[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    'iframe',
    'audio[controls]',
    'video[controls]',
    '[contenteditable]:not([contenteditable="false"])',
    '[tabindex]:not([tabindex="-1"])',
].join(',');

// Safari does not focus buttons on click, so document.activeElement is often
// <body> when a sheet opens. Remember the last pressed control as a fallback
// return-focus target.
let lastPressed = null;
if (typeof document !== 'undefined') {
    document.addEventListener(
        'pointerdown',
        (event) => {
            const t = event.target;
            lastPressed = t && typeof t.closest === 'function' ? t.closest(FOCUSABLE) : null;
        },
        true,
    );
}

export function getFocusable(root) {
    if (!root) return [];
    return Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => {
        if (el.hasAttribute('inert') || el.closest('[inert]')) return false;
        if (el.getAttribute('aria-hidden') === 'true') return false;
        // Skip elements that are not rendered (display:none ancestors).
        return el.getClientRects().length > 0;
    });
}

/**
 * useFocusTrap(ref, active, { initialFocusRef, returnFocus = true })
 *
 * While `active`: moves focus into `ref` (initialFocusRef, else the first
 * focusable, else the container itself), keeps Tab / Shift+Tab cycling inside,
 * and on deactivation returns focus to whatever had it before (the trigger).
 *
 * Deliberately Tab-only (no focusin stealing): Razorpay's checkout iframe
 * opens outside our sheets and must be able to take focus.
 */
export function useFocusTrap(ref, active, { initialFocusRef, returnFocus = true } = {}) {
    const optionsRef = useRef({ initialFocusRef, returnFocus });

    useEffect(() => {
        optionsRef.current = { initialFocusRef, returnFocus };
    });

    useEffect(() => {
        if (!active || typeof document === 'undefined') return undefined;
        const container = ref?.current;
        if (!container) return undefined;

        const active0 = document.activeElement;
        const previous = active0 && active0 !== document.body && !container.contains(active0)
            ? active0
            : (lastPressed && !container.contains(lastPressed) ? lastPressed : active0);
        const focusInitial = () => {
            if (container.contains(document.activeElement)) return;
            const preferred = optionsRef.current.initialFocusRef?.current;
            const target = preferred || getFocusable(container)[0] || container;
            if (target === container && !container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1');
            try {
                target.focus({ preventScroll: true });
            } catch {
                target.focus();
            }
        };
        const raf = window.requestAnimationFrame(focusInitial);

        const onKeyDown = (event) => {
            if (event.key !== 'Tab' || event.defaultPrevented) return;
            const items = getFocusable(container);
            if (items.length === 0) {
                event.preventDefault();
                container.focus();
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            const activeEl = document.activeElement;
            const inside = container.contains(activeEl);
            if (event.shiftKey && (activeEl === first || activeEl === container || !inside)) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && (activeEl === last || !inside)) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', onKeyDown, true);

        return () => {
            window.cancelAnimationFrame(raf);
            document.removeEventListener('keydown', onKeyDown, true);
            if (optionsRef.current.returnFocus && previous && typeof previous.focus === 'function' && previous.isConnected) {
                try {
                    previous.focus({ preventScroll: true });
                } catch {
                    previous.focus();
                }
            }
        };
    }, [active, ref]);
}

export default useFocusTrap;
