export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
export { PartyRoom } from "./party/PartyRoom.js";
import openNextWorker from "./.open-next/worker.js";
import { handlePartyUpgrade, PARTY_WS_PATH_RE } from "./party/upgrade.js";

// A schedule may fire several routes; they run side by side.
const CRON_ROUTES = {
    "*/5 * * * *": ["/api/cron/delivery", "/api/cron/songs"],
    "0 * * * *": ["/api/cron/recovery"],
    "0 4 * * *": ["/api/cron/cleanup"],
    "0 5 * * *": ["/api/cron/reminders"],
};

// Fallback when the NEXT_PUBLIC_SITE_URL var is missing (cron and queue calls
// into OpenNext need an absolute URL).
const DEFAULT_SITE_URL = "https://birthday.nirbhay.online";

/**
 * Card pages embed VIP / unlock state, so an edge copy must not outlive the
 * moment a card is upgraded. Purging only reaches the current colo, so this
 * TTL is the cross-colo safety net. Cards get no stale-while-revalidate for
 * the same reason: an expired copy must never be served again.
 */
const CARD_EDGE_TTL_SECONDS = 60;
const MARKETING_EDGE_TTL_SECONDS = 300;
const PUBLIC_STATS_TTL_SECONDS = 300;
const OG_SHORT_TTL_SECONDS = 30;
const OG_STORED_TTL_SECONDS = 86400;
const OG_PNG_FALLBACK_TTL_SECONDS = 3600;

// Edge cache keys are namespaced by the deployed version so cached HTML never
// points at JS chunks a newer build deleted. The id comes from the
// version_metadata binding (wrangler.jsonc), so no manual bump is needed; the
// constant is only the fallback when the binding is missing.
const FALLBACK_CACHE_VERSION = "bgen_20261201_v3";

// Largest legitimate bodies: an 8 MB music upload (plus multipart framing), a
// raw reaction clip (the route itself caps it at 8 MiB) and, for JSON, a card
// create/edit (24 photo URLs and a 2000-char message, about 60 KB at the very
// worst) or a premium order carrying a <= 32000-char snapshot URL.
const UPLOAD_MAX_BODY_BYTES = 10 * 1024 * 1024;
const API_MAX_BODY_BYTES = 128 * 1024;

// Queue consumer: statuses that will never succeed on a retry, and the retry
// back-off step (the nth attempt waits n x this many seconds).
const QUEUE_NO_RETRY_STATUSES = new Set([400, 409, 410, 422]);
const QUEUE_RETRY_SECONDS = 30;

// Response header an API route sets when it changed what a card page renders
// (for example the status route's self-healing grant): the worker purges that
// card's edge copies and strips the header before the client sees it.
const PURGE_CARD_HEADER = "x-bgen-purge-card";

// Card ids are cuids (lowercase alphanumeric, ~25 chars); the range is
// deliberately wider so no real card can ever be rejected.
const CARD_ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const CARD_PATH_RE = /^\/b\/([^/]+)(?:\/add)?\/?$/;
const CARD_PATCH_PATH_RE = /^\/api\/birthday\/([A-Za-z0-9_-]{6,40})\/?$/;
const REACTION_UPLOAD_PATH_RE = /^\/api\/birthday\/[A-Za-z0-9_-]{6,40}\/reactions\/?$/;
// Card-scoped API routes (/api/birthday/<id>/..., /api/party/<id>/...): the id
// segment, whatever it holds, so a malformed one is answered before Prisma.
const API_CARD_SUBPATH_RE = /^\/api\/(?:birthday|party)\/([^/]+)\/[^/]/;

// The only inputs /api/og renders from (src/lib/og.js normalizeOgInput).
const OG_KEY_PARAMS = ["name", "age", "theme", "sender", "plan", "occasion"];

