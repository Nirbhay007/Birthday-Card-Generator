'use client';

import { useEffect, useRef } from 'react';

/**
 * Scroll-reveal wrapper: an IntersectionObserver adds .is-visible once and
 * premium.css does the rest (opacity + a 20px rise, 560ms expo-out).
 *
 * Rules (DESIGN.md §7):
 * - Decorative text and media only. Never wrap a control in a Reveal: nothing
 *   interactive starts hidden.
 * - Reduced motion: visible immediately (CSS also forces it).
 * - /premium renders client-only, so the hidden start state is set in the
 *   first render (no flash of visible-then-hidden content).
 */
export default function Reveal({ as: Tag = 'div', delay = 0, className = '', style, children, ...rest }) {
    const ref = useRef(null);

    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        const show = () => el.classList.add('is-visible');
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || typeof IntersectionObserver !== 'function') {
            show();
            return undefined;
        }
        const io = new IntersectionObserver(
            (entries) => {
                for (const e of entries) {
                    if (e.isIntersecting) {
                        show();
                        io.disconnect();
                    }
                }
            },
            { threshold: 0.12, rootMargin: '0px 0px -6% 0px' }
        );
        io.observe(el);
        return () => io.disconnect();
    }, []);

    const d = Math.min(Math.max(0, Number(delay) || 0), 360);
    return (
        <Tag
            ref={ref}
            className={`prm-reveal ${className}`.trim()}
            style={d ? { ...style, '--prm-d': `${d}ms` } : style}
            {...rest}
        >
            {children}
        </Tag>
    );
}
