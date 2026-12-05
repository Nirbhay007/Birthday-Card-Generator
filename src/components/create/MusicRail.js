'use client';

import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Crown, MicVocal, Music2, Square, VolumeX } from 'lucide-react';
import { cn } from '@/lib/utils';
import { haptic } from '@/lib/motion';
import { SONGS_LIVE } from '@/lib/features';
import { track } from '@/lib/track';
import { Price } from '@/components/ui/Price';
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
 * The "Their own song" choice, kept for this tab only (sessionStorage). The
 * create form reads it once the card exists and sends the owner to the song
 * studio (/songs/studio/<id>?from=create), then clears it:
 *   readSongIntent()   → boolean
 *   clearSongIntent()
 * Every change also dispatches window event SONG_INTENT_EVENT ('bgen:song_intent'),
 * so a caption that depends on the choice can follow it without re-reading on render.
 * Switching it on costs nothing and promises nothing: the studio asks for the
 * brief and writes free lyrics, and only the Record button is paid.
 */
export const SONG_INTENT_KEY = 'bgen_song_intent';
export const SONG_INTENT_EVENT = 'bgen:song_intent';

export function readSongIntent() {
    try {
        return window.sessionStorage.getItem(SONG_INTENT_KEY) === '1';
    } catch {
        return false;
    }
}

function writeSongIntent(on) {
    try {
        if (on) window.sessionStorage.setItem(SONG_INTENT_KEY, '1');
        else window.sessionStorage.removeItem(SONG_INTENT_KEY);
    } catch { }
    window.dispatchEvent(new Event(SONG_INTENT_EVENT));
}

export function clearSongIntent() {
    writeSongIntent(false);
}

function subscribeSongIntent(onChange) {
    window.addEventListener(SONG_INTENT_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
        window.removeEventListener(SONG_INTENT_EVENT, onChange);
        window.removeEventListener('storage', onChange);
    };
}

/** The switch tile under the music rail: after the card is made, go on to write their song. */
function SongTile() {
    const on = useSyncExternalStore(subscribeSongIntent, readSongIntent, () => false);
    const flip = () => {
        haptic('select');
        if (!on) track('cta_click', { label: 'create_song_tile' });
        writeSongIntent(!on);
    };
    return (
        <button
            type="button"
            role="switch"
            aria-checked={on}
            onClick={flip}
            data-song-intent={on ? 'on' : 'off'}
            className={cn(
                'press mt-5 flex min-h-[64px] w-full items-center gap-3 rounded-2xl border p-3 pr-4 text-left',
                'transition-colors duration-160 ease-std',
                on ? 'border-ink bg-paper-2' : 'border-line-strong bg-surface fine:hover:border-ink/30',
            )}
        >
            <span aria-hidden="true" className={cn('inline-flex h-11 w-11 flex-none items-center justify-center rounded-full', on ? 'bg-ink text-white' : 'bg-brand-50 text-brand-700')}>
                <MicVocal size={20} strokeWidth={1.75} />
            </span>
            <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[15px] font-semibold text-ink">Their own song</span>
                    <span className="rounded-full bg-gold-soft px-2 py-0.5 text-xs font-semibold leading-4 text-gold-800">
                        <Price tier="song" /> when you record
                    </span>
                </span>
                <span className="mt-0.5 block text-sm leading-snug text-muted">
                    {on
                        ? 'After you make the card, you write the lyrics for free. It plays instead of the music above once you record it.'
                        : 'An AI writes and sings a song with their name. You read the words first, free.'}
                </span>
            </span>
            <span aria-hidden="true" className={cn('relative h-6 w-10 flex-none rounded-full transition-colors duration-160', on ? 'bg-ink' : 'bg-subtle')}>
                <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-160', on ? 'translate-x-[18px]' : 'translate-x-0.5')} />
            </span>
        </button>
    );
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

            {SONGS_LIVE ? <SongTile /> : null}
        </div>
    );
}

// Memoised: typing the message must not re-render thirteen pills per keystroke.
const MemoMusicRail = memo(MusicRail);
export default MemoMusicRail;
export { MemoMusicRail as MusicRail };
