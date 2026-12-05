/**
 * Mock music provider: a pure-JS 20 s WAV (a soft pentatonic loop over a
 * gentle pulse) with evenly spaced word timings, so CI and local development
 * exercise the whole song pipeline for free and without a network.
 *
 *   SONG_MOCK_MODE      ok (default) | fail | reject | busy | quota | auth | timeout
 *   SONG_MOCK_DELAY_MS  how long render() takes (default 0; QA uses 1500)
 *
 * It is a stand-in, never a product: the audio is a plain tone loop.
 */

import { encodeWav } from '../wav.js';
import { SongProviderError } from './errors.js';

export const name = 'mock';

const SAMPLE_RATE = 16000;
const DURATION_MS = 20000;
// A major pentatonic loop (C D E G A, then back down), 120 BPM eighth notes.
const MELODY_HZ = [261.63, 293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66];
const NOTE_SEC = 0.25;

function pitchedSample(t, hz) {
    return Math.sin(2 * Math.PI * hz * t) * 0.6 + Math.sin(2 * Math.PI * hz * 2 * t) * 0.15;
}

export function mockAudio() {
    const total = Math.round((SAMPLE_RATE * DURATION_MS) / 1000);
    const samples = new Float32Array(total);
    for (let i = 0; i < total; i += 1) {
        const t = i / SAMPLE_RATE;
        const noteIdx = Math.floor(t / NOTE_SEC);
        const local = t - noteIdx * NOTE_SEC;
        const env = Math.exp(-local * 7) * Math.min(1, local * 400);
        let v = pitchedSample(t, MELODY_HZ[noteIdx % MELODY_HZ.length]) * env * 0.5;
        const beat = t % 1;
        v += Math.sin(2 * Math.PI * 60 * beat) * Math.exp(-beat * 9) * 0.35; // soft pulse
        const fade = Math.min(1, t / 0.4, (DURATION_MS / 1000 - t) / 0.6);
        samples[i] = v * Math.max(0, fade) * 0.7;
    }
    return encodeWav(samples, { sampleRate: SAMPLE_RATE, channels: 1 });
}

function evenWords(lyrics, durationMs) {
    const tokens = [];
    for (const section of lyrics?.sections || []) {
        for (const line of section.lines || []) {
            for (const w of String(line.sing || line.text || '').split(/\s+/).filter(Boolean)) tokens.push(w);
        }
    }
    if (!tokens.length) return null;
    const from = 800;
    const to = durationMs - 800;
    const step = (to - from) / tokens.length;
    return tokens.map((w, i) => ({
        w,
        s: Math.round(from + step * i),
        e: Math.round(from + step * (i + 0.9)),
    }));
}

function sleep(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(new SongProviderError('timeout', 'Mock render aborted.'));
            return;
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
        }, ms);
        const onAbort = () => {
            clearTimeout(timer);
            reject(new SongProviderError('timeout', 'Mock render aborted.'));
        };
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}

export async function render({ lyrics, signal } = {}) {
    const mode = (process.env.SONG_MOCK_MODE || 'ok').toLowerCase();
    const delay = Math.max(0, Math.min(120000, Number(process.env.SONG_MOCK_DELAY_MS) || 0));
    if (delay) await sleep(delay, signal);

    if (mode === 'fail') throw new SongProviderError('failed', 'Mock provider failed on request.', { retryable: false });
    if (mode === 'reject') throw new SongProviderError('rejected', 'Mock provider rejected the content.');
    if (mode === 'busy') throw new SongProviderError('busy', 'Mock provider is busy.');
    if (mode === 'quota') throw new SongProviderError('quota', 'Mock provider is out of quota.');
    if (mode === 'auth') throw new SongProviderError('auth', 'Mock provider key rejected.');
    if (mode === 'timeout') throw new SongProviderError('timeout', 'Mock provider timed out.');

    return {
        audio: mockAudio(),
        contentType: 'audio/wav',
        ext: 'wav',
        durationMs: DURATION_MS,
        words: evenWords(lyrics, DURATION_MS),
        providerRef: `mock-${Date.now().toString(36)}`,
        costMicros: 0,
    };
}

export function ready() {
    return { ok: true };
}
