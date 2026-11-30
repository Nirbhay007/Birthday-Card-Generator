'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';

const SEEN_KEY = 'birthdaygen-changelog-seen';

// The dialog (portal, focus trap, scroll lock, changelog copy) is its own
// chunk: it is fetched on hover/press of the trigger and mounted only while
// open, so none of it ships in first-load JS.
const loadDialog = () => import('./WhatsNewDialog');
const WhatsNewDialog = dynamic(loadDialog, { ssr: false });

function whenIdle(fn) {
    if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(fn, { timeout: 4000 });
        return () => window.cancelIdleCallback?.(id);
    }
    const t = window.setTimeout(fn, 1500);
    return () => window.clearTimeout(t);
}

const warm = () => { loadDialog().catch(() => { }); };

/**
 * "What's new" nav entry. Shows an unread dot until the visitor has seen the
 * current CHANGELOG_VERSION (localStorage `birthdaygen-changelog-seen`); the
 * version check imports the changelog lazily on idle. The dialog (Escape to
 * close, focus trap, scroll lock, focus returns to the trigger) is
 * WhatsNewDialog. All buttons are type="button" so this is safe inside <form>.
 */
export default function WhatsNew({ className, showLabel = false }) {
    const [open, setOpen] = useState(false);
    const [unseen, setUnseen] = useState(false);

    useEffect(() => whenIdle(() => {
        import('@/lib/changelog').then((m) => {
            try {
                if (localStorage.getItem(SEEN_KEY) !== m.CHANGELOG_VERSION) setUnseen(true);
            } catch { }
        }).catch(() => { });
    }), []);

    const close = useCallback(() => setOpen(false), []);

    const handleOpen = () => {
        setOpen(true);
        setUnseen(false);
    };

    return (
        <>
            <button
                type="button"
                onClick={handleOpen}
                onPointerEnter={warm}
                onPointerDown={warm}
                onFocus={warm}
                aria-haspopup="dialog"
                aria-label={unseen ? "See what's new in BirthdayGen (new updates)" : "See what's new in BirthdayGen"}
                className={cn(
                    'press relative inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-full px-3 text-sm font-medium text-muted transition-colors duration-160 hover:bg-ink/[0.04] hover:text-ink',
                    className,
                )}
            >
                <Sparkles className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                <span className={showLabel ? '' : 'hidden sm:inline'}>What&apos;s new</span>
                {unseen ? (
                    <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-brand-600 ring-2 ring-paper" aria-hidden="true" />
                ) : null}
            </button>

            {open ? <WhatsNewDialog onClose={close} /> : null}
        </>
    );
}
