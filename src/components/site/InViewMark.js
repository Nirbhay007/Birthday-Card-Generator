'use client';

import { useEffect, useRef } from 'react';
import { track } from '@/lib/track';

const VIEW_ONCE_PREFIX = 'bgen-viewonce:';

/** Fire a view-type event at most once per session (contracts §18). */
export function trackViewOnce(event, extra) {
    if (!event || typeof window === 'undefined') return;
    const key = VIEW_ONCE_PREFIX + event;
    try {
        if (window.sessionStorage.getItem(key)) return;
        window.sessionStorage.setItem(key, '1');
    } catch { }
    track(event, extra);
}

const THRESHOLDS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];

/**
 * InViewMark({ as = 'div', threshold = 0.25, once = true, rootMargin, event, eventPath, mark = true, className, children, ...rest })
 *
 * A tiny client island that marks its element with data-inview="true" once
 * it is visible enough, so pure CSS can play a one-time moment (the
 * .gold-ignite ring, bento micro-demos, the final-CTA bow). Optionally fires
 * a view-type analytics `event` once per session at the same moment.
 *
 * "Visible enough" = intersectionRatio >= threshold, OR the element covers at
 * least `threshold` of the viewport height. The second rule matters for tall
 * sections (the pricing room is taller than a phone screen, so 40% of it can
 * never be on screen at once).
 *
 * Server HTML carries data-inview="false" so CSS can hold the "before" frame;
 * reduced-motion CSS shows the final frame regardless.
 *
 * mark={false}: only fire `event`, never set data-inview. Use it on a wrapper
 * whose descendants have their own moment (CSS matches ANY [data-inview]
 * ancestor, so an outer mark would trigger the inner moment too early).
 */
export default function InViewMark({
    as = 'div',
    threshold = 0.25,
    once = true,
    rootMargin = '0px',
    event,
    eventPath,
    mark: markAttr = true,
    className,
    children,
    ...rest
}) {
    const ref = useRef(null);

    useEffect(() => {
        const node = ref.current;
        if (!node) return undefined;
        const mark = (on) => {
            if (markAttr) node.dataset.inview = on ? 'true' : 'false';
        };
        if (typeof window.IntersectionObserver !== 'function') {
            mark(true);
            if (event) trackViewOnce(event, eventPath ? { path: eventPath } : undefined);
            return undefined;
        }
        let fired = false;
        const observer = new IntersectionObserver(
            (entries) => {
                const entry = entries[entries.length - 1];
                if (!entry) return;
                const vh = entry.rootBounds?.height || window.innerHeight || 1;
                const visible = entry.isIntersecting && (
                    entry.intersectionRatio >= threshold
                    || entry.intersectionRect.height >= threshold * vh
                );
                if (visible) {
                    mark(true);
                    if (event && !fired) {
                        fired = true;
                        trackViewOnce(event, eventPath ? { path: eventPath } : undefined);
                    }
                    if (once) observer.disconnect();
                } else if (!once && !entry.isIntersecting) {
                    mark(false);
                }
            },
            { threshold: THRESHOLDS, rootMargin },
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [threshold, once, rootMargin, event, eventPath, markAttr]);

    const Tag = as;
    return (
        <Tag ref={ref} data-inview={markAttr ? 'false' : undefined} className={className} {...rest}>
            {children}
        </Tag>
    );
}

export { InViewMark };
