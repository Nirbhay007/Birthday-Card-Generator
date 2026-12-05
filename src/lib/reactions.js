/**
 * Reaction replay: the constants and pure helpers every part of the feature
 * shares (upload tickets, byte sniffing, storage keys, delete tokens).
 *
 * Pure: WebCrypto and one relative import, no `@/` aliases, no Node-only
 * modules, so route handlers, the cleanup job and the specs can all use it.
 *
 * A recipient who agreed to it records up to 15 seconds of themselves opening
 * the card and may send it to the card's creator. The bytes live in a private
 * bucket (reactionStore.js); a Reaction row is the consent record and drives
 * expiry.
 */
import { signToken, verifyToken } from './signedToken.js';

/** HMAC scope of upload tickets (src/lib/signedToken.js). */
export const REACTION_SCOPE = 'reaction.v1';
/** Stored on every row as the record of what the recipient agreed to. */
export const REACTION_CONSENT_VERSION = 'rx-2026-12';

export const REACTION_MAX_MS = 15_000;
/** The recorder stops itself at 15 s; a clip claiming more than this is refused. */
export const REACTION_HARD_MAX_MS = 20_000;
export const REACTION_MIN_MS = 500;
export const REACTION_MAX_BYTES = 8 * 1024 * 1024;
export const REACTION_TICKET_TTL_SEC = 45 * 60;

/** A clip is deleted this many days after it was sent; the owner is reminded 7 days before. */
export const REACTION_RETENTION_DAYS = 30;
export const REACTION_REMINDER_DAYS_BEFORE = 7;
/** The row (no video, no content) outlives the clip by this long, as the consent record. */
export const REACTION_ROW_KEEP_DAYS = 400;
/** How many clips (sent, deleted or not) one card may ever receive. */
export const REACTION_LIFETIME_LIMIT = 10;
/** An upload that never finished, or an object with no row, is swept after this long. */
export const REACTION_ORPHAN_MS = 24 * 60 * 60 * 1000;

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a clip sent at `from` is deleted. */
export function reactionExpiry(from = new Date()) {
    return new Date(from.getTime() + REACTION_RETENTION_DAYS * DAY_MS);
}

/** How many people may record (the owner's "More than one person might open it"): 1 to 3. */
export function reactionLimit(page) {
    const saved = Number(page?.reactionMax);
    return Number.isInteger(saved) ? Math.min(3, Math.max(1, saved)) : 1;
}

// ── Randomness and tokens ───────────────────────────────────────────────────

