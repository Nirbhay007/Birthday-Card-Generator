'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { PREFILL_EVENT } from '@/lib/prefill';
import GeneratorSkeleton from './GeneratorSkeleton';

// The generator (and framer-motion with it) is a lazy chunk: it never ships
// in the homepage's first-load JS.
const BirthdayGeneratorContainer = dynamic(() => import('@/components/BirthdayGeneratorContainer'), {
    ssr: false,
    loading: () => <GeneratorSkeleton />,
});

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
 * CreateIsland: mounts the generator inside #create.
 *
 * Server HTML (and the first client render) is the GeneratorSkeleton, which
 * matches the generator's geometry. The chunk starts loading on the first of:
 * a create deep link (#create, ?wish, ?remix, ?plan, ?theme…), a prefill from
 * a marketing CTA, #create coming within ~1.5 screens, or browser idle time.
 */
export default function CreateIsland() {
    const [load, setLoad] = useState(false);

    useEffect(() => {
        if (load) return undefined;
        const go = () => setLoad(true);
        const cleanups = [];

        if (arrivedForCreate()) {
            const t = window.setTimeout(go, 0);
            return () => window.clearTimeout(t);
        }

        window.addEventListener(PREFILL_EVENT, go);
        window.addEventListener('hashchange', go);
        cleanups.push(() => {
            window.removeEventListener(PREFILL_EVENT, go);
            window.removeEventListener('hashchange', go);
        });

        const target = document.getElementById('create');
        if (target && typeof IntersectionObserver === 'function') {
            const io = new IntersectionObserver((entries) => {
                if (entries.some((e) => e.isIntersecting)) go();
            }, { rootMargin: '150% 0px 150% 0px' });
            io.observe(target);
            cleanups.push(() => io.disconnect());
        }

        if (typeof window.requestIdleCallback === 'function') {
            const id = window.requestIdleCallback(go, { timeout: 2500 });
            cleanups.push(() => window.cancelIdleCallback?.(id));
        } else {
            const t = window.setTimeout(go, 1800);
            cleanups.push(() => window.clearTimeout(t));
        }

        return () => cleanups.forEach((fn) => fn());
    }, [load]);

    return load ? <BirthdayGeneratorContainer /> : <GeneratorSkeleton />;
}

export { CreateIsland };
