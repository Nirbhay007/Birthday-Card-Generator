/**
 * Birthday Pass, browser side: remember the key, read its status, use it on a card.
 *
 * The pass key (`pass_<48 hex>`) is the whole credential and lives in two
 * places only: the buyer's private /pass?key=… link (also emailed) and this
 * browser's localStorage (PASS_STORAGE_KEY), so a returning buyer is
 * recognised without an account. Nothing here ever logs or tracks the key.
 *
 * Every helper is browser-safe and never throws: storage can be blocked
 * (private tabs, in-app browsers) and the network can drop mid-call.
 */
import { PASS_KEY_RE, PASS_STORAGE_KEY, isPassKey } from '@/lib/passKey';

/** A pass key found anywhere in pasted text (a full /pass link, or the bare key), or ''. */
export function extractPassKey(text) {
    const match = /pass_[0-9a-f]{48}/.exec(typeof text === 'string' ? text : '');
    return match && PASS_KEY_RE.test(match[0]) ? match[0] : '';
}

export function readStoredPass() {
    if (typeof window === 'undefined') return '';
    try {
        const value = window.localStorage.getItem(PASS_STORAGE_KEY) || '';
        return isPassKey(value) ? value : '';
    } catch {
        return '';
    }
}

export function storePass(key) {
    if (!isPassKey(key) || typeof window === 'undefined') return false;
    try {
        window.localStorage.setItem(PASS_STORAGE_KEY, key);
        return true;
    } catch {
        return false;
    }
}

export function forgetPass() {
    if (typeof window === 'undefined') return;
    try {
        window.localStorage.removeItem(PASS_STORAGE_KEY);
    } catch { }
}

/** The private link for a key. `card` carries the card the buyer came from, so /pass can use the pass on it. */
export function passUrl(key, { origin = '', card = '' } = {}) {
    const qs = new URLSearchParams();
    if (isPassKey(key)) qs.set('key', key);
    if (card) qs.set('card', card);
    const query = qs.toString();
    return `${origin}/pass${query ? `?${query}` : ''}`;
}

/**
 * GET /api/pass/status
 * → { state: 'ok', status } | { state: 'invalid' } | { state: 'retry' }
 *   'invalid' = the server answered and the key is not an active pass (unknown,
 *   refunded); 'retry' = no answer about the key (network, database, rate limit):
 *   never treat it as "invalid", never forget the key because of it.
 */
export async function fetchPassStatus(key, { signal } = {}) {
    if (!isPassKey(key)) return { state: 'invalid' };
    try {
        const res = await fetch(`/api/pass/status?key=${encodeURIComponent(key)}`, { cache: 'no-store', signal });
        const data = await res.json().catch(() => null);
        if (res.status === 429 || res.status >= 500 || !data) return { state: 'retry' };
        if (data.expiresAt && typeof data.limit === 'number') return { state: 'ok', status: data };
        return { state: 'invalid' };
    } catch {
        return { state: 'retry' };
    }
}

/* ── Using the pass on a card ─────────────────────────────────────────────── */

function readEditToken(cardId) {
    if (!cardId || typeof window === 'undefined') return '';
    try {
        return window.localStorage.getItem(`bgen_edit_token_${cardId}`) || '';
    } catch {
        return '';
    }
}

/** True when this browser made the card (it holds the edit token that proves it). */
export function canRedeemOn(cardId) {
    return !!readEditToken(cardId);
}

const USED_PREFIX = 'bgen-pass-used:';
const USED_FRESH_MS = 10 * 60 * 1000;

/**
 * 'Covered by your pass' marker for this tab, read by the activation screen.
 * Only a fresh one counts (10 minutes), so a later upgrade of the same card
 * (Premiere to Group, paid) never claims the pass paid for it.
 * → remaining | null
 */
export function readPassUse(cardId) {
    if (!cardId || typeof window === 'undefined') return null;
    try {
        const raw = JSON.parse(window.sessionStorage.getItem(`${USED_PREFIX}${cardId}`) || 'null');
        if (!raw || Date.now() - (Number(raw.at) || 0) > USED_FRESH_MS) return null;
        const n = Number(raw.remaining);
        return Number.isFinite(n) && n >= 0 ? n : null;
    } catch {
        return null;
    }
}

function writePassUse(cardId, remaining) {
    try {
        window.sessionStorage.setItem(`${USED_PREFIX}${cardId}`, JSON.stringify({ remaining, at: Date.now() }));
    } catch { }
}

/**
 * POST /api/pass/redeem with this browser's edit token for the card.
 * → { ok: true, plan, remaining, already }
 *   | { ok: false, error: 'pass_invalid' | 'pass_expired' | 'pass_limit' | 'not_owner' | 'not_found' | 'slow_down' | 'try_again' | 'network', retry? }
 * `already` = the card was Premiere or Group already (nothing was used).
 */
export async function redeemOnCard({ key, cardId }) {
    if (!isPassKey(key)) return { ok: false, error: 'pass_invalid' };
    try {
        const res = await fetch('/api/pass/redeem', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-edit-token': readEditToken(cardId) },
            body: JSON.stringify({ key, cardId }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.ok) {
            // Only a card that really used a slot is "covered by the pass".
            if (!data.already) writePassUse(cardId, Number(data.remaining) || 0);
            return { ok: true, plan: data.plan || 'premiere', remaining: Number(data.remaining) || 0, already: !!data.already };
        }
        const error = typeof data?.error === 'string' ? data.error : res.status >= 500 ? 'try_again' : 'pass_invalid';
        return { ok: false, error, retry: !!data?.retry || res.status >= 500 || res.status === 429 };
    } catch {
        return { ok: false, error: 'network', retry: true };
    }
}

/** Plain-language reason for a failed redeem. */
export function redeemFailureCopy(error) {
    switch (error) {
        case 'pass_expired':
            return 'This pass has ended. Cards you already used it on keep Premiere, but it cannot be used on new ones.';
        case 'pass_limit':
            return 'All the cards on this pass are used. Cards you already used it on keep Premiere.';
        case 'not_owner':
            return 'Open this on the phone where you made the card. It is the one that can prove the card is yours.';
        case 'not_found':
            return 'We could not find that card. It may have been removed.';
        case 'pass_invalid':
            return 'This link is not an active pass. If you paid, message us with your payment ID and we will sort it out.';
        case 'slow_down':
            return 'Too many tries in a row. Wait a minute and try again.';
        default:
            return 'Could not reach the server. Nothing was used. Try again in a moment.';
    }
}