// /pass is not here on purpose: it reads ?key= on the server (a credential) and
// is force-dynamic, and the marketing cache key drops the whole query.
const MARKETING_EXACT_PATHS = new Set([
    "/",
    "/wishes",
    "/ages",
    "/anniversary",
    "/contact",
    "/privacy",
    "/refund-policy",
    "/terms",
    "/songs",
    "/teams",
    "/occasions",
    "/hi",
    "/hinglish",
]);
const MARKETING_PREFIXES = ["/wishes/", "/ages/", "/occasions/", "/tools/", "/hi/", "/hinglish/"];

// One page per intent: the old Hindi wishes hub lives at /hi. Mirrored by a
// redirect in next.config.mjs, which also covers `next dev`.
const HINDI_HUB_PATH_RE = /^\/wishes\/hindi\/?$/;

const BOT_PROBE_EXACT = new Set(["/meta.json", "/xmlrpc.php", "/wp-login.php"]);
const BOT_PROBE_PREFIXES = ["/wp-admin", "/wp-content", "/wp-includes", "/.env", "/.git"];
const BOT_PROBE_EXT_RE = /\.(?:php|asp|aspx|jsp|cgi)$/i;

function isBotProbe(pathname) {
    const p = pathname.toLowerCase();
    return BOT_PROBE_EXACT.has(p) ||
        BOT_PROBE_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`)) ||
        BOT_PROBE_EXT_RE.test(p);
}

function isValidCardId(id) {
    return typeof id === "string" && CARD_ID_RE.test(id);
}

/** Anything under /b/ other than /b/<id> and /b/<id>/add with a plausible id. */
function isMalformedCardPath(pathname) {
    if (!pathname.startsWith("/b/")) return false;
    const match = CARD_PATH_RE.exec(pathname);
    return !match || !isValidCardId(match[1]);
}

/** /api/birthday/<id>/... or /api/party/<id>/... with an implausible id. */
function isMalformedApiCardPath(pathname) {
    const match = API_CARD_SUBPATH_RE.exec(pathname);
    return !!match && !isValidCardId(match[1]);
}

function notFoundResponse(isHead) {
    return new Response(isHead ? null : "Not Found", {
        status: 404,
        headers: { "Cache-Control": "public, max-age=3600" },
    });
}

function apiNotFoundResponse() {
    return new Response(JSON.stringify({ success: false, error: "Not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
}

function getCacheVersion(env) {
    const id = String(env?.CF_VERSION_METADATA?.id || "").replace(/[^A-Za-z0-9_-]/g, "");
    return id || FALLBACK_CACHE_VERSION;
}

function getCacheScope(url, isBypass) {
    if (isBypass) return null;
    const { pathname } = url;
    if (pathname.startsWith("/b/")) return "card";
    if (MARKETING_EXACT_PATHS.has(pathname) || MARKETING_PREFIXES.some((p) => pathname.startsWith(p))) {
        return "marketing";
    }
    if (pathname === "/api/public-stats") return "public-stats";
    if (pathname === "/api/og" && url.searchParams.get("warm") !== "1") return "og";
    return null;
}

/** Next.js decides RSC from this header alone; `_rsc` on its own changes nothing. */
function isRscRequest(request) {
    return request.headers.get("rsc") === "1";
}

function versionedCardUrl(origin, pathname, version) {
    const url = new URL(pathname, origin);
    url.searchParams.set("__cf_v", version);
    return url.toString();
}

/**
 * Builds the Request used as the edge cache key, or null when the request
 * must not be cached. Only inputs that change the response stay in the key:
 * - card pages ignore the whole query (flags like created/viewer/utm are read
 *   client-side, see src/app/b/[id]/page.js) and are never cached as RSC;
 * - marketing pages ignore the query except Next's `_rsc` hash (a digest of
 *   the RSC request headers), which separates RSC payloads from HTML;
 * - /api/og keeps only the inputs it renders from.
 */
function getCacheKey(request, scope, version) {
    const url = new URL(request.url);

    if (isRscRequest(request)) {
        if (scope !== "marketing") return null;
        const rscParam = url.searchParams.get("_rsc");
        // Without the hash Next answers with a redirect to the hashed URL.
        if (!rscParam) return null;
        url.search = "";
        url.searchParams.set("_rsc", rscParam);
        url.searchParams.set("__cf_rsc", "1");
    } else if (scope === "og") {
        const kept = new URLSearchParams();
        for (const name of OG_KEY_PARAMS) {
            const value = url.searchParams.get(name);
            if (value !== null) kept.set(name, value);
        }
        url.search = kept.toString();
    } else {
        url.search = "";
    }
    url.searchParams.set("__cf_v", version);

    return new Request(url.toString(), {
        method: "GET",
        headers: request.headers,
    });
}

/**
 * Purges the edge cache for a card (page and /add page). Cards are only cached
 * as HTML under a query-less key (see getCacheKey), so these two keys are all
 * there is. This reaches the current colo only; the card TTL covers the rest.
 */
function purgeCardCache(id, origin, cache, version) {
    if (!isValidCardId(id) || !origin) return Promise.resolve();
    const targets = [
        versionedCardUrl(origin, `/b/${id}`, version),
        versionedCardUrl(origin, `/b/${id}/add`, version),
    ];
    return Promise.all(targets.map((target) => cache.delete(target).catch(() => { })));
}

/**
 * /api/premium/verify answers with the card it just upgraded (`pageId`).
 */
async function purgeFromVerifyResponse(response, origin, cache, version) {
    try {
        const data = await response.json();
        const pageId = typeof data?.pageId === "string" ? data.pageId : "";
        await purgeCardCache(pageId, origin, cache, version);
    } catch {
        // Ignore malformed payloads — a missed purge only means a stale preview.
    }
}

/**
 * The Razorpay webhook replies `{ ok: true }` and carries the card id in the
 * payment notes, so the id has to come from the (cloned) request body.
 * `revalidatePath()` (backed by the DO tag cache, open-next.config.ts) only
 * invalidates the ISR copy; this Cache API copy in front of it is purged
 * here explicitly.
 */
async function purgeFromWebhookBody(body, origin, cache, version) {
    try {
        const payload = await body.json();
        const payment = payload?.payload?.payment?.entity || {};
        const pageId = typeof payment?.notes?.pageId === "string"
            ? payment.notes.pageId.trim().slice(0, 60)
            : "";
        await purgeCardCache(pageId, origin, cache, version);
    } catch {
        // Ignore malformed payloads.
    }
}

/**
 * PATCH /api/birthday/<id> also answers 200 to `{ cleanFree: true }`, a
 * read-only lookup that changes nothing, so the (cloned) body decides.
 */
async function purgeFromCardPatch(body, id, origin, cache, version) {
    try {
        const payload = await body.json();
        if (payload?.cleanFree) return;
    } catch {
        // Unreadable body: purge anyway, a spare purge is harmless.
    }
    await purgeCardCache(id, origin, cache, version);
}

/** s-maxage, else max-age, from a Cache-Control value (null when absent). */
function ttlFromCacheControl(cacheControl) {
    const match = /(?:^|[\s,])s-maxage=(\d+)/i.exec(cacheControl) ||
        /(?:^|[\s,])max-age=(\d+)/i.exec(cacheControl);
    return match ? Number(match[1]) : null;
}

function expectedContentType(scope, isRsc) {
    if (scope === "card") return "text/html";
    if (scope === "marketing") return isRsc ? "text/x-component" : "text/html";
    if (scope === "public-stats") return "application/json";
    return null;
}

function edgeCachePolicy(response, scope, isRsc) {
    if (response.headers.has("Set-Cookie")) return null;

    const cacheControl = response.headers.get("Cache-Control") || "";
    if (cacheControl.includes("no-store") || cacheControl.includes("private")) return null;
    const originTtl = ttlFromCacheControl(cacheControl);

    if (scope === "og") {
        if (response.status === 302) {
            if (!response.headers.get("Location")) return null;
            // Only a redirect to a stored image says `immutable`. The fallback
            // hops (plain card image, default.png) must expire quickly so the
            // real image takes over once it has been stored.
            const immutable = /(?:^|[\s,])immutable(?:[\s,]|$)/i.test(cacheControl);
            const policyTtl = immutable ? OG_STORED_TTL_SECONDS : OG_SHORT_TTL_SECONDS;
            const ttl = Math.min(policyTtl, originTtl ?? policyTtl);
            return ttl > 0 ? { ttl, swr: immutable ? 60 : 0, stripVary: true } : null;
        }
        if (response.status === 200) {
            if (!(response.headers.get("Content-Type") || "").toLowerCase().startsWith("image/png")) return null;
            const ttl = Math.min(OG_PNG_FALLBACK_TTL_SECONDS, originTtl ?? OG_PNG_FALLBACK_TTL_SECONDS);
            return ttl > 0 ? { ttl, swr: 300, stripVary: true } : null;
        }
        return null;
    }

    if (response.status !== 200) return null;
    if (originTtl === null) return null;

    // Never store an HTML document under an RSC key (or the reverse): a
    // prefetch would get a page, or a page load would get a Flight payload.
    const contentType = (response.headers.get("Content-Type") || "").toLowerCase();
    const expected = expectedContentType(scope, isRsc);
    if (!expected || !contentType.startsWith(expected)) return null;

    if (scope === "card") return { ttl: CARD_EDGE_TTL_SECONDS, swr: 0, stripVary: false };
    if (scope === "marketing") return { ttl: MARKETING_EDGE_TTL_SECONDS, swr: 60, stripVary: false };
    if (scope === "public-stats") return { ttl: PUBLIC_STATS_TTL_SECONDS, swr: 300, stripVary: true };
    return null;
}

/**
 * Builds the edge-cacheable Response copy with an explicit edge TTL and
 * stripped cookies (and stripped Next.js Vary headers on API payloads).
 */
function buildEdgeResponse(response, policy) {
    const headers = new Headers(response.headers);
    headers.set(
        "Cache-Control",
        `public, s-maxage=${policy.ttl}${policy.swr > 0 ? `, stale-while-revalidate=${policy.swr}` : ""}`
    );
    headers.delete("Set-Cookie");
    if (policy.stripVary) {
        headers.delete("Vary");
    }
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

function tooLargeResponse(isUpload) {
    return new Response(
        JSON.stringify({
            success: false,
            error: isUpload ? "That file is too large to upload." : "That request is too large.",
        }),
        {
            status: 413,
            headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
        }
    );
}

/** Reads a body stream, giving up (null) as soon as it passes maxBytes. */
async function readBodyUpTo(stream, maxBytes) {
    const reader = stream.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            reader.cancel().catch(() => { });
            return null;
        }
        chunks.push(value);
    }
    const body = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        body.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return body;
}

/**
 * Rejects oversized write bodies before Next.js buffers them (upload/route.js
 * calls formData() before checking any size). The declared Content-Length is
 * checked first; a body without one (chunked) is read up to the cap here, so
 * `Transfer-Encoding: chunked` is no way around it. Returns a 413 Response,
 * or the Request to hand on.
 */
async function enforceBodyLimit(request, pathname) {
    const isUpload = pathname === "/api/upload" || REACTION_UPLOAD_PATH_RE.test(pathname);
    const maxBytes = isUpload ? UPLOAD_MAX_BODY_BYTES : API_MAX_BODY_BYTES;

    const declared = request.headers.get("content-length");
    if (declared !== null) {
        return Number(declared) <= maxBytes ? request : tooLargeResponse(isUpload);
    }
    if (request.body === null) return request;

    let body;
    try {
        body = await readBodyUpTo(request.body, maxBytes);
    } catch {
        return new Response("Bad Request", { status: 400 });
    }
    if (body === null) return tooLargeResponse(isUpload);
    return new Request(request, { body });
}

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

/** Single-line, bounded text from untrusted input (paths, user agents). */
function plainText(value, maxLength) {
    return String(value ?? "")
        .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]+/g, " ")
        .trim()
        .slice(0, maxLength);
}

const recentEdgeAlerts = new Map();
const EDGE_ALERT_THROTTLE_MS = 10 * 60 * 1000;
const EDGE_ALERT_MAX_KEYS = 50;

async function sendEdgeCrashAlert(env, requestUrl, status, userAgent) {
    try {
        const apiKey = env.RESEND_API_KEY;
        if (!apiKey) return;

        const urlObj = new URL(requestUrl);
        const path = plainText(urlObj.pathname, 120);
        const now = Date.now();
        // One alert per route per window, not per path: a scanner that varies
        // the path must not turn every request into an email.
        const throttleKey = `${status}:${urlObj.pathname.startsWith("/b/") ? "/b/*" : path}`;
        const lastSent = recentEdgeAlerts.get(throttleKey);
        if (lastSent && now - lastSent < EDGE_ALERT_THROTTLE_MS) return;
        if (recentEdgeAlerts.size >= EDGE_ALERT_MAX_KEYS) recentEdgeAlerts.clear();
        recentEdgeAlerts.set(throttleKey, now);

        const toEmail = env.ALERT_TO_EMAIL || "nirbhaysinghbe1@gmail.com";
        const fromEmail = env.ALERT_FROM_EMAIL || "alerts@nirbhay.online";
        const istTime = new Date(now + 5.5 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19) + " IST";
        const safeUrl = escapeHtml(plainText(requestUrl, 300));
        const safeStatus = Number(status) || 500;

        await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                from: fromEmail,
                to: [toEmail],
                subject: `🚨 [CRITICAL] HTTP ${safeStatus} error on ${plainText(path, 80)} — Birthday Generator`,
                html: `
                    <div style="font-family:sans-serif;background:#111;color:#fff;padding:24px;border-radius:8px;">
                        <h2 style="color:#ef4444;margin:0 0 12px;">🚨 Production Page Error Alert</h2>
                        <p><strong>URL:</strong> <a href="${safeUrl}" style="color:#60a5fa;">${safeUrl}</a></p>
                        <p><strong>Status:</strong> HTTP ${safeStatus}</p>
                        <p><strong>Time:</strong> ${escapeHtml(istTime)}</p>
                        <p><strong>User Agent:</strong> ${escapeHtml(plainText(userAgent, 300) || "N/A")}</p>
                        <hr style="border:none;border-top:1px solid #333;margin:16px 0;" />
                        <p style="color:#9ca3af;font-size:12px;">Triggered automatically by Cloudflare Worker crash monitor</p>
                    </div>
                `,
            }),
        });
    } catch {
        // Edge alert must never disrupt traffic
    }
}

const worker = {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const cache = caches.default;
        const cacheVersion = getCacheVersion(env);

        const isGet = request.method === "GET";
        const isHead = request.method === "HEAD";
        const isReadMethod = isGet || isHead;

        // 1. Fast-reject common scanner / CMS probe paths before booting Next.js
        if (isReadMethod && isBotProbe(url.pathname)) {
            return notFoundResponse(isHead);
        }

        // 1a. Live party sockets: route handlers cannot answer a 101, so the
        // upgrade is authenticated and handed to the room here, ahead of the
        // body cap and OpenNext.
        const partyMatch = isGet ? PARTY_WS_PATH_RE.exec(url.pathname) : null;
        if (partyMatch) {
            return handlePartyUpgrade(request, env, partyMatch[1]);
        }

        // 1b. Card ids are validated before anything renders: garbage ids
        // (`/b/%00…`, `/api/party/%00…/join`) would otherwise reach Postgres
        // and come back as 5xx.
        if (isMalformedCardPath(url.pathname)) {
            return notFoundResponse(isHead);
        }
        if (isMalformedApiCardPath(url.pathname)) {
            return apiNotFoundResponse();
        }

        // 1b'. Retired URL, answered without booting Next.js.
        if (isReadMethod && HINDI_HUB_PATH_RE.test(url.pathname)) {
            const target = new URL("/hi", url.origin);
            target.search = url.search;
            return new Response(null, {
                status: 308,
                headers: { Location: target.toString(), "Cache-Control": "public, max-age=3600" },
            });
        }

        // 1c. Cap write bodies before Next.js parses them
        if (!isReadMethod) {
            const limited = await enforceBodyLimit(request, url.pathname);
            if (limited instanceof Response) return limited;
            request = limited;
        }

        const isApi = url.pathname.startsWith("/api/");
        const isBypass = request.headers.has("Authorization") ||
            request.headers.has("x-prerender-revalidate") ||
            request.headers.has("x-isr") ||
            request.headers.get("cache-control")?.includes("no-cache") ||
            url.searchParams.has("vip") ||
            url.searchParams.has("fresh");

        const cacheScope = isReadMethod ? getCacheScope(url, isBypass) : null;
        const cacheKey = cacheScope ? getCacheKey(request, cacheScope, cacheVersion) : null;

        // Razorpay webhooks can mark a card VIP without the client ever calling
        // /api/premium/verify. Clone before Next.js consumes the body.
        const webhookBody = !isReadMethod && url.pathname === "/api/premium/webhook"
            ? request.clone()
            : null;
        const cardPatchMatch = request.method === "PATCH" ? CARD_PATCH_PATH_RE.exec(url.pathname) : null;
        const cardPatchBody = cardPatchMatch ? request.clone() : null;

        // 2. Check Cloudflare Edge Cache for cacheable GET and HEAD requests
        if (cacheKey) {
            try {
                const cached = await cache.match(cacheKey);
                if (cached) {
                    const headers = new Headers(cached.headers);
                    headers.set("cf-worker-cache", "HIT");
                    if (isHead) {
                        cached.body?.cancel?.().catch(() => { });
                        return new Response(null, {
                            status: cached.status,
                            statusText: cached.statusText,
                            headers,
                        });
                    }
                    return new Response(cached.body, {
                        status: cached.status,
                        statusText: cached.statusText,
                        headers,
                    });
                }
            } catch {
                // Ignore cache match error and proceed to worker
            }
        }

        // 3. Delegate to OpenNext Next.js handler (convert cacheable HEAD misses to GET so we warm edge cache once)
        const upstreamRequest = isHead && cacheKey
            ? new Request(request.url, { method: "GET", headers: request.headers })
            : request;
        let response = await openNextWorker.fetch(upstreamRequest, env, ctx);

        // 3b. Monitor user-facing card and home routes for 5xx errors and send instant alerts
        if (response.status >= 500 && (url.pathname.startsWith("/b/") || url.pathname === "/")) {
            ctx.waitUntil(
                sendEdgeCrashAlert(env, request.url, response.status, request.headers.get("user-agent"))
            );
        }

        // 4. Invalidate edge cache when a response says a card changed (any
        // method), or after a card edit / verification / webhook
        const explicitPurgeId = response.headers.get(PURGE_CARD_HEADER);
        if (explicitPurgeId !== null) {
            ctx.waitUntil(purgeCardCache(explicitPurgeId.trim(), url.origin, cache, cacheVersion));
            const headers = new Headers(response.headers);
            headers.delete(PURGE_CARD_HEADER);
            response = new Response(response.body, {
                status: response.status,
                statusText: response.statusText,
                headers,
            });
        } else if (!isReadMethod && isApi && response.status >= 200 && response.status < 300) {
            if (cardPatchBody) {
                ctx.waitUntil(purgeFromCardPatch(cardPatchBody, cardPatchMatch[1], url.origin, cache, cacheVersion));
            } else if (url.pathname === "/api/premium/verify") {
                ctx.waitUntil(purgeFromVerifyResponse(response.clone(), url.origin, cache, cacheVersion));
            } else if (webhookBody) {
                ctx.waitUntil(purgeFromWebhookBody(webhookBody, url.origin, cache, cacheVersion));
            }
        }

        // 5. Cache eligible responses in Cloudflare Edge Cache
        if (cacheKey) {
            const policy = edgeCachePolicy(response, cacheScope, isRscRequest(request));
            if (policy) {
                const edgeResponse = buildEdgeResponse(response.clone(), policy);
                ctx.waitUntil(cache.put(cacheKey, edgeResponse).catch(() => { }));
            }
        }

        if (isHead && cacheKey) {
            response.body?.cancel?.().catch(() => { });
            return new Response(null, {
                status: response.status,
                statusText: response.statusText,
                headers: response.headers,
            });
        }

        return response;
    },

    async scheduled(event, env, ctx) {
        const routes = CRON_ROUTES[event.cron];
        if (!routes) {
            console.warn(`[Cron] Unrecognized cron schedule: ${event.cron}`);
            return;
        }

        const siteUrl = env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL;
        const cronSecret = env.CRON_SECRET || "";

        ctx.waitUntil(Promise.all(routes.map(async (route) => {
            console.log(`[Cron Trigger] Firing ${event.cron} -> ${route}`);

            // Calls OpenNext directly, so cron traffic never passes through the
            // cache, probe, purge and alert logic in fetch() above.
            const request = new Request(`${siteUrl}${route}`, {
                method: "GET",
                headers: {
                    "Authorization": `Bearer ${cronSecret}`,
                },
            });

            try {
                const response = await openNextWorker.fetch(request, env, ctx);
                const text = await response.text();
                console.log(`[Cron Complete] ${route} -> Status ${response.status}: ${text.slice(0, 200)}`);
            } catch (err) {
                console.error(`[Cron Error] ${route} failed:`, err?.message || err);
            }
        })));
    },

    /**
     * Song renders (queue `bgen-songs`, message `{ takeId }`). Request handlers
     * and waitUntil are cut off after 30 s, a queue consumer gets minutes, so
     * the render runs here: each message becomes one internal call to
     * /api/songs/run, answered `{ status, purgeCardId? }`.
     */
    async queue(batch, env, ctx) {
        const siteUrl = env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL;
        const cronSecret = env.CRON_SECRET || "";

        for (const message of batch.messages) {
            const takeId = message.body?.takeId;
            if (!isValidCardId(takeId)) {
                console.error("[Queue] Dropping a message without a valid takeId");
                message.ack();
                continue;
            }

            try {
                const request = new Request(`${siteUrl}/api/songs/run`, {
                    method: "POST",
                    headers: {
                        "Authorization": `Bearer ${cronSecret}`,
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({ takeId }),
                });
                const response = await openNextWorker.fetch(request, env, ctx);

                if (response.ok) {
                    const result = await response.json().catch(() => null);
                    if (typeof result?.purgeCardId === "string") {
                        await purgeCardCache(
                            result.purgeCardId,
                            new URL(siteUrl).origin,
                            caches.default,
                            getCacheVersion(env)
                        );
                    }
                    message.ack();
                } else if (QUEUE_NO_RETRY_STATUSES.has(response.status)) {
                    console.error(`[Queue] /api/songs/run rejected a take for good (${response.status})`);
                    message.ack();
                } else {
                    // 503 means "try again" by contract; auth or deploy hiccups
                    // also keep the message until the dead-letter queue.
                    console.warn(`[Queue] /api/songs/run -> ${response.status}, retrying`);
                    message.retry({ delaySeconds: QUEUE_RETRY_SECONDS * (message.attempts || 1) });
                }
            } catch (err) {
                console.error("[Queue] /api/songs/run failed:", err?.message || err);
                message.retry({ delaySeconds: QUEUE_RETRY_SECONDS * (message.attempts || 1) });
            }
        }
    },
};

export default worker;
