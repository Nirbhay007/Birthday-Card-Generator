'use client';

import dynamic from 'next/dynamic';

/**
 * <ToasterLazy /> — the root layout's <Toaster /> as its own chunk, loaded
 * right after hydration instead of in every page's first-load JS. toast()
 * queues anything fired before it mounts (see toast.js), so nothing is lost.
 */
const ToasterLazy = dynamic(() => import('./toast').then((m) => m.Toaster), { ssr: false });

export default ToasterLazy;
