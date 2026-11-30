import { useEffect } from 'react';

/**
 * useScrollLock(active)
 *
 * Locks page scroll while `active` (sheets, dialogs). Reference-counted so
 * nested sheets work, and compensates for the scrollbar width on desktop so
 * the page does not shift sideways when the scrollbar disappears.
 *
 * Only <html> is locked. Hiding <body> overflow as well makes <body> the
 * scroll container, so sticky headers and the create step strip would jump
 * off screen whenever a sheet opened.
 */
let lockCount = 0;
let saved = null;

function lock() {
    lockCount += 1;
    if (lockCount > 1) return;
    const html = document.documentElement;
    const body = document.body;
    const scrollbar = window.innerWidth - html.clientWidth;
    saved = {
        htmlOverflow: html.style.overflow,
        htmlOverscroll: html.style.overscrollBehavior,
        bodyPaddingRight: body.style.paddingRight,
    };
    if (scrollbar > 0) {
        const current = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
        body.style.paddingRight = `${current + scrollbar}px`;
    }
    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'contain';
}

function unlock() {
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount > 0 || !saved) return;
    const html = document.documentElement;
    const body = document.body;
    html.style.overflow = saved.htmlOverflow;
    html.style.overscrollBehavior = saved.htmlOverscroll;
    body.style.paddingRight = saved.bodyPaddingRight;
    saved = null;
}

export function useScrollLock(active) {
    useEffect(() => {
        if (!active || typeof document === 'undefined') return undefined;
        lock();
        return unlock;
    }, [active]);
}

export default useScrollLock;
