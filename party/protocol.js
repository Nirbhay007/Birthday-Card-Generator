/**
 * Wire protocol of the live party room. Pure, no imports: PartyRoom.js (the
 * Durable Object), the join route, the browser client and the specs all use
 * this one file, so the two ends cannot drift apart.
 *
 * Every frame is a JSON object of at most 256 bytes with a type key `t`.
 * The only non-JSON frames are the text `ping` (client, every 25 s) and `pong`
 * (answered by the runtime itself, without waking the room).
 *
 * Participant: { p, n, r, s, k } plus `m: 1` while the host has muted them.
 *   p  id inside the room (integer, never reused while the room lives)
 *   n  nickname (2-20 characters, already filtered at join)
 *   r  'h' host (the card's creator) | 'g' guest
 *   s  1 = holds the crown seat (the recipient), else 0
 *   k  colour index 0-11
 *
 * Client to room (`t`):
 *   c  { x, y }  pointer, 0-1 relative to main.bgc-main, 3 decimals, at most 10 Hz
 *   e  { k }     emoji burst, k 0-7 (see EMOJI)
 *   f            confetti burst
 *   o            the crown seat opened the gift (once, crown seat only)
 *   b            the crown seat blew out the candles (once, crown seat only)
 *   p  { c }     clock ping, c = the client's Date.now(); at most 5 per socket
 *   host only:
 *   s            sing together (the room answers S for everyone)
 *   m  { p, on } mute or unmute participant p
 *   k  { p }     remove participant p (banned for the rest of the room)
 *   x            end the party for everyone
 *
 * Room to client (`t`); the sender never receives an echo of c, e, f, o, b:
 *   hi { me, peers, now, cl, opened, blown, sing }  first frame after the socket opens
 *        now = server Date.now(); cl = closing time (ms) or null;
 *        sing = { at } while a song is in progress, else null
 *   j  { u }        a participant joined
 *   l  { p }        a participant left
 *   C  { u:[[p,x,y],...] }  pointers, batched every 66 ms, never your own
 *   E  { p, k }     emoji burst from p
 *   F  { p }        confetti from p
 *   O  { p }        the crown seat opened the gift
 *   B  { p }        the crown seat blew out the candles
 *   S  { at }       sing together: start at server time `at` (ms)
 *   P  { c, s }     clock pong: c echoed, s = server Date.now()
 *   M  { on }       you were muted or unmuted (sent to you only)
 *   K               you were removed (a 4003 close follows)
 *   X  { why }      the party is over ('host' | 'time' | 'empty'); a 4000 close follows
 *
 * Close codes: 4000 ended, 4001 replaced by a newer socket of the same sid,
 * 4003 removed by the host, 4008 policy (flooding, malformed or oversize
 * frames, too many sockets from one network), 4009 room full.
 *
 * Nicknames and messages are never logged.
 */

export const PARTY_PROTOCOL = 'bgen-party.v1';
/** HMAC scope of the join token (the same string worker.js verifies against). */
export const PARTY_TOKEN_SCOPE = 'party.v1';

export const CLOSE = Object.freeze({ ENDED: 4000, REPLACED: 4001, REMOVED: 4003, POLICY: 4008, FULL: 4009 });

export const LIMITS = Object.freeze({
    sockets: 20,
    socketsPerNetwork: 3,
    frameBytes: 256,
    strikes: 3,
    clockPings: 5,
    nicknameMin: 2,
    nicknameMax: 20,
    colors: 12,
    emojis: 8,
    cursorBatchMs: 66,
    singLeadMs: 3000,
    singWindowMs: 60_000,
    // Token buckets: refill per second and burst size.
    cursor: Object.freeze({ perSec: 12, burst: 12 }),
    emoji: Object.freeze({ perSec: 2, burst: 4 }),
    confetti: Object.freeze({ perSec: 0.5, burst: 2 }),
});

/** The emoji bar, indexed by `k` in `e` and `E` frames. */
export const EMOJI = Object.freeze(['🎉', '❤️', '😂', '🥳', '🎂', '👏', '🔥', '🥹']);

const isInt = (value) => Number.isInteger(value) && value >= 0 && value < 1_000_000;

function unit(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) return null;
    return Math.round(value * 1000) / 1000;
}

/**
 * Text frame → { ok: true, msg } or { ok: false, reason }.
 * `host` says whether the sender may use the host-only frames. Values are
 * normalised (pointer coordinates rounded to 3 decimals), so the room can
 * relay `msg` fields as they are.
 */
export function parseClientFrame(text, { host = false } = {}) {
    if (typeof text !== 'string') return { ok: false, reason: 'binary' };
    if (text.length > LIMITS.frameBytes || new TextEncoder().encode(text).length > LIMITS.frameBytes) {
        return { ok: false, reason: 'size' };
    }
    let raw;
    try {
        raw = JSON.parse(text);
    } catch {
        return { ok: false, reason: 'json' };
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.t !== 'string') {
        return { ok: false, reason: 'shape' };
    }

    switch (raw.t) {
        case 'c': {
            const x = unit(raw.x);
            const y = unit(raw.y);
            return x === null || y === null ? { ok: false, reason: 'range' } : { ok: true, msg: { t: 'c', x, y } };
        }
        case 'e':
            return Number.isInteger(raw.k) && raw.k >= 0 && raw.k < LIMITS.emojis
                ? { ok: true, msg: { t: 'e', k: raw.k } }
                : { ok: false, reason: 'range' };
        case 'f':
        case 'o':
        case 'b':
            return { ok: true, msg: { t: raw.t } };
        case 'p':
            return typeof raw.c === 'number' && Number.isFinite(raw.c)
                ? { ok: true, msg: { t: 'p', c: raw.c } }
                : { ok: false, reason: 'range' };
        case 's':
        case 'x':
            return host ? { ok: true, msg: { t: raw.t } } : { ok: false, reason: 'forbidden' };
        case 'm':
            if (!host) return { ok: false, reason: 'forbidden' };
            return isInt(raw.p) && typeof raw.on === 'boolean'
                ? { ok: true, msg: { t: 'm', p: raw.p, on: raw.on } }
                : { ok: false, reason: 'range' };
        case 'k':
            if (!host) return { ok: false, reason: 'forbidden' };
            return isInt(raw.p) ? { ok: true, msg: { t: 'k', p: raw.p } } : { ok: false, reason: 'range' };
        default:
            return { ok: false, reason: 'type' };
    }
}

/** Client side: a text frame from the room → the message object, or null. */
export function parseServerFrame(text) {
    if (typeof text !== 'string' || text === 'pong') return null;
    try {
        const msg = JSON.parse(text);
        return msg && typeof msg === 'object' && typeof msg.t === 'string' ? msg : null;
    } catch {
        return null;
    }
}

export function encodeFrame(msg) {
    return JSON.stringify(msg);
}

/** Identity saved on the socket (serializeAttachment) → what peers see. */
export function participantView(identity) {
    const view = { p: identity.p, n: identity.n, r: identity.r, s: identity.s ? 1 : 0, k: identity.k };
    if (identity.mu) view.m = 1;
    return view;
}

/** True for a join-token `sid`: stable per device, never shown to anyone. */
export function isValidSid(value) {
    return typeof value === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(value);
}
