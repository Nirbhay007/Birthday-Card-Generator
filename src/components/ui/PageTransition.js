import * as React from 'react';

const VT = React.ViewTransition;

/**
 * PageTransition({ children })
 *
 * Crossfade-only route transition (contracts §11: view-transition CSS for the
 * `bg-page` class lives in globals.css and is disabled under reduced motion).
 * Hook-free and server-compatible. When React's ViewTransition is not
 * available it renders the children unchanged.
 */
export default function PageTransition({ children }) {
    if (!VT) return children;
    return <VT default="bg-page">{children}</VT>;
}

export { PageTransition };
