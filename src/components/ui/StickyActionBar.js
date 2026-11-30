'use client';

import { useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';

function subscribeKeyboard(onChange) {
    const vv = window.visualViewport;
    if (!vv) return () => { };
    vv.addEventListener('resize', onChange);
    window.addEventListener('resize', onChange);
    return () => {
        vv.removeEventListener('resize', onChange);
        window.removeEventListener('resize', onChange);
    };
}

// The mobile keyboard is open when the visual viewport shrinks well below the
// layout viewport. Desktop windows never hit this threshold.
function getKeyboardOpen() {
    const vv = window.visualViewport;
    if (!vv) return false;
    return vv.height < window.innerHeight * 0.75;
}

/**
 * StickyActionBar({ children, className, hideOnKeyboard = true, tone = 'paper'|'velvet' })
 *
 * position: sticky; bottom: 0 inside its container (no JS needed to stick),
 * static from `lg`. 72px tall plus the bottom safe area, paper/95 with a top
 * hairline. Hides (and goes inert) while the mobile keyboard is open, so only
 * one bottom bar is ever visible and fields are never covered.
 */
export default function StickyActionBar({ children, className, hideOnKeyboard = true, tone = 'paper' }) {
    const keyboardOpen = useSyncExternalStore(subscribeKeyboard, getKeyboardOpen, () => false);
    const hidden = hideOnKeyboard && keyboardOpen;
    const velvet = tone === 'velvet';

    return (
        <div
            data-sticky-action-bar=""
            data-keyboard-open={hidden ? 'true' : undefined}
            inert={hidden || undefined}
            aria-hidden={hidden || undefined}
            className={cn(
                'sticky bottom-0 z-30 border-t pb-[env(safe-area-inset-bottom)]',
                'transition-[opacity,transform] duration-160 ease-std motion-reduce:transition-none',
                'lg:static lg:border-t-0 lg:bg-transparent lg:pb-0',
                velvet ? 'border-velvet-line bg-velvet/95 text-velvet-ink' : 'border-line bg-paper/95 text-ink',
                hidden && 'pointer-events-none translate-y-full opacity-0',
                className,
            )}
        >
            <div className="flex min-h-[72px] items-center gap-3 px-4 lg:min-h-0 lg:px-0">{children}</div>
        </div>
    );
}

export { StickyActionBar };
