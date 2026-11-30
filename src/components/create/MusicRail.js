'use client';

import { memo, useEffect, useRef, useState } from 'react';
import { Crown, Music2, Square, VolumeX } from 'lucide-react';
import { cn } from '@/lib/utils';
import { haptic } from '@/lib/motion';
import { FREE_TRACKS as FREE_TRACK_IDS } from '@/lib/entitlements';
import { COUNTS } from '@/lib/pricing';
import { ALL_TRACKS, getTrackName, playAudioPreview, stopAllAudioPreviews } from '@/lib/music';
import { RailProgress, radioArrowKeys } from './ThemeCarousel';

const PREVIEW_OPTS = { maxMs: 10000, fadeMs: 600 };
// Two rows on phones, read left to right: free tracks lead the first row.
const ROWS = [ALL_TRACKS.slice(0, 7), ALL_TRACKS.slice(7)];

export function isVipTrack(id) {
    return !!id && !FREE_TRACK_IDS.includes(id);
}

/**
 * MusicRail({ value, onChange })
 *
 * 'Music choice' label + a radiogroup named 'Music' of 13 pill radios (44px).
 * Radio names come from getTrackName (the off track is exactly 'No Music');
 * VIP tracks add ', VIP'. No buttons are nested inside radios: choosing a
 * track plays a 10-second preview with a 600ms fade, and a single mini player
 * row ('Previewing: {name}' + Stop) controls it.
 */
function MusicRail({ value, onChange }) {
    const [playingId, setPlayingId] = useState(null);
    const railRef = useRef(null);
    const refs = useRef({});
    const current = value || 'classic';
    const vipPicked = isVipTrack(current);

    useEffect(() => {
        const onStopped = () => setPlayingId(null);
        window.addEventListener('bgen:preview_stopped', onStopped);
        return () => {
            window.removeEventListener('bgen:preview_stopped', onStopped);
            stopAllAudioPreviews();
        };
    }, []);

    const play = (id) => {
        if (id === 'off') {
            stopAllAudioPreviews();
            setPlayingId(null);
            return;
        }
        playAudioPreview(id, () => setPlayingId((p) => (p === id ? null : p)), PREVIEW_OPTS);
        setPlayingId(id);
    };

    const choose = (id) => {
        haptic('select');
        onChange?.(id);
        play(id);
    };

    const renderPill = (t) => {
        const index = ALL_TRACKS.indexOf(t);
        const checked = current === t.id;
        const name = getTrackName(t.id);
        const vip = isVipTrack(t.id);
        const Icon = t.id === 'off' ? VolumeX : Music2;
        const playing = playingId === t.id;
        return (
            <button
                key={t.id}
                ref={(el) => {
                    refs.current[t.id] = el;
                }}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={vip ? `${name}, VIP` : name}
                tabIndex={checked ? 0 : -1}
                onClick={() => choose(t.id)}
                onKeyDown={(event) => radioArrowKeys(event, index, ALL_TRACKS.length, (i) => {
                    const next = ALL_TRACKS[i].id;
                    choose(next);
                    refs.current[next]?.focus();
                })}
                className={cn(
                    'press inline-flex h-11 shrink-0 snap-start items-center gap-2 whitespace-nowrap rounded-full pl-3.5 pr-4 text-[15px] font-medium',
                    'transition-colors duration-160 ease-std',
                    checked ? 'bg-ink text-white' : 'border border-line-strong bg-surface text-ink fine:hover:border-ink/30',
                )}
            >
                {playing ? (
                    <span aria-hidden="true" className="flex h-4 w-4 items-end justify-center gap-[2px]">
                        {[0, 1, 2].map((i) => (
                            <span
                                key={i}
                                className={cn('eq-bar w-[3px] rounded-full', checked ? 'bg-white' : 'bg-brand-600')}
                                style={{ height: '100%', animationDelay: `${i * -0.35}s` }}
                            />
                        ))}
                    </span>
                ) : (
                    <Icon size={16} strokeWidth={1.75} aria-hidden="true" className={checked ? 'text-white' : 'text-muted'} />
                )}
                <span aria-hidden="true">{name}</span>
                {vip ? (
                    <span
                        aria-hidden="true"
                        className={cn(
                            'inline-flex items-center gap-0.5 rounded-full px-1.5 py-px text-xs font-semibold leading-4',
                            checked ? 'bg-white/10 text-gold-300' : 'bg-gold-soft text-gold-800',
                        )}
                    >
                        <Crown size={11} strokeWidth={2} />
                        VIP
                    </span>
                ) : null}
            </button>
        );
    };

    const stop = () => {
        stopAllAudioPreviews();
        setPlayingId(null);
        refs.current[current]?.focus();
    };

    return (
        <div>
            <div className="flex items-baseline justify-between gap-3">
                <span id="music-label" className="text-[15px] font-semibold text-ink">Music choice</span>
                <span className="text-sm text-muted">Classic free · {COUNTS.extraSongs} with VIP</span>
            </div>

            <div
                ref={railRef}
                className="no-scrollbar -mx-4 mt-3 snap-x snap-proximity overflow-x-auto overscroll-x-contain scroll-px-4 pb-3 md:mx-0 md:overflow-visible md:pb-0"
            >
                <div
                    role="radiogroup"
                    aria-label="Music"
                    aria-describedby="music-label"
                    className="inline-flex flex-col gap-2 pl-4 pr-6 md:flex md:flex-row md:flex-wrap md:px-0"
                >
                    {ROWS.map((row, r) => (
                        <div key={r} className="flex gap-2 md:contents">
                            {row.map((t) => renderPill(t))}
                        </div>
                    ))}
                </div>
            </div>
            <RailProgress railRef={railRef} className="md:hidden" />

            {playingId ? (
                <div className="mt-3 flex min-h-[52px] items-center gap-3 rounded-2xl border border-line bg-surface py-1 pl-4 pr-1.5">
                    <span aria-hidden="true" className="flex h-5 w-5 items-end justify-center gap-[3px]">
                        {[0, 1, 2, 3].map((i) => (
                            <span key={i} className="eq-bar w-[3px] rounded-full bg-brand-600" style={{ height: '100%', animationDelay: `${i * -0.27}s` }} />
                        ))}
                    </span>
                    <p className="min-w-0 flex-1 truncate text-sm text-ink" aria-live="polite">
                        Previewing: <span className="font-semibold">{getTrackName(playingId)}</span>
                    </p>
                    <button
                        type="button"
                        onClick={stop}
                        className="press inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-ink fine:hover:bg-ink/5"
                    >
                        <Square size={14} strokeWidth={1.75} aria-hidden="true" className="fill-current" />
                        Stop
                    </button>
                </div>
            ) : null}

            <p aria-live="polite" className="mt-3 text-sm leading-relaxed text-muted [text-wrap:pretty]">
                {vipPicked ? (
                    <>
                        <strong className="font-semibold text-ink">{getTrackName(current)}</strong> plays once VIP is on. Free cards play Classic.
                    </>
                ) : current === 'off' ? (
                    'Their card opens quietly, no music.'
                ) : (
                    'Included free.'
                )}
            </p>
        </div>
    );
}

// Memoised: typing the message must not re-render thirteen pills per keystroke.
const MemoMusicRail = memo(MusicRail);
export default MemoMusicRail;
export { MemoMusicRail as MusicRail };
