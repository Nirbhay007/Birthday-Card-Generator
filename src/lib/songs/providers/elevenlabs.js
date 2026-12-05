/**
 * ElevenLabs Music provider.
 *
 * POST {base}/v1/music/detailed?output_format=mp3_44100_128
 *   { composition_plan:{ chunks:[{ text, duration_ms, positive_styles, negative_styles }] },
 *     model_id, with_timestamps:true, sign_with_c2pa:true }
 * -> multipart/mixed: a JSON part (composition plan, song metadata, word
 *    timestamps) and the MP3.
 * Docs: https://elevenlabs.io/docs/api-reference/music/compose-detailed
 *
 * `music_v2` / `music_v2_5` take `chunks` (v1 takes `sections`), with the
 * section name as a `[Name]` first line of each chunk's text; v2 always
 * enforces chunk durations. The word-timestamp item fields are undocumented, so
 * timing.extractWords() reads whatever it finds (see there).
 *
 * Needs ELEVENLABS_API_KEY (a Worker secret). Optional:
 *   ELEVENLABS_MUSIC_MODEL  music_v2 (default) | music_v2_5
 *   ELEVENLABS_API_BASE     a data-residency host, default https://api.elevenlabs.io
 *   SONG_PROVIDER_TIMEOUT_MS  default 240000
 *
 * Not exercised against the live API in this repo (it needs a paid key): the
 * request and error handling follow the published reference.
 */

import { splitDetailedResponse } from '../multipart.js';
import { extractWords } from '../timing.js';
import { SongProviderError } from './errors.js';
import { mp3DurationMs } from './mp3.js';

export const name = 'elevenlabs';

const DEFAULT_BASE = 'https://api.elevenlabs.io';
const OUTPUT_FORMAT = 'mp3_44100_128';
const MIN_AUDIO_BYTES = 20 * 1024;
// $0.15 per generated minute (Creator/Pro credit rate), as micro-dollars per ms.
const MICROS_PER_MS = 2.5;

function config() {
    const apiKey = (process.env.ELEVENLABS_API_KEY || '').trim();
    const base = (process.env.ELEVENLABS_API_BASE || DEFAULT_BASE).trim().replace(/\/+$/, '');
    const model = (process.env.ELEVENLABS_MUSIC_MODEL || 'music_v2').trim();
    const timeoutMs = Math.max(10000, Number(process.env.SONG_PROVIDER_TIMEOUT_MS) || 240000);
    return { apiKey, base, model, timeoutMs };
}

export function ready() {
    const { apiKey } = config();
    return apiKey ? { ok: true } : { ok: false, reason: 'ELEVENLABS_API_KEY is not set' };
}

/** The `composition_plan` body for music_v2 / music_v2_5. */
export function buildCompositionPlan(spec) {
    return {
        chunks: (spec?.chunks || []).map((c) => ({
            text: c.text,
            duration_ms: c.durationMs,
            positive_styles: c.positiveStyles,
            negative_styles: c.negativeStyles,
        })),
    };
}

function vendorStatus(body) {
    const detail = body?.detail;
    if (typeof detail === 'string') return detail.toLowerCase();
    if (detail && typeof detail === 'object' && !Array.isArray(detail)) {
        return String(detail.status || detail.code || detail.type || '').toLowerCase();
    }
    if (typeof body?.status === 'string') return body.status.toLowerCase();
    return '';
}

