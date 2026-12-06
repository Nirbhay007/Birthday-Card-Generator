'use client';

import { useMemo } from 'react';
import { getTurnstileToken } from '@/lib/turnstileClient';

/**
 * The studio's one door to /api/songs: every call carries the card's edit token
 * (this phone's localStorage bgen_edit_token_<cardId>) as `x-edit-token`, and
 * every answer is normalised to
 *   { ok: true, status, data }
 *   { ok: false, status, code, error, data }   code = the API's refusal code, or
 *                                              'network' when nothing answered
 * so callers branch on `code` and never on a thrown error.
 *
 * Refusals are { success:false, code, error, ...extra } (src/lib/songs/core.js);
 * `data` keeps the extras (invalid_brief → data.errors, lyrics_rejected →
 * data.line / data.verdict, invalid_lyrics → data.errors[]).
 */

export function readEditToken(cardId) {
    if (!cardId || typeof window === 'undefined') return '';
    try {
        return window.localStorage.getItem(`bgen_edit_token_${cardId}`) || '';
    } catch {
        return '';
    }
}

async function call(cardId, path, { method = 'GET', body, signal } = {}) {
    const token = readEditToken(cardId);
    let res;
    try {
        res = await fetch(`/api/songs${path}`, {
            method,
            cache: 'no-store',
            signal,
            headers: {
                ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
                ...(token ? { 'x-edit-token': token } : {}),
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
    } catch (error) {
        if (error?.name === 'AbortError') return { ok: false, status: 0, code: 'aborted', error: '', data: null };
        return { ok: false, status: 0, code: 'network', error: '', data: null };
    }
    const data = await res.json().catch(() => null);
    if (res.ok && data?.success) return { ok: true, status: res.status, data };
    return {
        ok: false,
        status: res.status,
        code: typeof data?.code === 'string' ? data.code : res.status === 429 ? 'rate_limited' : 'server_error',
        error: typeof data?.error === 'string' ? data.error : '',
        data,
    };
}

/** useSongApi(cardId) → the calls below, bound to the card. Stable between renders. */
export function useSongApi(cardId) {
    return useMemo(() => ({
        /** GET /api/songs?cardId → data { song|null, card, languages, limits, availability } */
        load: (signal) => call(cardId, `?cardId=${encodeURIComponent(cardId)}`, { signal }),
        /** POST /api/songs { cardId, brief } → data { song }. Opens or restarts the draft; free. */
        createDraft: (brief) => (async () => call(cardId, '', { method: 'POST', body: { cardId, brief, turnstileToken: await getTurnstileToken() } }))(),
        /** POST /api/songs/<id>/lyrics { nudge } → data { song } */
        rewrite: async (songId, nudge) => call(cardId, `/${songId}/lyrics`, { method: 'POST', body: { nudge, turnstileToken: await getTurnstileToken() } }),
        /** PATCH /api/songs/<id> { lyrics?, style?, consent? } → data { song } */
        save: (songId, patch) => call(cardId, `/${songId}`, { method: 'PATCH', body: patch }),
        /** GET /api/songs/<id> → data { song }  (the poll) */
        poll: (songId, signal) => call(cardId, `/${songId}`, { signal }),
        /** POST /api/songs/<id>/takes → data { take, song } (202) */
        startTake: (songId) => call(cardId, `/${songId}/takes`, { method: 'POST', body: {} }),
        /** POST /api/songs/<id>/publish { takeId } → data { song } */
        publish: (songId, takeId) => call(cardId, `/${songId}/publish`, { method: 'POST', body: { takeId } }),
        /** DELETE /api/songs/<id> → data { deleted:true } */
        remove: (songId) => call(cardId, `/${songId}`, { method: 'DELETE' }),
    }), [cardId]);
}
