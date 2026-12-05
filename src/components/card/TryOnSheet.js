'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Crown, RotateCcw, X } from 'lucide-react';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { Price } from '@/components/ui/Price';
import { CARD_LOOKS, LOOK_GROUPS } from '@/lib/cardLooks';
import { FREE_THEMES, FREE_TRACKS } from '@/lib/entitlements';
import { ALL_TRACKS } from '@/lib/music';

// Every song worth trying: the classic and the paid ones (not 'No Music').
const SONGS = ALL_TRACKS.filter((t) => t.id !== 'off');

const GOLD = '#F2C14E';

function Chip({ selected, current, onClick, children, label }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={selected}
            aria-label={label}
            className="bgc-btn bgc-chip bgc-focus shrink-0 snap-start gap-2 whitespace-nowrap px-3.5 text-sm"
            style={selected ? { borderColor: GOLD, boxShadow: `0 0 0 2px ${GOLD}` } : undefined}
        >
            {children}
            {current && !selected ? <span className="bgc-muted text-xs font-normal">now</span> : null}
        </button>
    );
}

/**
 * TryOnSheet({ name, shownTheme, shownMusic, trial, onTry, onReset, onKeep, onClose, busy, onHeight })
 *
 * "Try it on your card" for a free-plan owner: a bottom tray (not a modal,
 * the card stays visible above it) with every look and song as a horizontal
 * chip. Tapping one repaints the REAL card behind it (BirthdayExperience
 * holds the trial and paints it) and nothing is saved. The sticky bar keeps
 * it: a VIP look or song saves with the existing PATCH and opens VIP
 * checkout ('Keep this look · <VIP price>'); free picks only save.
 *   shownTheme / shownMusic  what the card shows right now (marked 'now')
 *   trial   { theme?, music? } | null, the picks so far
 *   onTry({ theme } | { music })   a chip was tapped
 *   onReset()   back to the saved look and song, the tray stays
 *   onKeep({ pay })   pay is true when a VIP look or song is picked
 *   onClose()   closes the tray, which also puts the card back
 *   onHeight(px)   the tray's height, so the page reserves the room
 */
export default function TryOnSheet({ name = 'them', shownTheme, shownMusic, trial, onTry, onReset, onKeep, onClose, busy = false, onHeight }) {
    const [tab, setTab] = useState('looks');
    const rootRef = useRef(null);
    const heightRef = useRef(onHeight);
    useEffect(() => {
        heightRef.current = onHeight;
    });

    useEffect(() => {
        const el = rootRef.current;
        if (!el) return undefined;
        const report = () => heightRef.current?.(Math.ceil(el.getBoundingClientRect().height));
        report();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(report);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const pickedTheme = trial?.theme || null;
    const pickedMusic = trial?.music || null;
    const vipLook = !!pickedTheme && !FREE_THEMES.includes(pickedTheme);
    const vipSong = !!pickedMusic && !FREE_TRACKS.includes(pickedMusic);
    const pay = vipLook || vipSong;
    const any = !!pickedTheme || !!pickedMusic;
    const keepWhat = vipLook && vipSong ? 'look and song' : vipSong ? 'song' : 'look';

    return (
        <div
            className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-2 sm:px-3"
            style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
        >
            <section
                ref={rootRef}
                aria-label={`Try looks and songs on ${name}'s card`}
                className="bgc-solid pointer-events-auto w-full max-w-[460px] rounded-[26px] p-2.5 shadow-lift"
            >
                <div className="flex items-center justify-between gap-2">
                    <div role="tablist" aria-label="What to try" className="flex gap-1">
                        {[['looks', 'Looks'], ['songs', 'Songs']].map(([id, label]) => (
                            <button
                                key={id}
                                type="button"
                                role="tab"
                                aria-selected={tab === id}
                                onClick={() => setTab(id)}
                                className={`bgc-btn bgc-focus h-11 px-4 text-sm ${tab === id ? 'bgc-btn-accent' : ''}`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    <p className="bgc-muted m-0 hidden min-w-0 flex-1 truncate text-center text-xs min-[400px]:block">Nothing is saved until you keep it</p>
                    <button type="button" onClick={onClose} aria-label="Close and put the card back" className="bgc-focus bgc-muted grid h-11 w-11 shrink-0 place-items-center rounded-full">
                        <X size={20} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                </div>

                <div
                    role="group"
                    aria-label={tab === 'looks' ? 'Looks' : 'Songs'}
                    className="-mx-2.5 mt-1.5 flex snap-x gap-2 overflow-x-auto px-2.5 pb-1.5"
                    style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}
                >
                    {tab === 'looks'
                        ? LOOK_GROUPS.map((group) => {
                            const looks = CARD_LOOKS.filter((l) => l.group === group.id);
                            if (!looks.length) return null;
                            return (
                                <div key={group.id} role="group" aria-label={group.label} className="flex shrink-0 items-center gap-2">
                                    <span className="bgc-muted shrink-0 pl-1 text-[11px] font-bold uppercase tracking-[0.12em]" aria-hidden="true">{group.label}</span>
                                    {looks.map((look) => (
                                        <Chip
                                            key={look.id}
                                            selected={pickedTheme === look.id}
                                            current={!pickedTheme && shownTheme === look.id}
                                            onClick={() => onTry?.({ theme: look.id })}
                                            label={`${look.name}${look.vip ? ' (VIP look)' : ''}`}
                                        >
                                            <span className="h-5 w-5 shrink-0 rounded-full border border-black/10" style={{ background: look.swatch }} aria-hidden="true" />
                                            {look.name}
                                        </Chip>
                                    ))}
                                </div>
                            );
                        })
                        : SONGS.map((song) => (
                            <Chip
                                key={song.id}
                                selected={pickedMusic === song.id}
                                current={!pickedMusic && shownMusic === song.id}
                                onClick={() => onTry?.({ music: song.id })}
                                label={`${song.name}${song.vip ? ' (VIP song)' : ''}`}
                            >
                                <span aria-hidden="true">{song.emoji}</span>
                                {song.name}
                            </Chip>
                        ))}
                </div>

                <div className="mt-1 flex items-center gap-2">
                    {any ? (
                        <button type="button" onClick={onReset} disabled={busy} className="bgc-btn bgc-btn-ghost h-12 shrink-0 px-4 text-sm" aria-label="Back to my saved look and song">
                            <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />
                            <span className="hidden min-[360px]:inline">Reset</span>
                        </button>
                    ) : null}
                    {any ? (
                        <button
                            type="button"
                            onClick={() => onKeep?.({ pay })}
                            disabled={busy}
                            className={`bgc-btn ${pay ? 'bgc-btn-gold' : 'bgc-btn-accent'} h-12 min-w-0 flex-1 px-3 text-sm`}
                        >
                            {busy ? <FlameSpinner size={16} tone="gold" label="Saving" /> : pay ? <Crown size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /> : <Check size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
                            <span className="truncate">
                                {pay ? <>Keep this {keepWhat} · <Price tier="card_vip" /></> : 'Save this'}
                            </span>
                        </button>
                    ) : (
                        <p className="bgc-muted m-0 min-h-12 flex-1 py-3 text-center text-sm">
                            Tap a {tab === 'looks' ? 'look' : 'song'} to try it on {name}&apos;s card.
                        </p>
                    )}
                </div>
            </section>
        </div>
    );
}
