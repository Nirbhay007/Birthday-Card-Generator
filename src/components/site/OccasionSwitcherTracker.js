'use client';

import { useEffect, useRef } from 'react';
import { track } from '@/lib/track';

/**
 * The only client part of OccasionSwitcher: it listens on the server-rendered
 * block for the disclosure opening (occasion_switch_open, label 'home') and a
 * click on any occasion link (occasion_pick, label = the occasion id). Events
 * carry an occasion id and nothing else.
 */
export default function OccasionSwitcherTracker() {
    const ref = useRef(null);
    useEffect(() => {
        const root = ref.current?.closest('[data-occasion-switcher]');
        if (!root) return undefined;
        const details = root.querySelector('details');
        const onToggle = () => {
            if (details.open) track('occasion_switch_open', { label: 'home' });
        };
        const onClick = (e) => {
            const link = e.target instanceof Element ? e.target.closest('a[data-occasion]') : null;
            if (link) track('occasion_pick', { label: link.dataset.occasion });
        };
        details?.addEventListener('toggle', onToggle);
        root.addEventListener('click', onClick);
        return () => {
            details?.removeEventListener('toggle', onToggle);
            root.removeEventListener('click', onClick);
        };
    }, []);
    return <span ref={ref} hidden />;
}