/** Map an HTTP failure to a SongProviderError. Exported for tests. */
export function classifyHttpError(status, body) {
    const vendor = vendorStatus(body);
    const detail = vendor || null;
    const make = (code, message, retryable) => new SongProviderError(code, `ElevenLabs ${status}: ${message}`, { status, detail, retryable });

    if (/quota|credit|insufficient|payment/.test(vendor) || status === 402) return make('quota', 'out of credits or quota');
    if (/bad_prompt|bad_composition_plan|copyright|content|moderat|unsafe|harm/.test(vendor) && status < 500) {
        return make('rejected', 'content rejected');
    }
    if (status === 401 || status === 403) return make('auth', vendor || 'key rejected or plan has no music access');
    if (status === 429 || /concurrent|rate|busy|capacity|overload/.test(vendor)) return make('busy', vendor || 'rate limited or busy');
    if (status === 408 || status === 504) return make('timeout', 'upstream timeout');
    if (status === 503) return make('busy', vendor || 'service unavailable');
    if (status === 400) return make('failed', vendor || 'bad request', false);
    if (status === 422) return make('failed', 'the composition plan was not accepted', false);
    if (status >= 500) return make('failed', vendor || 'server error', true);
    return make('failed', vendor || 'unexpected response', false);
}

function deadline(signal, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort('timeout'), timeoutMs);
    const onAbort = () => controller.abort('aborted');
    if (signal?.aborted) controller.abort('aborted');
    else signal?.addEventListener('abort', onAbort, { once: true });
    return {
        signal: controller.signal,
        done() {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
        },
    };
}

/**
 * @param {object} args
 * @param {object} args.lyrics  LyricsDoc (used for nothing but to keep the contract; the arrangement is in spec)
 * @param {object} args.spec    styles.buildSpec() output
 * @param {AbortSignal} [args.signal]
 * @param {typeof fetch} [args.fetch]  injected in tests
 */
export async function render({ spec, signal, fetch: fetchImpl = globalThis.fetch } = {}) {
    const { apiKey, base, model, timeoutMs } = config();
    if (!apiKey) throw new SongProviderError('auth', 'ELEVENLABS_API_KEY is not set.');
    if (!spec?.chunks?.length) throw new SongProviderError('failed', 'The song has no arrangement.', { retryable: false });

    const body = {
        composition_plan: buildCompositionPlan(spec),
        model_id: model,
        with_timestamps: true,
        sign_with_c2pa: true,
    };

    const guard = deadline(signal, timeoutMs);
    let res;
    let bytes;
    try {
        res = await fetchImpl(`${base}/v1/music/detailed?output_format=${OUTPUT_FORMAT}`, {
            method: 'POST',
            headers: { 'xi-api-key': apiKey, 'content-type': 'application/json', accept: 'multipart/mixed, audio/mpeg' },
            body: JSON.stringify(body),
            signal: guard.signal,
        });
        if (!res.ok) {
            let parsed = null;
            try {
                parsed = JSON.parse((await res.text()).slice(0, 4000));
            } catch {
                // Not JSON: the status code alone decides.
            }
            throw classifyHttpError(res.status, parsed);
        }
        bytes = new Uint8Array(await res.arrayBuffer());
    } catch (error) {
        if (error instanceof SongProviderError) throw error;
        if (guard.signal.aborted || error?.name === 'AbortError' || error?.name === 'TimeoutError') {
            throw new SongProviderError('timeout', 'ElevenLabs did not answer in time.', { cause: error });
        }
        throw new SongProviderError('failed', 'Could not reach ElevenLabs.', { retryable: true, cause: error });
    } finally {
        guard.done();
    }

    const { json, audio, audioType } = splitDetailedResponse(bytes, res.headers.get('content-type'));
    if (!audio || audio.length < MIN_AUDIO_BYTES) {
        throw new SongProviderError('failed', 'ElevenLabs returned no usable audio.', { retryable: true });
    }

    const durationMs = mp3DurationMs(audio) || spec.totalMs || 0;
    // Plan length settles seconds vs ms: the provider enforces chunk durations.
    const words = extractWords(json, { expectedMs: Math.max(durationMs, spec.totalMs || 0) });
    return {
        audio,
        contentType: audioType && audioType.startsWith('audio/') ? audioType : 'audio/mpeg',
        ext: audioType === 'audio/wav' ? 'wav' : 'mp3',
        durationMs,
        words,
        providerRef: res.headers.get('song-id') || res.headers.get('x-request-id') || null,
        costMicros: Math.round(durationMs * MICROS_PER_MS),
    };
}
