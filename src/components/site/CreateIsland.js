'use client';

import { lazy, Suspense, useEffect, useState } from 'react';
import { PREFILL_EVENT } from '@/lib/prefill';

// The generator (and framer-motion with it) is a lazy chunk: it never ships
// in the homepage's first-load JS. It is only rendered after mount (`load`
// starts false), so it is never server-rendered.
const BirthdayGeneratorContainer = lazy(() => import('@/components/BirthdayGeneratorContainer'));

/** Deep links that land straight in the generator load it at once. */
function arrivedForCreate() {
    try {
        const { hash, search } = window.location;
        if (hash === '#create') return true;
        const q = new URLSearchParams(search);
        return ['wish', 'remix', 'plan', 'theme', 'from', 'utm_source'].some((k) => q.has(k));
    } catch {
        return false;
    }
}

/**
 * When to warm the generator chunk (~110 KB gz with framer-motion) in idle
 * time after the load event, so it never competes with first paint,
 * hydration or the hero for the first seconds:
 * - capable devices: at the first idle moment after load;
 * - the low device tier (html[data-tier=low]: <=4 cores or <=4 GB) or a
 *   connection slower than 4g: 5s after load, then at idle;
 * - Data Saver or 2g: never (only on intent: hero focus, a CTA, scrolling).
 * Returns the delay in ms, or null for never.
 */
function prefetchDelay() {
    try {
        const c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
        if (c && (c.saveData === true || /(^|-)2g$/.test(c.effectiveType || ''))) return null;
        const slow = document.documentElement.dataset.tier === 'low' || (c && c.effectiveType && c.effectiveType !== '4g');
        return slow ? 5000 : 0;
    } catch {
        return null;
    }
}

/**
 * CreateIsland({ children }): mounts the generator inside #create.
 *
 * `children` is the placeholder, the server-rendered <GeneratorSkeleton/>
 * (passed in by the page, so its markup never ships as client JS). It is the
 * server HTML, the first client render and the Suspense fallback while the
 * chunk downloads; it matches the generator's geometry. The chunk starts
 * loading on the first of:
 * - a create deep link (#create, ?wish, ?remix, ?plan, ?theme…) or #create hash
 * - a prefill from a marketing CTA, or focus on the hero name field
 * - #create coming within 15% of a screen below the fold (a scroll toward it)
 * - browser idle time after the load event (later on slow devices, never
 *   under Data Saver; see prefetchDelay)
 */
export default function CreateIsland({ children }) {
    const [load, setLoad] = useState(false);

    useEffect(() => {
        if (load) return undefined;
        const go = () => setLoad(true);
        const cleanups = [];

        if (arrivedForCreate()) {
            const t = window.setTimeout(go, 0);
            return () => window.clearTimeout(t);
        }

        // Someone typing a name in the hero is on their way to the generator.
        const onFocusIn = (e) => { if (e.target?.id === 'hero-name') go(); };
        window.addEventListener(PREFILL_EVENT, go);
        window.addEventListener('hashchange', go);
        document.addEventListener('focusin', onFocusIn);
        cleanups.push(() => {
            window.removeEventListener(PREFILL_EVENT, go);
            window.removeEventListener('hashchange', go);
            document.removeEventListener('focusin', onFocusIn);
        });

        // #create sits 1–1.6 screens down on every viewport, so the margin
        // must stay small or this fires on load and the "lazy" chunk always
        // ships with the first view.
        const target = document.getElementById('create');
        if (target && typeof IntersectionObserver === 'function') {
            const io = new IntersectionObserver((entries) => {
                if (entries.some((e) => e.isIntersecting)) go();
            }, { rootMargin: '0px 0px 15% 0px' });
            io.observe(target);
            cleanups.push(() => io.disconnect());
        }

        const delay = prefetchDelay();
        if (delay !== null) {
            let idleId = 0;
            let timer = 0;
            const idle = () => {
                if (typeof window.requestIdleCallback === 'function') idleId = window.requestIdleCallback(go, { timeout: 6000 });
                else timer = window.setTimeout(go, 3000);
            };
            const schedule = () => { timer = window.setTimeout(idle, delay); };
            if (document.readyState === 'complete') schedule();
            else window.addEventListener('load', schedule, { once: true });
            cleanups.push(() => {
                window.removeEventListener('load', schedule);
                if (idleId) window.cancelIdleCallback?.(idleId);
                window.clearTimeout(timer);
            });
        }

        return () => cleanups.forEach((fn) => fn());
    }, [load]);

    if (!load) return children;
    return (
        <Suspense fallback={children}>
            <BirthdayGeneratorContainer />
        </Suspense>
    );
}

export { CreateIsland };
