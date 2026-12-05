'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
import SongSheet from './SongSheet';
import { activeLine, activeWord, videoWindow, wrapWords } from './karaoke';
import { fmt, getPlayerCopy } from './playerCopy';
import { pickVideoMime } from './support';
import { useTimeline } from './useLyricClock';
import './song-player.css';

const FPS = 30;
const MAX_MS = 30000;
const FADE_OUT_MS = 400;
const SPIN_SECONDS = 1.8;

const INK = '#F4EFE6';
const MUTED = '#9AA3B2';
const AMBER = '#FFB547';
const BASE = '#0B0D12';

function canvasSize() {
    const low = typeof document !== 'undefined' && document.documentElement?.dataset?.tier === 'low';
    return low ? { w: 540, h: 960 } : { w: 720, h: 1280 };
}

function cssFont(name, fallback) {
    try {
        const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return value || fallback;
    } catch {
        return fallback;
    }
}

function fontStack() {
    return {
        display: cssFont('--font-playfair', 'Georgia, serif'),
        lyric: cssFont('--font-baloo', 'system-ui, sans-serif'),
        ui: cssFont('--font-bricolage', 'system-ui, sans-serif'),
    };
}

/** Draw `words` in rows, each word in the colour `colorOf(index)`; returns the y after the last row. */
function drawWords(ctx, words, { x, y, maxWidth, lineHeight, colorOf }) {
    const measure = (s) => ctx.measureText(s).width;
    const rows = wrapWords(words, maxWidth, measure);
    const space = measure(' ');
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    let cursorY = y;
    for (const row of rows) {
        const width = row.reduce((sum, i) => sum + measure(words[i]), 0) + space * (row.length - 1);
        let cursorX = x - width / 2;
        for (const i of row) {
            ctx.fillStyle = colorOf(i);
            ctx.fillText(words[i], cursorX, cursorY);
            cursorX += measure(words[i]) + space;
        }
        cursorY += lineHeight;
    }
    return cursorY;
}

