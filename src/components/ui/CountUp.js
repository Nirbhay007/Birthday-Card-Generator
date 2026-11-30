'use client';

import { useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { prefersReducedMotion } from '@/lib/reducedMotion';

// Deterministic Indian digit grouping (1,23,456) so server and client HTML
// always match, whatever ICU data the runtime ships with.
function defaultFormat(n) {
    const v = Math.round(Math.abs(Number(n) || 0));
    const s = String(v);
    const sign = Number(n) < 0 && v !== 0 ? '-' : '';
    if (s.length <= 3) return sign + s;
    const head = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    return `${sign}${head},${s.slice(-3)}`;
}

// Closed-form approximation of --ease-out (cubic-bezier(0.16,1,0.3,1), an expo-out).
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/**
 * CountUp({ to, durationMs = 1200, format, className })
 *
 * Counts from 0 to `to` once, when it first scrolls into view. The number is
 * written straight to the DOM from requestAnimationFrame (no React render per
 * frame). Server HTML and reduced motion show the final value immediately, and
 * screen readers always get the final value.
 * `format` is a function, so render CountUp from a client component.
 */
export default function CountUp({ to, durationMs = 1200, format = defaultFormat, className }) {
    const ref = useRef(null);
    const fmt = useRef(format);
    useEffect(() => {
        fmt.current = format;
    });

    const target = Number(to) || 0;

    useEffect(() => {
        const node = ref.current;
        if (!node) return undefined;
        const show = (n) => {
            node.textContent = fmt.current(n);
        };
        if (prefersReducedMotion() || typeof window.IntersectionObserver !== 'function') {
            show(target);
            return undefined;
        }

        // Off-screen at mount: start from 0 now, while nobody can see the swap.
        const rect = node.getBoundingClientRect();
        const offscreen = rect.top >= window.innerHeight || rect.bottom <= 0;
        if (offscreen) show(0);

        let raf = 0;
        const run = () => {
            const t0 = performance.now();
            const tick = (now) => {
                const p = Math.min(1, (now - t0) / Math.max(1, durationMs));
                show(target * easeOutExpo(p));
                if (p < 1) raf = requestAnimationFrame(tick);
            };
            raf = requestAnimationFrame(tick);
        };

        const observer = new IntersectionObserver(
            (entries) => {
                if (!entries.some((e) => e.isIntersecting)) return;
                observer.disconnect();
                if (!offscreen) show(0);
                run();
            },
            { threshold: 0.4 },
        );
        observer.observe(node);
        return () => {
            observer.disconnect();
            cancelAnimationFrame(raf);
        };
    }, [target, durationMs]);

    return (
        <span className={cn('tabular-nums', className)}>
            <span ref={ref} aria-hidden="true">
                {format(target)}
            </span>
            <span className="sr-only">{format(target)}</span>
        </span>
    );
}

export { CountUp };
