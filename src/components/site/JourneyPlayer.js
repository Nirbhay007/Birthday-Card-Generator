'use client';

import { useEffect, useState } from 'react';
import styles from '@/app/page.module.css';

/**
 * JourneyPlayer({ listId, count }): the client half of JourneyPin.
 *
 * Marks only the top-most scene that is >= 60% in view as playing
 * (li[data-playing]); in the md+ sticky stack a later scene covers the
 * earlier ones, which still count as "visible" to IntersectionObserver.
 * Renders the phone carousel's progress dots (CSS hides them elsewhere).
 */
export default function JourneyPlayer({ listId, count }) {
    const [active, setActive] = useState(0);

    useEffect(() => {
        const list = document.getElementById(listId);
        if (!list) return undefined;
        const slides = Array.from(list.children);
        if (typeof IntersectionObserver !== 'function') {
            slides.forEach((s) => { s.dataset.playing = 'true'; });
            return undefined;
        }
        const inView = new Set();
        const io = new IntersectionObserver(
            (entries) => {
                for (const e of entries) {
                    const i = slides.indexOf(e.target);
                    if (i < 0) continue;
                    if (e.isIntersecting && e.intersectionRatio >= 0.6) inView.add(i);
                    else inView.delete(i);
                }
                const top = inView.size ? Math.max(...inView) : -1;
                slides.forEach((s, i) => { s.dataset.playing = i === top ? 'true' : 'false'; });
                if (top >= 0) setActive(top);
            },
            { threshold: [0, 0.6, 1] },
        );
        slides.forEach((s) => io.observe(s));
        return () => io.disconnect();
    }, [listId]);

    return (
        <div className={styles.journeyDots} aria-hidden="true">
            {Array.from({ length: count }, (_, i) => (
                <span key={i} className={styles.journeyDot} data-on={i === active ? 'true' : 'false'} />
            ))}
        </div>
    );
}
