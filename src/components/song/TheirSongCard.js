'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { Download, MicVocal, Video } from 'lucide-react';
import Vinyl from './Vinyl';
import { fmt, getPlayerCopy } from './playerCopy';
import { canMakeStatusVideo, downloadUrl } from './support';
import './song-player.css';

// Lazy on tap: the lyric view (about 14 KB with its timings) and the video maker (about 8 KB).
const LyricPlayer = dynamic(() => import('./LyricPlayer'), { ssr: false });
const StatusVideo = dynamic(() => import('./StatusVideo'), { ssr: false });

const AUDIO_STATE_EVENT = 'bgen:audio_state';
const AUDIO_TOGGLE_EVENT = 'bgen:audio_toggle';

const NO_AUDIO = { present: false, playing: false, media: null };

let lastAudio = NO_AUDIO;
let lastKey = '';

/** The card's background player: window.__bgenAudio, as a stable snapshot. */
function readAudio() {
    const raw = typeof window !== 'undefined' ? window.__bgenAudio : null;
    const key = `${!!raw?.present}|${!!raw?.playing}`;
    const media = raw?.media && typeof raw.media.addEventListener === 'function' ? raw.media : null;
    if (key !== lastKey || media !== lastAudio.media) {
        lastKey = key;
        lastAudio = { present: !!raw?.present, playing: !!raw?.playing, media };
    }
    return lastAudio;
}

function subscribeAudio(onChange) {
    window.addEventListener(AUDIO_STATE_EVENT, onChange);
    return () => window.removeEventListener(AUDIO_STATE_EVENT, onChange);
}

/**
 * TheirSongCard({ song, name, from })
 *
 * The recipient's vinyl card, shown after the message: "A song for Saanvi,
 * from Rohan". The song already plays as the card's music (the same mute chip);
 * this card shows the record turning while it plays and three quiet actions:
 * Sing along (synced lyrics, loaded on tap), Save the MP3, and Make a status
 * video (hidden where the phone cannot record one). A credit line says the
 * lyrics and music were made with AI. No price, no sales words, no analytics:
 * recipients are never tracked here.
 *
 *   song  clientPage.song = { url, title, lyricsUrl, durationMs, timing, language }
 *   name  the birthday person's name (clientPage.recipientName)
 *   from  the sender's name (clientPage.senderName), optional
 *
 * Needs AudioPlayer to publish `media` on window.__bgenAudio (so the lyrics
 * follow the element that is playing). Without it the lyric view plays its own
 * copy of the song. Themed with the card's variables (--card-bg, --text-*,
 * --accent-color, --action-color), so it sits in every look.
 */
export default function TheirSongCard({ song, name = '', from = '' }) {
    const copy = getPlayerCopy(song?.language);
    const audio = useSyncExternalStore(subscribeAudio, readAudio, () => NO_AUDIO);
    const [lyricsOpen, setLyricsOpen] = useState(false);
    const [videoOpen, setVideoOpen] = useState(false);
    const [videoOk, setVideoOk] = useState(false);

    // Feature detection touches the browser, so it waits for the client.
    useEffect(() => {
        const raf = window.requestAnimationFrame(() => setVideoOk(canMakeStatusVideo()));
        return () => window.cancelAnimationFrame(raf);
    }, []);

    const href = useMemo(() => downloadUrl(song?.url), [song?.url]);
    if (!song?.url) return null;

    const title = name ? fmt(copy.cardTitle, { name }) : copy.cardTitleNoName;
    const toggleMusic = () => window.dispatchEvent(new CustomEvent(AUDIO_TOGGLE_EVENT));
    const lyricSong = { url: song.url, lyricsUrl: song.lyricsUrl, title: song.title, timing: song.timing, language: song.language, durationMs: song.durationMs };

    return (
        <section aria-labelledby="sg-card-title" className="sg-card bgc-panel" data-song-card="">
            <Vinyl initial={name} playing={audio.playing} size={112} className="sg-card-vinyl" />
            <h2 id="sg-card-title" className="sg-card-title bgc-heading">{title}</h2>
            {from ? <p className="sg-card-from bgc-muted">{fmt(copy.from, { from })}</p> : null}
            <p className="sg-card-state bgc-muted" aria-live="polite">
                {audio.present ? (audio.playing ? copy.playing : copy.paused) : ''}
            </p>

            <div className="sg-card-actions">
                {song.lyricsUrl ? (
                    <button type="button" onClick={() => setLyricsOpen(true)} className="sg-card-btn sg-card-btn-main bgc-btn bgc-btn-accent" data-song-sing="">
                        <MicVocal size={18} strokeWidth={1.75} aria-hidden="true" />
                        {copy.singAlong}
                    </button>
                ) : null}
                <a href={href} download className="sg-card-btn bgc-btn bgc-btn-ghost">
                    <Download size={18} strokeWidth={1.75} aria-hidden="true" />
                    {copy.saveMp3}
                </a>
                {videoOk && song.lyricsUrl ? (
                    <button type="button" onClick={() => setVideoOpen(true)} className="sg-card-btn bgc-btn bgc-btn-ghost">
                        <Video size={18} strokeWidth={1.75} aria-hidden="true" />
                        {copy.makeVideo}
                    </button>
                ) : null}
            </div>
            <p className="sg-card-ai bgc-muted">{copy.ai}</p>

            {lyricsOpen ? (
                <LyricPlayer song={lyricSong} media={audio.media} onToggle={audio.media ? toggleMusic : undefined} onClose={() => setLyricsOpen(false)} />
            ) : null}
            {videoOpen ? <StatusVideo song={lyricSong} name={name} from={from} onClose={() => setVideoOpen(false)} /> : null}
        </section>
    );
}

export { TheirSongCard };
