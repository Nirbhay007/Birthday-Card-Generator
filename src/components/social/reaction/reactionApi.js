/**
 * The recipient's calls to the reaction routes (src/app/api/birthday/[id]/
 * reactions/**). Nothing here runs before the recipient taps Send: asking for
 * a ticket and uploading both happen after they watched their clip.
 *
 * Every function resolves to a plain object and never throws:
 *   { ok: true, ... } or { ok: false, code, status, error }
 * `code` is the route's machine code, or 'network' (no answer), 'aborted'
 * (the recipient cancelled). Pure but for fetch/XHR, which are passed in.
 */

import { baseType } from './reactionSupport.js';

const enc = encodeURIComponent;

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
        code: typeof data?.code === 'string' ? data.code : status >= 500 ? 'server_error' : 'failed',
        error: typeof data?.error === 'string' ? data.error : '',
    };
}

/** Permission to send one clip. → { ok, ticket, maxMs, maxBytes } */
export async function requestTicket(cardId, { fetchImpl = fetch } = {}) {
    try {
        const response = await fetchImpl(`/api/birthday/${enc(cardId)}/reactions/ticket`, { method: 'POST', cache: 'no-store' });
        const data = await readJson(response);
        if (!response.ok || !data.success || typeof data.ticket !== 'string') return failure(response.status, data);
        return { ok: true, ticket: data.ticket, maxMs: data.maxMs, maxBytes: data.maxBytes };
    } catch {
        return { ok: false, status: 0, code: 'network', error: '' };
    }
}

/**
 * Upload a clip with progress (fetch cannot report upload progress, XHR can).
 * The body is the raw video; the route decides the type from its bytes.
 * → { promise, abort }; the promise resolves { ok, reactionId, deleteToken, expiresAt }.
 */
export function uploadClip({ cardId, ticket, blob, durationMs, onProgress, XHR = typeof XMLHttpRequest === 'undefined' ? null : XMLHttpRequest }) {
    let xhr = null;
    const promise = new Promise((resolve) => {
        if (!XHR) {
            resolve({ ok: false, status: 0, code: 'network', error: '' });
            return;
        }
        xhr = new XHR();
        xhr.open('POST', `/api/birthday/${enc(cardId)}/reactions`);
        xhr.responseType = 'text';
        xhr.setRequestHeader('x-reaction-ticket', ticket);
        xhr.setRequestHeader('x-reaction-duration', String(Math.round(durationMs)));
        xhr.setRequestHeader('Content-Type', baseType(blob.type));
        if (xhr.upload && onProgress) {
            xhr.upload.onprogress = (event) => {
                if (event.lengthComputable && event.total > 0) onProgress(Math.min(1, event.loaded / event.total));
            };
        }
        xhr.onload = () => {
            let data = {};
            try {
                data = JSON.parse(xhr.responseText || '{}');
            } catch {
                // a gateway error page: handled by the status below
            }
            if (xhr.status >= 200 && xhr.status < 300 && data.success && typeof data.reactionId === 'string') {
                resolve({ ok: true, reactionId: data.reactionId, deleteToken: String(data.deleteToken || ''), expiresAt: data.expiresAt || null });
            } else {
                resolve(failure(xhr.status, data));
            }
        };
        xhr.onerror = () => resolve({ ok: false, status: 0, code: 'network', error: '' });
        xhr.ontimeout = xhr.onerror;
        xhr.onabort = () => resolve({ ok: false, status: 0, code: 'aborted', error: '' });
        xhr.timeout = 120_000;
        xhr.send(blob);
    });
    return { promise, abort: () => { try { xhr?.abort(); } catch { /* already done */ } } };
}

/**
 * Delete the clip this device sent, with the token the route showed once.
 * Always allowed, whatever the feature flag says. 404 means it is already gone.
 */
export async function deleteSentReaction(cardId, { reactionId, deleteToken }, { fetchImpl = fetch } = {}) {
    try {
        const response = await fetchImpl(`/api/birthday/${enc(cardId)}/reactions/${enc(reactionId)}`, {
            method: 'DELETE',
            cache: 'no-store',
            headers: { 'x-reaction-delete': deleteToken || '' },
        });
        if (response.ok || response.status === 404) return { ok: true };
        return failure(response.status, await readJson(response));
    } catch {
        return { ok: false, status: 0, code: 'network', error: '' };
    }
}

/** A plain sentence for a failed ticket or upload. `sender` is already a display name. */
export function sendErrorCopy(code, sender = 'them') {
    switch (code) {
        case 'full': return `${sender} already has all the reactions this card can hold.`;
        case 'sealed': return 'This card is not open yet.';
        case 'off':
        case 'plan':
        case 'kids_look':
        case 'under_18': return 'This card is not asking for a reaction any more.';
        case 'rate_limited': return 'Too many tries. Wait a moment and try again.';
        case 'too_large': return 'That recording is too large to send.';
        case 'unsupported_type': return 'This phone made a video format the card cannot keep.';
        case 'invalid_duration':
        case 'empty': return 'That recording is not the right length.';
        case 'ticket_used': return 'This reaction was already sent.';
        case 'network': return 'No connection. Check your internet and try again.';
        case 'aborted': return '';
        default: return 'We could not send it just now. Try again in a moment.';
    }
}
