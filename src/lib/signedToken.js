/**
 * Short-lived signed tokens (HMAC-SHA256) for things that must not be guessable
 * and must expire: reaction upload tickets (scope `reaction.v1`) and live-party
 * join tokens (scope `party.v1`).
 *
 * Pure WebCrypto and no imports, so the same file runs in Next route handlers
 * (Node or workerd), worker.js and party/upgrade.js. Nothing here touches the
 * network or the database.
 *
 * Token = `<base64url(JSON claims)>.<base64url(HMAC)>`; every character is a
 * valid HTTP token character, so it can ride in a Sec-WebSocket-Protocol value
 * without touching a URL (Worker logs keep URLs). The MAC covers the scope as
 * well as the claims, so a token minted for one purpose never verifies for
 * another. Claims carry their own expiry as `e` (epoch seconds).
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const MAX_TOKEN_LENGTH = 2048;
const MIN_SECRET_LENGTH = 16;

/**
 * Local-only fallback so `next dev` and the party dev worker work with zero
 * setup. mediaTokenSecret() never returns it when NODE_ENV is "production",
 * and the party dev worker is never deployed.
 */
export const DEV_MEDIA_TOKEN_SECRET = 'bgen-dev-only-media-token-secret';

function toBase64Url(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
    if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) return null;
    try {
        const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        return bytes;
    } catch {
        return null;
    }
}

/** JSON claims → base64url text (UTF-8, no padding). */
export function encodeClaims(claims) {
    return toBase64Url(encoder.encode(JSON.stringify(claims)));
}

/** Inverse of encodeClaims; null for anything that is not a JSON object. */
export function decodeClaims(text) {
    const bytes = fromBase64Url(text);
    if (!bytes) return null;
    try {
        const value = JSON.parse(decoder.decode(bytes));
        return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch {
        return null;
    }
}

const keyCache = new Map(); // secret → Promise<CryptoKey>

function hmacKey(secret) {
    let key = keyCache.get(secret);
    if (!key) {
        if (keyCache.size >= 4) keyCache.clear();
        key = crypto.subtle.importKey(
            'raw',
            encoder.encode(secret),
            { name: 'HMAC', hash: 'SHA-256' },
            false,
            ['sign', 'verify'],
        );
        keyCache.set(secret, key);
    }
    return key;
}

function usableSecret(secret) {
    return typeof secret === 'string' && secret.length >= MIN_SECRET_LENGTH;
}

function signedPart(scope, payload) {
    return encoder.encode(`${scope}\n${payload}`);
}

/**
 * → token string. `claims` must include `e` (expiry, epoch seconds) for
 * verifyToken to accept it. Throws when the secret is missing or too short:
 * a route that cannot sign should fail loudly, not mint a forgeable token.
 */
export async function signToken(secret, scope, claims) {
    if (!usableSecret(secret)) throw new Error('MEDIA_TOKEN_SECRET is not set');
    if (!scope || typeof scope !== 'string') throw new Error('A token scope is required');
    const payload = encodeClaims(claims);
    const mac = await crypto.subtle.sign('HMAC', await hmacKey(secret), signedPart(scope, payload));
    return `${payload}.${toBase64Url(new Uint8Array(mac))}`;
}

/**
 * → the claims object when the token is genuine, in scope and unexpired;
 * otherwise null (never throws). The MAC is checked with crypto.subtle.verify,
 * which compares in constant time.
 */
export async function verifyToken(secret, scope, token, nowSec = Math.floor(Date.now() / 1000)) {
    if (!usableSecret(secret) || !scope) return null;
    if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return null;

    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const mac = fromBase64Url(parts[1]);
    if (!mac) return null;

    let genuine = false;
    try {
        genuine = await crypto.subtle.verify('HMAC', await hmacKey(secret), mac, signedPart(scope, parts[0]));
    } catch {
        return null;
    }
    if (!genuine) return null;

    const claims = decodeClaims(parts[0]);
    if (!claims || typeof claims.e !== 'number' || !(claims.e > nowSec)) return null;
    return claims;
}

/**
 * The signing secret ('' when none is configured, which callers must treat as
 * "feature unavailable"). Same lookup order as razorpayKeys.js: the Cloudflare
 * context env first, then process.env.
 */
export function mediaTokenSecret() {
    const fromContext = globalThis[Symbol.for('__cloudflare-context__')]?.env?.MEDIA_TOKEN_SECRET;
    const fromProcess = typeof process !== 'undefined' ? process.env?.MEDIA_TOKEN_SECRET : '';
    const secret = String(fromContext || fromProcess || '').trim();
    if (secret) return secret;
    return typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production'
        ? DEV_MEDIA_TOKEN_SECRET
        : '';
}
