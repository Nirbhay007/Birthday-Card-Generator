'use client';

import React, { useEffect, useRef, useState } from 'react';
import { getHumanDedication, getRelationship } from './relationships';
import { Monogram, WaxSeal } from './SealGateStatic';

/**
 * The hero portrait: their photo in a velvet frame with a gold hairline, the
 * giver's dedication underneath. No photo (or a broken one) shows their
 * initials as a monogram, never a stock face.
 *
 * The 3D tilt is fine-pointer only and transform-only (rAF, no library);
 * touch devices get a still, crisp frame.
 */
export default function StarlightMemoryPortrait({
    to = 'Someone Special',
    rel = '',
    photoUrl = null,
    locked = false,
    customDedication = null,
    className = '',
}) {
    const frameRef = useRef(null);
    const [broken, setBroken] = useState(false);
    const [prevUrl, setPrevUrl] = useState(photoUrl);
    if (prevUrl !== photoUrl) {
        setPrevUrl(photoUrl);
        setBroken(false);
    }
    const dedication = customDedication || getHumanDedication(rel);
    const relLabel = rel ? getRelationship(rel)?.label || String(rel) : '';
    const showPhoto = !!photoUrl && !broken;

    useEffect(() => {
        const frame = frameRef.current;
        const host = frame?.parentElement;
        if (!frame || !host) return undefined;
        if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return undefined;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
        let raf = 0;
        frame.style.transition = 'transform 500ms cubic-bezier(0.16, 1, 0.3, 1)';
        const move = (e) => {
            if (raf) return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                const r = frame.getBoundingClientRect();
                const rx = -((e.clientY - r.top - r.height / 2) / (r.height / 2)) * 7;
                const ry = ((e.clientX - r.left - r.width / 2) / (r.width / 2)) * 7;
                frame.style.transform = `perspective(950px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
            });
        };
        const leave = () => {
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
            frame.style.transform = '';
        };
        host.addEventListener('pointermove', move);
        host.addEventListener('pointerleave', leave);
        return () => {
            leave();
            host.removeEventListener('pointermove', move);
            host.removeEventListener('pointerleave', leave);
        };
    }, []);

    return (
        <div className={`relative mx-auto w-full max-w-[232px] select-none sm:max-w-[300px] ${className}`}>
            <figure
                ref={frameRef}
                className="relative overflow-hidden rounded-[1.75rem] border border-[color:var(--prm-line-strong)] bg-[color:var(--prm-bg1)] p-3 shadow-[0_40px_80px_-36px_rgba(0,0,0,0.9)]"
            >
                <div className="relative aspect-[4/4.3] overflow-hidden rounded-[1.25rem] bg-[color:var(--prm-bg2)]">
                    {showPhoto ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={photoUrl}
                            alt={`A memory with ${to}`}
                            onError={() => setBroken(true)}
                            decoding="async"
                            className={`h-full w-full object-cover ${locked ? 'brightness-90' : ''}`}
                        />
                    ) : (
                        <Monogram name={to} className="rounded-[1.25rem]" />
                    )}
                    <span className="absolute bottom-2.5 right-2.5 h-11 w-11" aria-hidden="true">
                        <WaxSeal className="h-full w-full drop-shadow-[0_6px_10px_rgba(0,0,0,0.5)]" />
                    </span>
                </div>
                <figcaption className="px-1 pb-1 pt-4 text-center">
                    <p className="prm-serif text-[15px] italic leading-snug text-[color:var(--prm-ink)] sm:text-base">
                        &ldquo;{dedication}&rdquo;
                    </p>
                    <p className="mt-2 text-xs font-medium uppercase tracking-[0.14em] text-[color:var(--prm-muted)]">
                        For {to}
                        {relLabel ? ` · ${relLabel}` : ''}
                    </p>
                </figcaption>
            </figure>
        </div>
    );
}
