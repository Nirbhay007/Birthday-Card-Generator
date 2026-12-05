'use client';

import Link from 'next/link';
import { track } from '@/lib/track';

/**
 * A next/link that records a PII-free funnel event on click.
 *
 * Used for the recipient → creator CTA on card pages and for the marketing
 * CTAs (`event="cta_click" eventData={{ label: 'hub_plans' }}`), so the viral
 * loop and the landing → create path are measurable without turning server
 * pages into client components. `plain` renders a bare <a> (same-page hash
 * links keep the browser's own smooth scroll).
 */
export default function TrackedLink({ href, event, eventData, onClick, plain = false, children, ...props }) {
    const handle = (e) => {
        if (event) track(event, eventData);
        if (onClick) onClick(e);
    };
    if (plain) {
        return (
            <a href={href} onClick={handle} {...props}>
                {children}
            </a>
        );
    }
    return (
        <Link href={href} onClick={handle} {...props}>
            {children}
        </Link>
    );
}
