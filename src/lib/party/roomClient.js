/**
 * Server-side helpers for the live party room: asking a room who is in it, and
 * the small identity facts the join route puts in a token.
 *
 * Server only (route handlers). The room is a Durable Object that exists only
 * in workerd:
 *   - deployed, and under `npm run preview`: the PARTY_ROOM binding, called by RPC;
 *   - `next dev` and QA: party/dev-worker.js (`wrangler dev`) answers
 *     `GET {PARTY_DEV_ORIGIN}/__dev/status/<cardId>` with the same object.
 * Touching the Cloudflare context under `next dev` would boot Wrangler's
 * platform proxy and move Prisma onto the Hyperdrive string, so it is only
 * used inside real workerd.
 */

export const EMPTY_PARTY_STATUS = Object.freeze({ live: false, count: 0, names: Object.freeze([]), star: false });

function inWorkers() {
    try {
        return typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || '');
    } catch {
        return false;
    }
}

/** Whatever the room (or a confused dev worker) said → the documented shape. */
function normalizeStatus(raw) {
    if (!raw || typeof raw !== 'object') return EMPTY_PARTY_STATUS;
    const names = Array.isArray(raw.names)
        ? raw.names.filter((name) => typeof name === 'string').slice(0, 3).map((name) => name.slice(0, 20))
        : [];
    const count = Number.isInteger(raw.count) && raw.count > 0 ? Math.min(raw.count, 20) : names.length;
    return { live: raw.live === true && count > 0, count, names, star: raw.star === true };
}

/**
 * Who is in a card's room: { live, count, names, star }. `count` excludes the
 * crown seat (the recipient), `names` is at most three of those, `star` says
 * whether the seat is taken. Never throws: an unreachable room is "not live".
 */
export async function getPartyStatus(cardId) {
    if (typeof cardId !== 'string' || !/^[A-Za-z0-9_-]{6,40}$/.test(cardId)) return EMPTY_PARTY_STATUS;

    if (inWorkers()) {
        try {
            const { getCloudflareContext } = await import('@opennextjs/cloudflare');
            const { env } = await getCloudflareContext({ async: true });
            if (!env?.PARTY_ROOM) return EMPTY_PARTY_STATUS;
            return normalizeStatus(await env.PARTY_ROOM.get(env.PARTY_ROOM.idFromName(cardId)).status());
        } catch {
            return EMPTY_PARTY_STATUS;
        }
    }

    const origin = String(process.env.PARTY_DEV_ORIGIN || '').replace(/\/+$/, '');
    if (!origin) return EMPTY_PARTY_STATUS;
    try {
        const response = await fetch(`${origin}/__dev/status/${cardId}`, { cache: 'no-store', signal: AbortSignal.timeout(2000) });
        return response.ok ? normalizeStatus(await response.json()) : EMPTY_PARTY_STATUS;
    } catch {
        return EMPTY_PARTY_STATUS;
    }
}

/**
 * The socket address for a card's room. NEXT_PUBLIC_PARTY_WS_ORIGIN (dev:
 * ws://127.0.0.1:8788) when set, otherwise this site's own origin with the
 * matching scheme. The token never goes in the URL (see signedToken.js).
 */
export function partyWsUrl(request, cardId) {
    const configured = String(process.env.NEXT_PUBLIC_PARTY_WS_ORIGIN || '').trim().replace(/\/+$/, '');
    if (/^wss?:\/\/[^/]+$/.test(configured)) return `${configured}/api/party/${cardId}/ws`;
    const url = new URL(request.url);
    return `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}/api/party/${cardId}/ws`;
}

/** A fresh sid: stable per device once the client keeps it, never shown to anyone. */
export function newSid() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Colour index 0-11 from a sid, stable across rejoins. */
export function colorFor(sid) {
    let hash = 2166136261;
    for (let i = 0; i < sid.length; i += 1) {
        hash ^= sid.charCodeAt(i);
        hash = Math.imul(hash, 16777619) >>> 0;
    }
    return hash % 12;
}

/**
 * An 8-hex tag for the visitor's network: HMAC-SHA256(secret, network) cut
 * short. The room uses it to cap sockets per network and to keep a removed
 * guest out; it cannot be turned back into an address.
 */
export async function ipTag(secret, network) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`party-ip:${network}`)));
    return Array.from(mac.subarray(0, 4), (b) => b.toString(16).padStart(2, '0')).join('');
}
