/**
 * Music provider selection. One contract for every provider:
 *
 *   render({ lyrics, spec, signal }) -> { audio:Uint8Array, contentType, ext:'mp3'|'wav',
 *     durationMs, words:[{w,s,e}]|null, providerRef, costMicros }
 *   or throws SongProviderError{ code: rejected|quota|auth|busy|timeout|failed, retryable }
 *
 *   SONG_PROVIDER           elevenlabs (default in production) | mock (default outside production) | minimax
 *   SONG_FALLBACK_PROVIDER  minimax: used on attempt 3 only; unset = no fallback
 *
 * The mock is never picked in production unless SONG_PROVIDER=mock is set
 * explicitly (the dev worker and QA do).
 */

import * as elevenlabs from './elevenlabs.js';
import * as minimax from './minimax.js';
import * as mock from './mock.js';

export { SongProviderError, isSongProviderError, PROVIDER_ERROR_CODES } from './errors.js';

const REGISTRY = { elevenlabs, minimax, mock };

export const FALLBACK_ATTEMPT = 3;

const env = () => (typeof process !== 'undefined' ? process.env : {});

function normalise(value) {
    const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return REGISTRY[v] ? v : '';
}

/** The primary provider for this runtime. */
export function primaryProviderName() {
    const e = env();
    return normalise(e.SONG_PROVIDER) || (e.NODE_ENV === 'production' ? 'elevenlabs' : 'mock');
}

/** The provider for an attempt: the fallback replaces the primary on attempt 3 only. */
export function providerNameFor(attempt = 1) {
    const primary = primaryProviderName();
    const fallback = normalise(env().SONG_FALLBACK_PROVIDER);
    return attempt >= FALLBACK_ATTEMPT && fallback && fallback !== primary ? fallback : primary;
}

export function getProvider(providerName) {
    return REGISTRY[normalise(providerName)] || null;
}

/**
 * Whether new songs can be rendered right now (for `songsAvailable`).
 * @returns {{ok:boolean, provider:string, reason?:string}}
 */
export function providerReadiness() {
    const provider = primaryProviderName();
    const state = REGISTRY[provider].ready();
    return { ok: !!state.ok, provider, ...(state.reason ? { reason: state.reason } : {}) };
}

/**
 * Render one take with the right provider for this attempt.
 * @returns {Promise<object>} the provider result plus `provider` (its name)
 */
export async function renderSong({ lyrics, spec, signal, attempt = 1 }) {
    const providerName = providerNameFor(attempt);
    const result = await REGISTRY[providerName].render({ lyrics, spec, signal });
    return { ...result, provider: providerName };
}
