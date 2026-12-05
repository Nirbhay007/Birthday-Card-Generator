'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { Check, Download, Eye, LoaderCircle, MicVocal, Pause, Pencil, Play, Trash2, Video } from 'lucide-react';
import ChoiceGroup from './Choice';
import SongSheet from './SongSheet';
import Vinyl from './Vinyl';
import { formatClock } from './karaoke';
import { canMakeStatusVideo, downloadUrl } from './support';
import { fmt } from '@/lib/songs/copy';
import './song.css';

// Heavy parts load on tap, so the reveal itself stays small.
const LyricPlayer = dynamic(() => import('./LyricPlayer'), { ssr: false });
const StatusVideo = dynamic(() => import('./StatusVideo'), { ssr: false });

function seekTo(el, seconds) {
    el.currentTime = seconds;
}

function toggle(el) {
    if (el.paused) el.play().catch(() => { });
    else el.pause();
}

/**
 * Reveal({ copy, name, from, cardId, song, publishedId, publishing, removing, notice,
 *          onPublish, onRetake, onRemove, onTrack })
 *
 * "{name}'s song is ready": the record, a Play button that drops the needle,
 * the takes, and everything the owner can do with the song.
 *   song         the SongView (takes with audioUrl, lyricsUrl, timing; takesLeft; lyrics; brief)
 *   publishedId  song.publishedTakeId (null for a moment after take 1 is ready: "Putting it on the card…")
 *   publishing   a publish request is running
 *   removing     the delete request is running
 *   notice       the last refusal as a sentence, or ''
 *   onPublish(takeId)   put that take on the card
 *   onRetake()          open the lyrics for an edit, to record the next take
 *   onRemove()          delete the song for good (asked twice: this component shows the confirm)
 *   onTrack(event)      'song_downloaded' | 'song_video_made' (PII-free product events)
 * Sing along (the LyricPlayer, following this page's own audio element),
 * the status video (hidden where the phone cannot record one) and the MP3
 * download are lazy or plain links. Nothing autoplays.
 */
