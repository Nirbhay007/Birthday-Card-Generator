'use client';

import { useEffect, useRef } from 'react';

/**
 * Candle-glow cursor aura that trails the pointer. Fine pointers only (it is
 * never mounted into the paint path on touch), off under reduced motion and
 * on the low device tier. Transform-only, eased with a rAF lerp.
 */
export default function CursorGlow() {
    const ref = useRef(null);

    useEffect(() => {
        const el = ref.current;
        if (!el) return undefined;
        if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return undefined;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
        if (document.documentElement?.dataset?.tier === 'low') return undefined;
        let tx = window.innerWidth / 2;
        let ty = window.innerHeight / 3;
        let x = tx;
        let y = ty;
        let raf = 0;
        const tick = () => {
            x += (tx - x) * 0.14;
            y += (ty - y) * 0.14;
            el.style.transform = `translate3d(${(x - 144).toFixed(1)}px, ${(y - 144).toFixed(1)}px, 0)`;
            raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.5 ? requestAnimationFrame(tick) : 0;
        };
        const move = (e) => {
            tx = e.clientX;
            ty = e.clientY;
            el.style.opacity = '1';
            if (!raf) raf = requestAnimationFrame(tick);
        };
        window.addEventListener('mousemove', move, { passive: true });
        return () => {
            if (raf) cancelAnimationFrame(raf);
            window.removeEventListener('mousemove', move);
        };
    }, []);

    return (
        <div
            ref={ref}
            aria-hidden="true"
            className="pointer-events-none fixed left-0 top-0 z-[5] hidden h-72 w-72 rounded-full opacity-0 transition-opacity duration-500 fine:block"
            style={{ background: 'radial-gradient(circle, rgba(255,178,62,0.10) 0%, rgba(255,178,62,0.04) 45%, transparent 70%)' }}
        />
    );
}
