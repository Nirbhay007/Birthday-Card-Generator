'use client';

import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

function subscribe(onChange) {
    const media = window.matchMedia(QUERY);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
}

const read = () => window.matchMedia(QUERY).matches;

/** True while the device asks for reduced motion; follows the setting live. False on the server. */
export default function useReducedMotionFlag() {
    return useSyncExternalStore(subscribe, read, () => false);
}
