'use client';

import Button from '@/components/ui/Button';
import { track } from '@/lib/track';

/**
 * TrackedCta: <Button as="a"> that records `cta_click` with a label on click.
 * For server components (FinalCta) that need a styled, tracked hash link
 * without handing a function across the server/client boundary.
 */
export default function TrackedCta({ label, event = 'cta_click', onClick, ...props }) {
    return (
        <Button
            as="a"
            {...props}
            onClick={(e) => {
                track(event, label ? { label } : undefined);
                if (onClick) onClick(e);
            }}
        />
    );
}
