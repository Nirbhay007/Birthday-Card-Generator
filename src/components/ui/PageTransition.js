import * as React from 'react';

const VT = React.ViewTransition;

/**
 * PageTransition({ children })
 *
 * Crossfade-only route transition (contracts §11: view-transition CSS for the
 * `bg-page` class lives in globals.css and is disabled under reduced motion).
 * Hook-free and server-compatible. When React's ViewTransition is not
 * available it renders the children unchanged.
 *
 * Only route enter/exit animate. `default="none"` keeps Suspense reveals and
 * other in-page transitions (the lazy generator island, router.refresh) from
 * snapshotting the whole page: that ate taps for ~300ms on load and threw an
 * uncaught InvalidStateError whenever the tab was in the background.
 */
export default function PageTransition({ children }) {
    if (!VT) return children;
    return (
        <VT enter="bg-page" exit="bg-page" default="none">
            {children}
        </VT>
    );
}

export { PageTransition };
