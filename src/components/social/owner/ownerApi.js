/**
 * The creator's calls to the reaction and social-settings routes, and the small
 * wording helpers their screens share. The card's edit token (this phone's
 * localStorage `bgen_edit_token_<cardId>`) goes in `x-edit-token`.
 *
 * Every call resolves to a plain object and never throws:
 *   { ok: true, ... } or { ok: false, code, status, error }
 * `code` is the route's machine code, or 'network' (no answer) or 'no_key'
 * (this phone does not hold the card's edit key). `error` is the route's plain
 * sentence or '' (use `failureText`).
 */

import { formatWhen } from '../party/partyUtils.js';

const enc = encodeURIComponent;

/** One analytics bucket for every card, not one per card id. */
export const TRACK_PATH = '/b/[id]';

export function readEditToken(cardId) {
    try {
        return window.localStorage.getItem(`bgen_edit_token_${cardId}`) || '';
    } catch {
        return '';
    }
}

async function readJson(response) {
    try {
        return await response.json();
    } catch {
        return {};
    }
}

function failure(status, data) {
    return {
        ok: false,
        status,
        code: typeof data?.code === 'string' ? data.code : status === 429 ? 'rate_limited' : status >= 500 ? 'server_error' : 'failed',
        error: typeof data?.error === 'string' ? data.error : '',
        ...(typeof data?.reason === 'string' ? { reason: data.reason } : null),
    };
}

