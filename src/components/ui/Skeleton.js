import { cn } from '@/lib/utils';

/**
 * Skeleton({ className })
 *
 * A paper-2 placeholder block. Hook-free and server-compatible. Place it
 * inside a `.skeleton-sheen` container: the container draws ONE sheen across
 * all of its blocks (none under reduced motion).
 */
export default function Skeleton({ className }) {
    return <div aria-hidden="true" className={cn('skeleton', className)} />;
}

export { Skeleton };
