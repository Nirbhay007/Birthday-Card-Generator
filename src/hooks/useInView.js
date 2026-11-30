import { useEffect, useState } from 'react';

/**
 * useInView(ref, { once = true, threshold = 0.2, rootMargin = '0px' }) → boolean
 *
 * IntersectionObserver-backed visibility flag. SSR-safe: false on the server
 * and on the first client render. Browsers without IntersectionObserver are
 * treated as "in view" so nothing waits forever.
 */
export function useInView(ref, { once = true, threshold = 0.2, rootMargin = '0px' } = {}) {
    const [inView, setInView] = useState(false);

    useEffect(() => {
        const node = ref?.current;
        if (!node || typeof window === 'undefined') return undefined;

        if (typeof window.IntersectionObserver !== 'function') {
            const raf = window.requestAnimationFrame(() => setInView(true));
            return () => window.cancelAnimationFrame(raf);
        }

        const observer = new window.IntersectionObserver(
            (entries) => {
                const entry = entries[entries.length - 1];
                if (!entry) return;
                if (entry.isIntersecting) {
                    setInView(true);
                    if (once) observer.disconnect();
                } else if (!once) {
                    setInView(false);
                }
            },
            { threshold, rootMargin },
        );
        observer.observe(node);
        return () => observer.disconnect();
    }, [ref, once, threshold, rootMargin]);

    return inView;
}

export default useInView;