async function call(cardId, path, { method = 'GET', body, fetchImpl = fetch } = {}) {
    const token = readEditToken(cardId);
    if (!token) return { ok: false, status: 0, code: 'no_key', error: '' };
    let response;
    try {
        response = await fetchImpl(`/api/birthday/${enc(cardId)}${path}`, {
            method,
            cache: 'no-store',
            headers: { 'x-edit-token': token, ...(body === undefined ? null : { 'Content-Type': 'application/json' }) },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
    } catch {
        return { ok: false, status: 0, code: 'network', error: '' };
    }
    const data = await readJson(response);
    return response.ok && data.success ? { ok: true, data } : failure(response.status, data);
}

/** → { ok, reactions: [{ id, createdAt, expiresAt, durationMs, sizeBytes, mime, watchedAt }] }, newest first. */
export async function listReactions(cardId, opts) {
    const result = await call(cardId, '/reactions', opts);
    return result.ok ? { ok: true, reactions: Array.isArray(result.data.reactions) ? result.data.reactions : [] } : result;
}

/**
 * The clip itself as a Blob, for <video src=blob:> and the download link (the
 * route is owner-only, so there is no URL to share or leak). → { ok, blob }
 */
export async function fetchReactionBlob(cardId, reactionId, { fetchImpl = fetch } = {}) {
    const token = readEditToken(cardId);
    if (!token) return { ok: false, status: 0, code: 'no_key', error: '' };
    let response;
    try {
        response = await fetchImpl(`/api/birthday/${enc(cardId)}/reactions/${enc(reactionId)}/media`, {
            cache: 'no-store',
            headers: { 'x-edit-token': token },
        });
    } catch {
        return { ok: false, status: 0, code: 'network', error: '' };
    }
    if (!response.ok) return failure(response.status, await readJson(response));
    try {
        return { ok: true, blob: await response.blob() };
    } catch {
        return { ok: false, status: 0, code: 'network', error: '' };
    }
}

/** Stamps watchedAt once, which also stops the day-23 reminder email. → { ok, watchedAt } */
export async function markWatched(cardId, reactionId, opts) {
    const result = await call(cardId, `/reactions/${enc(reactionId)}`, { ...opts, method: 'PATCH', body: { watched: true } });
    return result.ok ? { ok: true, watchedAt: result.data.watchedAt || null } : result;
}

/** Deletes the clip for good (idempotent). → { ok } */
export async function deleteReaction(cardId, reactionId, opts) {
    const result = await call(cardId, `/reactions/${enc(reactionId)}`, { ...opts, method: 'DELETE' });
    return result.ok ? { ok: true } : result;
}

/** → { ok, social } (see api/birthday/[id]/social/route.js for the shape) */
export async function getSocial(cardId, opts) {
    const result = await call(cardId, '/social', opts);
    return result.ok ? { ok: true, social: result.data.social } : result;
}

/** patch: { reactionAsk?, reactionAdult?: true, reactionMax?: 1-3, partyOff? } → { ok, social } */
export async function patchSocial(cardId, patch, opts) {
    const result = await call(cardId, '/social', { ...opts, method: 'PATCH', body: patch });
    return result.ok ? { ok: true, social: result.data.social } : result;
}

/** A sentence for a failed call: the route's own when it sent one. */
export function failureText(result, fallback = 'That did not work. Try again in a moment.') {
    if (!result || result.ok) return '';
    if (result.code === 'no_key') return 'Open this card on the phone you made it on. That is where its edit key is saved.';
    if (result.code === 'network') return 'No connection. Check it and try again.';
    if (result.code === 'rate_limited') return 'Too many tries. Wait a moment and try again.';
    return result.error || fallback;
}

/** Why the reaction switch cannot be turned on, as a sentence; '' for no block. */
export function blockedText(reason) {
    switch (reason) {
        case 'plan': return 'Reaction videos come with Premiere.';
        case 'kids_look': return 'Reactions are off on children’s looks. Pick another look to turn this on.';
        case 'under_18': return 'Reactions are only for people 18 and over, and this card is for someone younger.';
        case 'adult_required': return 'Tick that they are 18 or older first.';
        default: return '';
    }
}

/** 12400 → "12 s"; never "0 s". */
export function durationLabel(ms) {
    return `${Math.max(1, Math.round((Number(ms) || 0) / 1000))} s`;
}

/** "9:14 PM, 4 Dec" in the creator's own time zone. */
export const whenLabel = formatWhen;

/** "4 Jan" for an ISO date; '' when it is not one. */
export function dayLabel(iso, locale) {
    const ms = new Date(iso).getTime();
    if (!Number.isFinite(ms)) return '';
    try {
        return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(ms));
    } catch {
        return new Date(ms).toISOString().slice(5, 10);
    }
}

/** A safe, readable file name for the saved clip: "meera-birthday-reaction.mp4". */
export function reactionFileName(name, mime) {
    const slug = String(name || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
    return `${slug ? `${slug}-` : ''}birthday-reaction.${/webm/i.test(mime || '') ? 'webm' : 'mp4'}`;
}

/**
 * What the creator card's party row says, from the join window's phase
 * ('off' | 'before' | 'open' | 'after'), the host's room status (the
 * 'bgen:party_status' event, see usePartySocket) and the head count.
 * → { show, title, sub, join: 'none' | 'join' | 'retry' | 'busy' }
 * `join` is which button to offer: "Join as host", "Try again", or none.
 */
export function partyRowView({ phase, status = 'idle', count = 0, opensAt = null }) {
    if (phase === 'off') return { show: false };
    if (status === 'live') {
        return { show: true, title: 'You’re hosting the party', sub: `${count} ${count === 1 ? 'person is' : 'people are'} here, you included`, join: 'none' };
    }
    if (phase === 'after' && status !== 'joining' && status !== 'reconnecting') return { show: false };
    const row = (sub, join) => ({ show: true, title: 'Live party', sub, join });
    if (status === 'joining') return row('Joining…', 'busy');
    if (status === 'reconnecting') return row('Reconnecting…', 'busy');
    if (status === 'ended') return row('The party is over.', 'none');
    if (phase === 'before') return row(opensAt ? `Opens ${whenLabel(opensAt)}` : 'Not open yet', 'none');
    switch (status) {
        case 'unavailable': return row('Live party isn’t available on this connection.', 'retry');
        case 'full': return row('The party is full.', 'retry');
        case 'replaced': return row('You are hosting from another tab.', 'retry');
        case 'lost':
        case 'policy': return row('You were disconnected.', 'join');
        case 'left': return row('You left the party.', 'join');
        case 'closed': return row('The party isn’t open right now.', 'join');
        case 'off': return row('The party room is switched off.', 'none');
        default: return row(opensAt ? 'Open now' : 'Open any time', 'join');
    }
}
