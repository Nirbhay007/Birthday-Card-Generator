'use client';

import { cn } from '@/lib/utils';
import { usePrice } from '@/hooks/usePrice';
import { songAddonNote } from '@/lib/pricing';

/**
 * SongAddonNote({ className }): the "Add-on: Their song" line from pricing.js
 * (songAddonNote), priced in the buyer's region like every Price on the page:
 * INR in the server HTML, then the saved or detected region after mount.
 * It sits beside the plan matrix, never in it: the song is not part of a plan.
 */
export default function SongAddonNote({ className }) {
    const { region } = usePrice();
    const note = songAddonNote(region);
    return (
        <p className={cn('text-[15px] leading-relaxed', className)}>
            <span className="font-semibold">{note.title}.</span> {note.line}
        </p>
    );
}

export { SongAddonNote };