export default function Reveal({ copy, name, from = '', cardId, song, publishedId, publishing = false, removing = false, notice = '', onPublish, onRetake, onRemove, onTrack }) {
    const c = copy.reveal;
    const baseId = useId();
    const takes = useMemo(() => song.takes.filter((t) => t.status === 'ready' && t.audioUrl), [song.takes]);
    const [pick, setPick] = useState(null);
    const [audioEl, setAudioEl] = useState(null);
    const [playing, setPlaying] = useState(false);
    const [time, setTime] = useState({ now: 0, total: 0 });
    const [lyricsOpen, setLyricsOpen] = useState(false);
    const [videoOpen, setVideoOpen] = useState(false);
    const [videoOk, setVideoOk] = useState(false);
    const [confirmOpen, setConfirmOpen] = useState(false);
    // Take 1 publishes itself within moments; if it somehow has not after 12 s, hand the button to the owner.
    const [grace, setGrace] = useState(true);

    const selected = takes.find((t) => t.id === pick) || takes.find((t) => t.id === publishedId) || takes[takes.length - 1] || null;
    const onCard = !!selected && selected.id === publishedId;
    const readyCount = takes.length;

    useEffect(() => {
        const raf = window.requestAnimationFrame(() => setVideoOk(canMakeStatusVideo()));
        return () => window.cancelAnimationFrame(raf);
    }, []);

    useEffect(() => {
        if (publishedId) return undefined;
        const timer = window.setTimeout(() => setGrace(false), 12000);
        return () => window.clearTimeout(timer);
    }, [publishedId]);

    if (!selected) return null;

    const lyricSong = {
        url: selected.audioUrl,
        lyricsUrl: selected.lyricsUrl,
        title: song.lyrics?.title || '',
        timing: selected.timing,
        language: song.brief?.language,
        durationMs: selected.durationMs,
    };
    const total = time.total || (selected.durationMs ? selected.durationMs / 1000 : 0);
    const retakeLeft = song.takesLeft > 0;
    const title = name ? fmt(c.title, { name }) : c.titlePlain;

    const choose = (id) => {
        audioEl?.pause();
        setPick(id);
        setPlaying(false);
        setTime({ now: 0, total: 0 });
    };

    return (
        <section className="sg-reveal" data-song-reveal="">
            <div className="sg-reveal-head">
                <h2 className="sg-q-title sg-center" tabIndex={-1}>{title}</h2>
                <p className="sg-q-hint sg-center">{c.madeOnCard}</p>
            </div>

            <div className="sg-reveal-stage">
                <Vinyl initial={name} playing={playing} size={216} arm={playing ? 'down' : 'up'} drop={playing} spinup />
            </div>

            {takes.length > 1 ? (
                <div className="sg-center">
                    <span id={`${baseId}-take`} className="sg-sr">{fmt(c.take, { n: '' }).trim()}</span>
                    <ChoiceGroup
                        labelledBy={`${baseId}-take`}
                        options={takes.map((t) => ({ id: t.id, label: `${fmt(c.take, { n: t.n })}${t.id === publishedId ? ` · ${c.onCard}` : ''}` }))}
                        value={selected.id}
                        onChange={choose}
                        className="sg-choice-center"
                    />
                </div>
            ) : null}

            <div className="sg-player" data-song-player="">
                <audio
                    key={selected.id}
                    ref={setAudioEl}
                    src={selected.audioUrl}
                    preload="metadata"
                    onPlay={() => setPlaying(true)}
                    onPause={() => setPlaying(false)}
                    onEnded={() => setPlaying(false)}
                    onTimeUpdate={(e) => setTime({ now: e.currentTarget.currentTime, total: Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0 })}
                    onLoadedMetadata={(e) => {
                        const length = e.currentTarget.duration;
                        setTime((t) => ({ ...t, total: Number.isFinite(length) ? length : t.total }));
                    }}
                />
                <button type="button" className="sg-play" onClick={() => audioEl && toggle(audioEl)} aria-label={playing ? c.pause : c.play} data-song-play="">
                    {playing ? <Pause size={24} strokeWidth={0} className="sg-fill" aria-hidden="true" /> : <Play size={24} strokeWidth={0} className="sg-fill sg-play-icon" aria-hidden="true" />}
                </button>
                <div className="sg-player-scrub">
                    <input
                        type="range"
                        className="sg-range"
                        min={0}
                        max={Math.max(1, Math.round(total * 10))}
                        step={1}
                        value={Math.min(Math.round(time.now * 10), Math.max(1, Math.round(total * 10)))}
                        onChange={(e) => audioEl && seekTo(audioEl, Number(e.target.value) / 10)}
                        aria-label={c.position}
                        aria-valuetext={`${formatClock(time.now * 1000)} / ${formatClock(total * 1000)}`}
                    />
                    <div className="sg-lp-times" aria-hidden="true">
                        <span>{formatClock(time.now * 1000)}</span>
                        <span>{formatClock(total * 1000)}</span>
                    </div>
                </div>
            </div>

            <div className="sg-oncard" aria-live="polite">
                {onCard ? (
                    <p className="sg-oncard-on" data-song-oncard="">
                        <Check size={16} strokeWidth={2} aria-hidden="true" />
                        {fmt(c.published, { n: selected.n })}
                    </p>
                ) : publishedId || !grace ? (
                    <button type="button" className="sg-btn sg-btn-primary" disabled={publishing} onClick={() => onPublish(selected.id)} data-song-publish="">
                        {publishing ? <LoaderCircle size={18} strokeWidth={2} aria-hidden="true" className="sg-spin" /> : null}
                        {publishing ? c.putting : c.putOnCard}
                    </button>
                ) : (
                    <p className="sg-oncard-wait">{c.putting}</p>
                )}
            </div>

            {notice ? <p className="sg-banner sg-banner-warn" role="alert">{notice}</p> : null}

            <ul className="sg-actions">
                {selected.lyricsUrl ? (
                    <li>
                        <button type="button" className="sg-action" onClick={() => setLyricsOpen(true)} data-song-sing="">
                            <MicVocal size={20} strokeWidth={1.75} aria-hidden="true" />
                            <span className="sg-action-text"><strong>{c.singAlong}</strong><small>{c.singAlongHint}</small></span>
                        </button>
                    </li>
                ) : null}
                <li>
                    <a className="sg-action" href={downloadUrl(selected.audioUrl)} download onClick={() => onTrack('song_downloaded')} data-song-download="">
                        <Download size={20} strokeWidth={1.75} aria-hidden="true" />
                        <span className="sg-action-text"><strong>{c.download}</strong><small>{c.downloadHint}</small></span>
                    </a>
                </li>
                {videoOk && selected.lyricsUrl ? (
                    <li>
                        <button type="button" className="sg-action" onClick={() => setVideoOpen(true)} data-song-video="">
                            <Video size={20} strokeWidth={1.75} aria-hidden="true" />
                            <span className="sg-action-text"><strong>{c.video}</strong><small>{c.videoHint}</small></span>
                        </button>
                    </li>
                ) : null}
                <li>
                    <Link className="sg-action" href={`/b/${cardId}`}>
                        <Eye size={20} strokeWidth={1.75} aria-hidden="true" />
                        <span className="sg-action-text"><strong>{c.openCard}</strong><small>{c.openCardHint}</small></span>
                    </Link>
                </li>
                {retakeLeft ? (
                    <li>
                        <button type="button" className="sg-action" onClick={onRetake} data-song-retake="">
                            <Pencil size={20} strokeWidth={1.75} aria-hidden="true" />
                            <span className="sg-action-text">
                                <strong>{fmt(c.retake, { n: readyCount + 1 })}</strong>
                                <small>{fmt(c.retakeHint, { left: fmt(c.retakeHintLeft, { n: song.takesLeft }) })}</small>
                            </span>
                        </button>
                    </li>
                ) : (
                    <li className="sg-action-note">{c.retakesUsed}</li>
                )}
            </ul>

            <div className="sg-center">
                <button type="button" className="sg-btn sg-btn-danger" onClick={() => setConfirmOpen(true)} data-song-delete="">
                    <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                    {c.remove}
                </button>
            </div>
            <p className="sg-fine sg-center">{copy.aiCredit}</p>

            {lyricsOpen ? <LyricPlayer song={lyricSong} media={audioEl} onClose={() => setLyricsOpen(false)} /> : null}
            {videoOpen ? (
                <StatusVideo song={lyricSong} name={name} from={from} onClose={() => setVideoOpen(false)} onMade={() => onTrack('song_video_made')} />
            ) : null}

            <SongSheet
                open={confirmOpen}
                onClose={() => setConfirmOpen(false)}
                labelledBy={`${baseId}-del`}
                dismissible={!removing}
                closeLabel={copy.close}
                footer={(
                    <div className="sg-confirm-actions">
                        <button type="button" className="sg-btn sg-btn-danger" disabled={removing} onClick={onRemove} data-song-delete-confirm="">
                            {removing ? <LoaderCircle size={18} strokeWidth={2} aria-hidden="true" className="sg-spin" /> : <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
                            {removing ? c.removing : c.removeConfirm}
                        </button>
                        <button type="button" className="sg-btn sg-btn-primary" disabled={removing} onClick={() => setConfirmOpen(false)}>{c.removeKeep}</button>
                    </div>
                )}
            >
                <h2 id={`${baseId}-del`} className="sg-sheet-title">{c.removeTitle}</h2>
                <p className="sg-sheet-lede">{c.removeBody}</p>
            </SongSheet>
        </section>
    );
}

export { Reveal };