function drawDisc(ctx, cx, cy, radius, angle, initial, fonts) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#0a0c11';
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1;
    for (let r = radius * 0.38; r < radius * 0.97; r += radius * 0.035) {
        ctx.strokeStyle = `rgba(255,255,255,${0.035 + ((r * 7) % 5) * 0.008})`;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(244,239,230,0.14)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, radius - 1, 0, Math.PI * 2);
    ctx.stroke();

    ctx.rotate(angle);
    const label = radius * 0.34;
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.arc(0, 0, label, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = BASE;
    ctx.beginPath();
    ctx.arc(0, -label * 0.8, label * 0.07, 0, Math.PI * 2);
    ctx.fill();
    if (initial) {
        ctx.font = `italic 700 ${Math.round(label * 0.9)}px ${fonts.display}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(initial, 0, label * 0.06);
    }
    ctx.restore();
    ctx.fillStyle = BASE;
    ctx.beginPath();
    ctx.arc(cx, cy, radius * 0.03, 0, Math.PI * 2);
    ctx.fill();
}

/**
 * One frame of the status video at track time `ms` (`seconds` = recording time,
 * which turns the disc). Lyrics follow the same clock as the player.
 */
function drawFrame(ctx, { w, h }, scene, ms, seconds) {
    const { timeline, fonts, title, byline, credit, initial } = scene;
    ctx.fillStyle = BASE;
    ctx.fillRect(0, 0, w, h);
    const glow = ctx.createRadialGradient(w / 2, 0, 0, w / 2, 0, w * 0.9);
    glow.addColorStop(0, 'rgba(255,181,71,0.16)');
    glow.addColorStop(1, 'rgba(255,181,71,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h * 0.6);

    ctx.fillStyle = INK;
    ctx.font = `italic 600 ${Math.round(w * 0.066)}px ${fonts.display}`;
    const titleWords = title.split(/\s+/).filter(Boolean);
    let y = drawWords(ctx, titleWords, { x: w / 2, y: h * 0.1, maxWidth: w * 0.84, lineHeight: w * 0.08, colorOf: () => INK });
    if (byline) {
        ctx.font = `500 ${Math.round(w * 0.036)}px ${fonts.ui}`;
        drawWords(ctx, byline.split(/\s+/).filter(Boolean), { x: w / 2, y: y + w * 0.005, maxWidth: w * 0.84, lineHeight: w * 0.05, colorOf: () => MUTED });
    }

    drawDisc(ctx, w / 2, h * 0.4, w * 0.2, (seconds / SPIN_SECONDS) * Math.PI * 2, initial, fonts);

    const index = activeLine(timeline.lines, ms);
    const fontPx = Math.round(w * 0.054);
    ctx.font = `700 ${fontPx}px ${fonts.lyric}`;
    const lineHeight = fontPx * 1.3;
    y = h * 0.66;
    if (index >= 0) {
        const line = timeline.lines[index];
        const wi = timeline.timing === 'word' ? activeWord(line, ms) : -1;
        const words = line.words.map((x) => x.text);
        y = drawWords(ctx, words, {
            x: w / 2,
            y,
            maxWidth: w * 0.84,
            lineHeight,
            colorOf: (i) => (timeline.timing !== 'word' ? INK : i < wi ? INK : i === wi ? AMBER : 'rgba(244,239,230,0.5)'),
        });
    }
    const next = timeline.lines[index + 1];
    if (next) {
        ctx.font = `600 ${Math.round(fontPx * 0.78)}px ${fonts.lyric}`;
        drawWords(ctx, next.words.map((x) => x.text), {
            x: w / 2,
            y: y + lineHeight * 0.35,
            maxWidth: w * 0.84,
            lineHeight: lineHeight * 0.85,
            colorOf: () => 'rgba(154,163,178,0.8)',
        });
    }

    ctx.font = `500 ${Math.round(w * 0.028)}px ${fonts.ui}`;
    drawWords(ctx, credit.split(/\s+/).filter(Boolean), { x: w / 2, y: h * 0.955, maxWidth: w * 0.9, lineHeight: w * 0.04, colorOf: () => MUTED });
}

async function loadFonts(timeline, fonts, from, to) {
    if (!document.fonts?.load) return;
    const text = timeline.lines.filter((l) => l.e >= from - 2000 && l.s <= to + 2000).map((l) => l.t).join(' ');
    try {
        await Promise.all([
            document.fonts.load(`italic 600 40px ${fonts.display}`, 'A song for'),
            document.fonts.load(`700 40px ${fonts.lyric}`, text || 'a'),
            document.fonts.load(`500 40px ${fonts.ui}`, 'from'),
        ]);
    } catch {
        // Fallback fonts still draw.
    }
}

/**
 * Record the chorus: canvas frames + the decoded song through Web Audio into
 * one MediaRecorder. Nothing is played aloud and nothing is uploaded. Resolves
 * { blob, mime }; rejects when aborted or on any failure.
 */
async function record({ url, timeline, scene, size, canvas, signal, onSecond }) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const audio = new Ctx();
    let timer = 0;
    let recorder = null;
    let stream = null;
    const cleanup = () => {
        window.clearInterval(timer);
        try { stream?.getTracks().forEach((t) => t.stop()); } catch { }
        audio.close().catch(() => { });
    };
    try {
        if (audio.state === 'suspended') await audio.resume();
        const bytes = await (await fetch(url, { signal })).arrayBuffer();
        const decoded = await new Promise((resolve, reject) => audio.decodeAudioData(bytes, resolve, reject));
        if (signal.aborted) throw new Error('aborted');

        const { startMs, endMs } = videoWindow(timeline, MAX_MS);
        const lengthMs = Math.min(endMs - startMs, decoded.duration * 1000 - startMs);
        const destination = audio.createMediaStreamDestination();
        const gain = audio.createGain();
        const source = audio.createBufferSource();
        source.buffer = decoded;
        source.connect(gain);
        gain.connect(destination);

        const ctx = canvas.getContext('2d');
        drawFrame(ctx, size, scene, startMs, 0);
        stream = canvas.captureStream(FPS);
        destination.stream.getAudioTracks().forEach((t) => stream.addTrack(t));

        const mime = pickVideoMime();
        recorder = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 2500000, audioBitsPerSecond: 128000 });
        const chunks = [];
        const finished = new Promise((resolve, reject) => {
            recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
            recorder.onerror = () => reject(new Error('recorder'));
            recorder.onstop = () => resolve(new Blob(chunks, { type: (recorder.mimeType || mime || 'video/webm').split(';')[0] }));
        });

        const t0 = audio.currentTime + 0.05;
        recorder.start(500);
        source.start(t0, startMs / 1000, lengthMs / 1000);
        gain.gain.setValueAtTime(1, t0 + Math.max(0, lengthMs - FADE_OUT_MS) / 1000);
        gain.gain.linearRampToValueAtTime(0, t0 + lengthMs / 1000);

        let lastSecond = -1;
        await new Promise((resolve, reject) => {
            timer = window.setInterval(() => {
                if (signal.aborted) { reject(new Error('aborted')); return; }
                const elapsed = Math.max(0, (audio.currentTime - t0) * 1000);
                drawFrame(ctx, size, scene, startMs + elapsed, elapsed / 1000);
                const sec = Math.floor(elapsed / 1000);
                if (sec !== lastSecond) { lastSecond = sec; onSecond(sec, Math.round(lengthMs / 1000)); }
                if (elapsed >= lengthMs) resolve();
            }, 1000 / FPS);
        });
        window.clearInterval(timer);
        if (recorder.state !== 'inactive') recorder.stop();
        const blob = await finished;
        cleanup();
        return { blob, mime: blob.type };
    } catch (error) {
        try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch { }
        cleanup();
        throw error;
    }
}

/**
 * StatusVideo({ song, name, from, onClose, onMade })
 *
 * A dialog that makes the 30-second status video on this phone: the first
 * chorus with the lyrics and the spinning record, 720x1280 (540x960 on low-tier
 * phones), recorded to MP4 where the browser can, else WebM; then Share (files)
 * or Save. The video carries "Lyrics and music made with AI". Mount it only
 * after checking canMakeStatusVideo() (support.js), and only when the person
 * taps (it is lazy code: dynamic import).
 *   song    { url, lyricsUrl, title, language? }
 *   name    the birthday person (for the "A song for {name}" heading)
 *   from    the sender's name, optional
 *   onMade  called once a video has been recorded (the studio counts it)
 */
export default function StatusVideo({ song, name = '', from = '', onClose, onMade }) {
    const copy = getPlayerCopy(song?.language);
    const titleId = useId();
    const { status, timeline } = useTimeline(song?.lyricsUrl || '');
    const canvasRef = useRef(null);
    const abortRef = useRef(null);
    const sceneRef = useRef(null);
    const [size] = useState(canvasSize);
    const [phase, setPhase] = useState('idle');
    const [progress, setProgress] = useState({ s: 0, total: 30 });
    const [result, setResult] = useState(null);
    const resultUrl = useRef('');

    const buildScene = useCallback(() => {
        const fonts = fontStack();
        return {
            timeline,
            fonts,
            title: name ? fmt(copy.cardTitle, { name }) : copy.cardTitleNoName,
            byline: from ? fmt(copy.from, { from }) : '',
            credit: `${copy.ai} · BirthdayGen`,
            initial: Array.from(String(name || song?.title || '')).slice(0, 1).join('').toUpperCase(),
        };
    }, [timeline, name, from, copy, song?.title]);

    // The still the dialog opens with: the first chorus line on the record.
    useEffect(() => {
        if (status !== 'ok' || !timeline || !canvasRef.current) return undefined;
        let alive = true;
        const scene = buildScene();
        sceneRef.current = scene;
        const { startMs, endMs } = videoWindow(timeline, MAX_MS);
        loadFonts(timeline, scene.fonts, startMs, endMs).then(() => {
            if (!alive || !canvasRef.current) return;
            drawFrame(canvasRef.current.getContext('2d'), size, scene, startMs + 800, 0);
        });
        return () => { alive = false; };
    }, [status, timeline, buildScene, size]);

    useEffect(() => () => {
        abortRef.current?.abort();
        if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    }, []);

    const make = async () => {
        if (phase === 'recording' || !timeline || !canvasRef.current) return;
        if (resultUrl.current) { URL.revokeObjectURL(resultUrl.current); resultUrl.current = ''; }
        setResult(null);
        setPhase('recording');
        setProgress({ s: 0, total: 30 });
        const abort = new AbortController();
        abortRef.current = abort;
        try {
            const scene = sceneRef.current || buildScene();
            const { startMs, endMs } = videoWindow(timeline, MAX_MS);
            await loadFonts(timeline, scene.fonts, startMs, endMs);
            const { blob, mime } = await record({
                url: song.url,
                timeline,
                scene,
                size,
                canvas: canvasRef.current,
                signal: abort.signal,
                onSecond: (s, total) => setProgress({ s, total }),
            });
            if (abort.signal.aborted) return;
            const ext = mime.includes('mp4') ? 'mp4' : 'webm';
            const file = new File([blob], `${(song.title || 'song').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40) || 'song'}.${ext}`, { type: mime });
            resultUrl.current = URL.createObjectURL(blob);
            let canShare = false;
            try { canShare = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch { }
            setResult({ url: resultUrl.current, file, canShare });
            setPhase('done');
            onMade?.();
        } catch {
            if (!abort.signal.aborted) setPhase('error');
        }
    };

    const share = async () => {
        if (!result?.canShare) return;
        try {
            await navigator.share({ files: [result.file], title: song.title || undefined });
        } catch {
            // Dismissing the share sheet is not an error.
        }
    };

    const ready = status === 'ok' && !!timeline;
    return (
        <SongSheet open onClose={onClose} labelledBy={titleId} closeLabel={copy.videoClose} className="sg-sv">
            <h2 id={titleId} className="sg-sheet-title">{copy.videoTitle}</h2>
            <p className="sg-sheet-lede">{copy.videoBody}</p>
            <div className="sg-sv-stage">
                <canvas
                    ref={canvasRef}
                    width={size.w}
                    height={size.h}
                    className="sg-sv-canvas"
                    hidden={phase === 'done'}
                    role="img"
                    aria-label={copy.videoAlt}
                />
                {phase === 'done' && result ? (
                    <video className="sg-sv-canvas" src={result.url} controls playsInline aria-label={copy.videoReady} />
                ) : null}
            </div>

            <div className="sg-sv-status" role="status" aria-live="polite">
                {status === 'loading' || status === 'idle' ? copy.videoLoading : null}
                {status === 'error' || phase === 'error' ? copy.videoError : null}
                {phase === 'recording' ? (
                    <>
                        <span>{fmt(copy.videoMaking, { s: progress.s, total: progress.total })}</span>
                        <span className="sg-sv-keep">{copy.videoKeepOpen}</span>
                    </>
                ) : null}
                {phase === 'done' ? copy.videoReady : null}
            </div>

            <div className="sg-sv-actions">
                {phase === 'done' && result ? (
                    <>
                        {result.canShare ? (
                            <button type="button" onClick={share} className="sg-btn sg-btn-primary">
                                <Share2 size={18} strokeWidth={1.75} aria-hidden="true" />
                                {copy.videoShare}
                            </button>
                        ) : null}
                        <a href={result.url} download={result.file.name} className={result.canShare ? 'sg-btn sg-btn-quiet' : 'sg-btn sg-btn-primary'}>
                            <Download size={18} strokeWidth={1.75} aria-hidden="true" />
                            {copy.videoSave}
                        </a>
                        <button type="button" onClick={make} className="sg-btn sg-btn-quiet">{copy.videoAgain}</button>
                    </>
                ) : (
                    <button type="button" onClick={make} disabled={!ready || phase === 'recording'} className="sg-btn sg-btn-primary">
                        {copy.videoMake}
                    </button>
                )}
            </div>
        </SongSheet>
    );
}

export { StatusVideo };
