'use client';

import { useEffect, useId, useState } from 'react';
import { PartyPopper } from 'lucide-react';
import { EMOJI } from '../../../../party/protocol.js';

const LABELS = ['party', 'heart', 'laughing', 'celebrate', 'cake', 'clapping', 'fire', 'teary'];

/**
 * The party's reaction button, bottom-right (above the creator's dock): one
 * 52 px round button that opens a small grid of the eight emoji and confetti.
 * Eight 44 px buttons side by side do not fit a 360 px phone, so they share a
 * grid. `muted`: the host muted this person, so the grid stays shut and says
 * why. Escape or the button itself closes it.
 */
export default function PartyEmojiBar({ onEmoji, onConfetti, muted = false, dockH = 0 }) {
    const [open, setOpen] = useState(false);
    const panelId = useId();
    const expanded = open && !muted;

    useEffect(() => {
        if (!expanded) return undefined;
        const onKey = (event) => {
            if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [expanded]);

    return (
        <div
            className="pointer-events-none fixed right-3 z-[46] flex flex-col items-end gap-2"
            style={{ bottom: `calc(${Math.max(0, dockH)}px + max(16px, env(safe-area-inset-bottom)))` }}
        >
            {expanded ? (
                <div id={panelId} role="group" aria-label="Send a reaction to the party" className="bgc-solid pointer-events-auto grid grid-cols-3 gap-1 rounded-3xl p-1.5 shadow-lift">
                    {EMOJI.map((glyph, k) => (
                        <button
                            key={glyph}
                            type="button"
                            onClick={() => onEmoji(k)}
                            aria-label={`Send ${LABELS[k]}`}
                            className="bgc-focus grid h-12 w-12 place-items-center rounded-2xl text-2xl hover:bg-black/5 active:scale-95"
                        >
                            <span aria-hidden="true">{glyph}</span>
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={onConfetti}
                        aria-label="Send confetti"
                        className="bgc-focus bgc-ink grid h-12 w-12 place-items-center rounded-2xl hover:bg-black/5 active:scale-95"
                    >
                        <PartyPopper size={24} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                </div>
            ) : null}
            {open && muted ? (
                <p role="status" className="bgc-solid pointer-events-auto m-0 max-w-[220px] rounded-2xl px-3 py-2 text-xs font-semibold leading-snug shadow-lift">
                    The host has muted reactions for you for now.
                </p>
            ) : null}
            <button
                type="button"
                onClick={() => setOpen((value) => !value)}
                aria-expanded={expanded}
                aria-controls={expanded ? panelId : undefined}
                aria-label="Send a reaction"
                className="bgc-solid bgc-focus pointer-events-auto grid h-[52px] w-[52px] place-items-center rounded-full text-2xl shadow-lift active:scale-95"
            >
                <span aria-hidden="true">🎉</span>
            </button>
        </div>
    );
}
