/**
 * MiniMax music-2.6 on Workers AI: the fallback provider (off by default; the
 * runner uses it on attempt 3 when SONG_FALLBACK_PROVIDER=minimax).
 *
 *   env.AI.run('minimax/music-2.6', { prompt, lyrics, format:'mp3' })
 *     -> { result:{ audio:'https://...mp3' }, state:'Completed' }
 * Docs: https://developers.cloudflare.com/ai/models/minimax/music-2.6/
 * $0.15 per track. It returns no word timestamps, so `words` is null and the
 * lyric view uses estimated line timing; the track length is read from the
 * MP3 itself. The direct MiniMax API is closed to new accounts, so the Workers
 * AI binding (`AI` in wrangler.jsonc) is the only route.
 *
 * Not exercised against the live binding in this repo.
 */

import { sniffAudio } from '../multipart.js';
import { SongProviderError } from './errors.js';
import { mp3DurationMs } from './mp3.js';

export const name = 'minimax';

const MODEL = 'minimax/music-2.6';
const COST_MICROS = 150000;
const MAX_AUDIO_BYTES = 12 * 1024 * 1024;
const MIN_AUDIO_BYTES = 20 * 1024;
const TAGS = { verse: '[Verse]', chorus: '[Chorus]', bridge: '[Bridge]', outro: '[Outro]' };

export function ready() {
    return { ok: true };
}

/** Free-text style prompt (max 2000 chars): the global styles plus the plan's length. */
export function minimaxPrompt(spec) {
    const positive = (spec?.styles?.positive || []).join(', ');
    const avoid = (spec?.styles?.negative || []).join(', ');
    const seconds = Math.round((spec?.totalMs || 88000) / 1000);
    return `${positive}. About ${seconds} seconds, with a short instrumental intro. Avoid: ${avoid}.`.slice(0, 2000);
}

/** Lyrics with structure tags, one sung line per row (max 3500 chars). */
export function minimaxLyrics(lyrics) {
    const rows = ['[Intro]'];
    for (const section of lyrics?.sections || []) {
        rows.push(TAGS[section.kind] || '[Verse]');
        for (const line of section.lines || []) rows.push(line.sing || line.text);
    }
    return rows.join('\n').slice(0, 3500);
}

async function aiBinding() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        const ctx = await getCloudflareContext({ async: true });
        if (ctx?.env?.AI) return ctx.env.AI;
    } catch {
        // Not on Workers.
    }
    return null;
}

function classify(error) {
    const message = String(error?.message || error || '');
    const make = (code, text, retryable) => new SongProviderError(code, `Workers AI: ${text}`, { cause: error, retryable });
    if (/flag|sensitive|moderat|policy|unsafe/i.test(message)) return make('rejected', 'content rejected');
    if (/balance|quota|credit|billing/i.test(message)) return make('quota', 'out of credit');
    if (/auth|permission|forbidden|unauthori[sz]ed|\b40[13]\b/i.test(message)) return make('auth', 'binding or account not allowed');
    if (/rate|limit|capacity|overload|busy|\b429\b|\b503\b/i.test(message)) return make('busy', 'rate limited or busy');
    if (/time.?out|abort/i.test(message)) return make('timeout', 'timed out');
    return make('failed', 'generation failed', true);
}

async function audioBytes(out, signal, fetchImpl) {
    const direct = out?.result?.audio ?? out?.audio ?? out?.result ?? out;
    if (direct instanceof Uint8Array) return direct;
    if (direct instanceof ArrayBuffer) return new Uint8Array(direct);
    if (direct && typeof direct.getReader === 'function') return new Uint8Array(await new Response(direct).arrayBuffer());
    if (typeof direct === 'string' && /^https:\/\//i.test(direct)) {
        const res = await fetchImpl(direct, { signal });
        if (!res.ok) throw new SongProviderError('failed', `Audio download failed (${res.status}).`, { retryable: true, status: res.status });
        const declared = Number(res.headers.get('content-length')) || 0;
        if (declared > MAX_AUDIO_BYTES) throw new SongProviderError('failed', 'Audio file is too large.', { retryable: false });
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.length > MAX_AUDIO_BYTES) throw new SongProviderError('failed', 'Audio file is too large.', { retryable: false });
        return bytes;
    }
    return null;
}

function abortable(promise, signal) {
    if (!signal) return promise;
    return new Promise((resolve, reject) => {
        if (signal.aborted) {
            reject(new SongProviderError('timeout', 'Workers AI call aborted.'));
            return;
        }
        const onAbort = () => reject(new SongProviderError('timeout', 'Workers AI call aborted.'));
        signal.addEventListener('abort', onAbort, { once: true });
        promise.then(
            (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
            (error) => { signal.removeEventListener('abort', onAbort); reject(error); },
        );
    });
}

/**
 * @param {object} args
 * @param {object} args.lyrics  LyricsDoc
 * @param {object} args.spec    styles.buildSpec() output
 * @param {AbortSignal} [args.signal]
 * @param {{run:Function}} [args.ai]  injected in tests; defaults to the Workers AI binding
 * @param {typeof fetch} [args.fetch] injected in tests
 */
export async function render({ lyrics, spec, signal, ai, fetch: fetchImpl = globalThis.fetch } = {}) {
    const binding = ai || (await aiBinding());
    if (!binding) throw new SongProviderError('auth', 'The Workers AI binding (AI) is not available.', { retryable: false });

    let bytes;
    try {
        const out = await abortable(
            binding.run(MODEL, { prompt: minimaxPrompt(spec), lyrics: minimaxLyrics(lyrics), format: 'mp3' }),
            signal,
        );
        bytes = await audioBytes(out, signal, fetchImpl);
    } catch (error) {
        if (error instanceof SongProviderError) throw error;
        throw classify(error);
    }
    if (!bytes || bytes.length < MIN_AUDIO_BYTES || !sniffAudio(bytes)) {
        throw new SongProviderError('failed', 'Workers AI returned no usable audio.', { retryable: true });
    }

    return {
        audio: bytes,
        contentType: sniffAudio(bytes) === 'audio/wav' ? 'audio/wav' : 'audio/mpeg',
        ext: sniffAudio(bytes) === 'audio/wav' ? 'wav' : 'mp3',
        durationMs: mp3DurationMs(bytes) || spec?.totalMs || 0,
        words: null,
        providerRef: MODEL,
        costMicros: COST_MICROS,
    };
}