export function randomHex(bytes) {
    const buffer = new Uint8Array(bytes);
    crypto.getRandomValues(buffer);
    return Array.from(buffer, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sha256Hex(text) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time string compare (the strings here are fixed-length hex hashes). */
export function sameText(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

const NONCE_RE = /^[a-f0-9]{32}$/;

/**
 * An upload ticket for one card: claims { c: cardId, n: single-use nonce,
 * e: expiry }. → { token, nonce, expiresAt }. The nonce becomes
 * Reaction.ticketNonce (unique), which is what makes a ticket single-use.
 */
export async function signReactionTicket(secret, cardId, nowSec = Math.floor(Date.now() / 1000)) {
    const nonce = randomHex(16);
    const e = nowSec + REACTION_TICKET_TTL_SEC;
    const token = await signToken(secret, REACTION_SCOPE, { c: cardId, n: nonce, e });
    return { token, nonce, expiresAt: e * 1000 };
}

/** → { nonce } when the ticket is genuine, unexpired and for this card; otherwise null. */
export async function verifyReactionTicket(secret, token, cardId, nowSec = Math.floor(Date.now() / 1000)) {
    const claims = await verifyToken(secret, REACTION_SCOPE, token, nowSec);
    if (!claims || claims.c !== cardId || typeof claims.n !== 'string' || !NONCE_RE.test(claims.n)) return null;
    return { nonce: claims.n };
}

/** The recipient's delete token: 24 random bytes, hex. Only its SHA-256 is stored. */
export function newDeleteToken() {
    return randomHex(24);
}

export function hashDeleteToken(token) {
    return sha256Hex(token);
}

/** Does `token` (from x-reaction-delete) match the stored hash? */
export async function deleteTokenMatches(token, storedHash) {
    if (typeof token !== 'string' || !/^[a-f0-9]{48}$/.test(token)) return false;
    return sameText(await sha256Hex(token), storedHash);
}

// ── Storage keys ────────────────────────────────────────────────────────────

export const REACTION_ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const KEY_RE = /^reactions\/([A-Za-z0-9_-]{6,40})\/([A-Za-z0-9_-]{6,40})-([a-f0-9]{32})\.(mp4|webm)$/;

/** A fresh row id (24 hex characters; URL- and key-safe). */
export function newReactionId() {
    return randomHex(12);
}

/** reactions/{cardId}/{reactionId}-{32 hex}.{ext}: the suffix makes the key unguessable. */
export function reactionKey(cardId, reactionId, ext) {
    return `reactions/${cardId}/${reactionId}-${randomHex(16)}.${ext}`;
}

/** → { cardId, reactionId, ext } for a key this module made, else null. */
export function parseReactionKey(key) {
    const match = KEY_RE.exec(String(key || ''));
    return match ? { cardId: match[1], reactionId: match[2], ext: match[4] } : null;
}

// ── What the bytes are ──────────────────────────────────────────────────────

const MP4_SCAN_BYTES = 64 * 1024;

function ascii(bytes, offset, length) {
    let out = '';
    for (let i = offset; i < offset + length; i += 1) out += String.fromCharCode(bytes[i]);
    return out;
}

function sniffMp4(bytes) {
    const limit = Math.min(bytes.length, MP4_SCAN_BYTES);
    let offset = 0;
    let sawFtyp = false;
    while (offset + 8 <= limit) {
        let size = ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
        const type = ascii(bytes, offset + 4, 4);
        let header = 8;
        if (size === 1) {
            if (offset + 16 > bytes.length) return null;
            const high = ((bytes[offset + 8] << 24) | (bytes[offset + 9] << 16) | (bytes[offset + 10] << 8) | bytes[offset + 11]) >>> 0;
            const low = ((bytes[offset + 12] << 24) | (bytes[offset + 13] << 16) | (bytes[offset + 14] << 8) | bytes[offset + 15]) >>> 0;
            size = high * 2 ** 32 + low;
            header = 16;
        } else if (size === 0) {
            size = bytes.length - offset;
        }
        // A movie starts with its file-type box.
        if (offset === 0 && type !== 'ftyp') return null;
        if (type === 'ftyp') sawFtyp = true;
        if (sawFtyp && (type === 'moov' || type === 'moof')) return { mime: 'video/mp4', ext: 'mp4' };
        if (size < header) return null;
        offset += size;
    }
    return null;
}

/** EBML variable-length integer at `at` → { value, length } (the length marker stripped), or null. */
function readVint(bytes, at) {
    const first = bytes[at];
    if (!first) return null;
    let length = 1;
    while (length <= 8 && !(first & (0x80 >> (length - 1)))) length += 1;
    if (length > 8 || at + length > bytes.length) return null;
    let value = first & (0xff >> length);
    for (let i = 1; i < length; i += 1) value = value * 256 + bytes[at + i];
    return { value, length };
}

function sniffWebm(bytes) {
    if (bytes.length < 16 || bytes[0] !== 0x1a || bytes[1] !== 0x45 || bytes[2] !== 0xdf || bytes[3] !== 0xa3) return null;
    const size = readVint(bytes, 4);
    if (!size) return null;
    let at = 4 + size.length;
    const end = Math.min(bytes.length, at + size.value, 4096);
    while (at < end) {
        // Element ids keep their marker bits; they are 1 to 4 bytes long.
        let idLength = 1;
        while (idLength <= 4 && !(bytes[at] & (0x80 >> (idLength - 1)))) idLength += 1;
        if (idLength > 4 || at + idLength >= bytes.length) return null;
        let id = 0;
        for (let i = 0; i < idLength; i += 1) id = id * 256 + bytes[at + i];
        const body = readVint(bytes, at + idLength);
        if (!body) return null;
        const start = at + idLength + body.length;
        // DocType (0x4282): "webm", not "matroska".
        if (id === 0x4282) {
            return body.value === 4 && ascii(bytes, start, 4) === 'webm' ? { mime: 'video/webm', ext: 'webm' } : null;
        }
        at = start + body.value;
    }
    return null;
}

/**
 * The first bytes of an upload → { mime, ext } for the two formats a browser
 * recorder produces, else null. The stored type always comes from here, never
 * from what the client declared.
 *   MP4   an `ftyp` box first, then `moov` or `moof` within the first 64 KB.
 *   WebM  the EBML header with DocType "webm".
 */
export function sniffVideo(bytes) {
    if (!bytes || bytes.length < 12) return null;
    return sniffMp4(bytes) || sniffWebm(bytes);
}
