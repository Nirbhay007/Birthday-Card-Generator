'use client';

import { useEffect, useRef } from 'react';

/**
 * Kinetic ribbon between chapters: a slow CSS marquee (transform only).
 * The loop pauses whenever the ribbon is off screen ([data-offscreen]) and
 * is static under reduced motion. Screen readers get the words once.
 */
function Strip({ row, hidden }) {
    return (
        <div className="flex shrink-0 items-center" aria-hidden={hidden || undefined}>
            {row.map((w, i) => (
                <span key={i} className="flex shrink-0 items-center">
                    <span className="prm-serif whitespace-nowrap px-6 text-[clamp(1.75rem,6vw,3.5rem)] font-semibold italic leading-none tracking-tight text-[color:var(--prm-ink)] opacity-90">
                        {w}
                    </span>
                    <span className="prm-accent text-[clamp(1rem,3vw,1.5rem)] leading-none" aria-hidden="true">✦</span>
                </span>
            ))}
        </div>
    );
}

export default function Marquee({ items = [], className = '' }) {
    const rootRef = useRef(null);
    const row = items.length ? items : ['With love'];

    useEffect(() => {
        const el = rootRef.current;
        if (!el || typeof IntersectionObserver !== 'function') return undefined;
        el.setAttribute('data-offscreen', '');
        const io = new IntersectionObserver(([entry]) => {
            if (entry?.isIntersecting) el.removeAttribute('data-offscreen');
            else el.setAttribute('data-offscreen', '');
        });
        io.observe(el);
        return () => io.disconnect();
    }, []);

    return (
        <div ref={rootRef} className={`relative select-none overflow-hidden border-y border-[color:var(--prm-line)] py-5 sm:py-7 ${className}`}>
            <p className="sr-only">{row.join(', ')}</p>
            <div className="prm-marquee-track" aria-hidden="true">
                <Strip row={row} hidden />
                <Strip row={row} hidden />
            </div>
        </div>
    );
}
