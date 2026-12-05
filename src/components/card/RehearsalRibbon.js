'use client';

import { Eye, Sparkles } from 'lucide-react';

/** Height of the bar itself (the safe area is added on top). BirthdayExperience puts it in --ribbon-h. */
export const RIBBON_HEIGHT = 40;

/**
 * RehearsalRibbon({ variant = 'rehearsal' | 'demo', loading, onExit, href, onLink })
 *
 * The thin gold bar fixed to the top of the screen while the card is not a
 * live card:
 *   rehearsal  'Preview · only you can see this' + Exit. The owner's dress
 *              rehearsal; nothing they do on the card is counted.
 *   demo       'Demo card' + 'Make one like this' (href, default /#create).
 * Owner-only or demo-only, so it is its own lazy chunk: a recipient never
 * downloads it. Exit is a 44px target (the bar is 40px; the button reaches
 * past it).
 */
export default function RehearsalRibbon({ variant = 'rehearsal', loading = false, onExit, href = '/#create', onLink }) {
    const demo = variant === 'demo';
    return (
        <div
            role="note"
            aria-label={demo ? 'Demo card' : 'Preview, only you can see this'}
            className="fixed inset-x-0 top-0 z-[60]"
            style={{ background: '#F2C14E', color: '#1C1917', paddingTop: 'env(safe-area-inset-top)', boxShadow: '0 1px 0 rgba(28,25,23,0.18)' }}
        >
            <div className="mx-auto flex w-full max-w-xl items-center justify-between gap-3 px-3" style={{ height: RIBBON_HEIGHT }}>
                <p className="m-0 flex min-w-0 items-center gap-1.5 text-[13px] font-bold leading-none">
                    {demo ? (
                        <Sparkles size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                    ) : (
                        <Eye size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">
                        {demo ? 'Demo card' : loading ? 'Getting your preview ready…' : 'Preview · only you can see this'}
                    </span>
                </p>
                {demo ? (
                    <a
                        href={href}
                        onClick={onLink}
                        className="relative shrink-0 whitespace-nowrap rounded-full px-3 py-2 text-[13px] font-bold underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1C1917] before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']"
                    >
                        Make one like this
                    </a>
                ) : (
                    <button
                        type="button"
                        onClick={onExit}
                        className="relative shrink-0 rounded-full px-3 py-2 text-[13px] font-bold underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1C1917] before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']"
                    >
                        Exit
                    </button>
                )}
            </div>
        </div>
    );
}
