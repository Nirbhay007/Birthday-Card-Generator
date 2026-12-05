import { decodeClaims, encodeClaims, verifyToken } from "../src/lib/signedToken.js";

/**
 * Edge half of the live party room: authenticates a WebSocket upgrade and hands
 * it to the card's PartyRoom Durable Object. Route handlers cannot return a 101,
 * so worker.js calls this before OpenNext. party/dev-worker.js reuses it so
 * local dev and QA exercise the same checks.
 *
 * Contract with the room (party/PartyRoom.js):
 *  - The DO is `env.PARTY_ROOM.idFromName(cardId)`.
 *  - The DO is only ever handed the verified claims, in the `x-party-claims`
 *    request header as encodeClaims(claims) (base64url JSON, because nicknames
 *    are not header-safe). Read it with readPartyClaims(); a client-supplied
 *    copy of the header is always overwritten here.
 *  - The forwarded request is `GET https://party.internal/ws` with the original
 *    Upgrade / Sec-WebSocket-* headers. The DO answers 101 and selects the
 *    `bgen-party.v1` subprotocol (it is added here if the DO forgets).
 */

export const PARTY_WS_PATH_RE = /^\/api\/party\/([A-Za-z0-9_-]{6,40})\/ws$/;
export const PARTY_SUBPROTOCOL = "bgen-party.v1";
export const PARTY_TOKEN_SCOPE = "party.v1";
export const PARTY_CLAIMS_HEADER = "x-party-claims";

const TOKEN_PREFIX = "tk.";
const ROOM_URL = "https://party.internal/ws";

function reject(status, error, extraHeaders) {
    return new Response(JSON.stringify({ success: false, error }), {
        status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders },
    });
}

function originsOf(list) {
    const origins = [];
    for (const entry of String(list || "").split(",")) {
        try {
            if (entry.trim()) origins.push(new URL(entry.trim()).origin);
        } catch {
            // A malformed entry only means that origin is not allowed.
        }
    }
    return origins;
}

/**
 * Pages allowed to open a socket: the host serving this request, the site URL,
 * the declared extra production hosts (domain move) and, for the dev worker
 * only, PARTY_ALLOWED_ORIGINS.
 */
function allowedOrigins(env, requestUrl) {
    return new Set([
        requestUrl.origin,
        ...originsOf(env.NEXT_PUBLIC_SITE_URL),
        ...originsOf(env.NEXT_PUBLIC_EXTRA_PRODUCTION_SITES),
        ...originsOf(env.PARTY_ALLOWED_ORIGINS),
    ]);
}

/** Subprotocols offered by the client, and the single `tk.` token among them. */
function offeredProtocols(request) {
    const offered = String(request.headers.get("Sec-WebSocket-Protocol") || "")
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
    const tokens = offered.filter((part) => part.startsWith(TOKEN_PREFIX));
    return {
        hasRoomProtocol: offered.includes(PARTY_SUBPROTOCOL),
        token: tokens.length === 1 ? tokens[0].slice(TOKEN_PREFIX.length) : null,
    };
}

/** Verified claims the worker forwarded, or null (a room must then refuse the socket). */
export function readPartyClaims(request) {
    return decodeClaims(request.headers.get(PARTY_CLAIMS_HEADER));
}

/**
 * → Response (101 on success). `options.secret` overrides env.MEDIA_TOKEN_SECRET
 * (the dev worker supplies its local fallback).
 */
export async function handlePartyUpgrade(request, env, cardId, options = {}) {
    if (!env.PARTY_ROOM) return reject(404, "Not found");

    if (String(request.headers.get("Upgrade") || "").toLowerCase() !== "websocket") {
        return reject(426, "Expected a WebSocket upgrade", { Upgrade: "websocket" });
    }

    // Browsers always send Origin on a socket; its absence means a script.
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    if (!origin || !allowedOrigins(env, url).has(origin)) return reject(403, "Origin not allowed");

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    try {
        const verdict = env.RL_WRITE ? await env.RL_WRITE.limit({ key: `party-ws:${ip}` }) : null;
        if (verdict && verdict.success === false) return reject(429, "Too many attempts");
    } catch {
        // Rate limiting is abuse protection, never a reason to refuse a guest.
    }

    const secret = options.secret ?? env.MEDIA_TOKEN_SECRET;
    if (!secret) return reject(503, "Live party is not available");

    const { hasRoomProtocol, token } = offeredProtocols(request);
    if (!hasRoomProtocol || !token) return reject(401, "Missing party token");
    const claims = await verifyToken(secret, PARTY_TOKEN_SCOPE, token);
    if (!claims || claims.c !== cardId) return reject(401, "Invalid party token");

    const headers = new Headers(request.headers);
    headers.set(PARTY_CLAIMS_HEADER, encodeClaims(claims));
    let response;
    try {
        const room = env.PARTY_ROOM.get(env.PARTY_ROOM.idFromName(cardId));
        response = await room.fetch(new Request(ROOM_URL, { method: "GET", headers }));
    } catch {
        return reject(503, "Live party is not available");
    }

    if (response.status === 101 && !response.headers.get("Sec-WebSocket-Protocol")) {
        const withProtocol = new Headers(response.headers);
        withProtocol.set("Sec-WebSocket-Protocol", PARTY_SUBPROTOCOL);
        return new Response(null, { status: 101, webSocket: response.webSocket, headers: withProtocol });
    }
    return response;
}
