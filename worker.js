export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
import openNextWorker from "./.open-next/worker.js";

const CRON_ROUTES = {
    "*/5 * * * *": "/api/cron/delivery",
    "0 * * * *": "/api/cron/recovery",
    "0 4 * * *": "/api/cron/cleanup",
    "0 5 * * *": "/api/cron/reminders",
};

/**
 * Card pages embed VIP / unlock state, so an edge copy must not outlive the
 * moment a card is upgraded. Purging only reaches the current colo, so this
 * TTL is the cross-colo safety net.
 */
const CARD_EDGE_TTL_SECONDS = 60;
const MARKETING_EDGE_TTL_SECONDS = 300;
const PUBLIC_STATS_TTL_SECONDS = 300;
const OG_DEFAULT_TTL_SECONDS = 30;
const OG_STORED_TTL_SECONDS = 86400;
const OG_PNG_FALLBACK_TTL_SECONDS = 3600;
const CACHE_VERSION = "bgen_20261201_v3";

const MARKETING_EXACT_PATHS = new Set([
    "/",
    "/wishes",
    "/ages",
    "/anniversary",
    "/contact",
    "/privacy",
    "/refund-policy",
    "/terms",
]);
const MARKETING_PREFIXES = ["/wishes/", "/ages/"];

const BOT_PROBE_EXACT = new Set(["/meta.json", "/xmlrpc.php", "/wp-login.php"]);
const BOT_PROBE_PREFIXES = ["/wp-admin", "/wp-content", "/wp-includes", "/.env", "/.git"];
const BOT_PROBE_EXT_RE = /\.(?:php|asp|aspx|jsp|cgi)$/i;

function isBotProbe(pathname) {
    const p = pathname.toLowerCase();
    return BOT_PROBE_EXACT.has(p) ||
        BOT_PROBE_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`)) ||
        BOT_PROBE_EXT_RE.test(p);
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

/**
 * Builds a unique cache key Request URL distinguishing standard HTML document requests
 * from Next.js RSC (React Server Component) payloads, while sharing cache across
 * marketing query params (utm_*, fbclid, remix, etc.).
 */
function getCacheKey(request, scope) {
    const url = new URL(request.url);
    const isRsc = request.headers.get("rsc") === "1" ||
        request.headers.get("next-router-prefetch") === "1" ||
        url.searchParams.has("_rsc");

    if (scope === "marketing" || scope === "public-stats") {
        const rscParam = scope === "marketing" ? url.searchParams.get("_rsc") : null;
        url.search = "";
        if (rscParam !== null) {
            url.searchParams.set("_rsc", rscParam);
        }
    }

    if ((scope === "card" || scope === "marketing") && isRsc && !url.searchParams.has("__cf_rsc")) {
        url.searchParams.set("__cf_rsc", "1");
    }
    // Namespace edge cache by deployment version so HTML chunk hashes never mismatch after deploy
    url.searchParams.set("__cf_v", CACHE_VERSION);

    return new Request(url.toString(), {
        method: "GET",
        headers: request.headers,
    });
}

/**
 * Purges edge cache for a card ID across both HTML and RSC representations.
 */
function purgeCardCache(id, origin, cache) {
    if (!id || !origin) return Promise.resolve();
    const targets = [
        `${origin}/b/${id}`,
        `${origin}/b/${id}?__cf_v=${CACHE_VERSION}`,
        `${origin}/b/${id}?__cf_rsc=1`,
        `${origin}/b/${id}?__cf_rsc=1&__cf_v=${CACHE_VERSION}`,
        `${origin}/b/${id}?created=1`,
        `${origin}/b/${id}?created=1&__cf_v=${CACHE_VERSION}`,
        `${origin}/b/${id}?created=1&__cf_rsc=1`,
        `${origin}/b/${id}?created=1&__cf_rsc=1&__cf_v=${CACHE_VERSION}`,
        `${origin}/b/${id}?vip=1`,
        `${origin}/b/${id}?vip=1&__cf_v=${CACHE_VERSION}`,
        `${origin}/b/${id}?vip=1&__cf_rsc=1`,
        `${origin}/b/${id}?vip=1&__cf_rsc=1&__cf_v=${CACHE_VERSION}`,
        `${origin}/b/${id}/add`,
        `${origin}/b/${id}/add?__cf_v=${CACHE_VERSION}`,
        `${origin}/b/${id}/add?__cf_rsc=1`,
        `${origin}/b/${id}/add?__cf_rsc=1&__cf_v=${CACHE_VERSION}`,
    ];
    return Promise.all(targets.map((target) => cache.delete(target).catch(() => { })));
}

/**
 * /api/premium/verify answers with the card it just upgraded (`pageId`).
 */
async function purgeFromVerifyResponse(response, origin, cache) {
    try {
        const data = await response.json();
        const pageId = typeof data?.pageId === "string" ? data.pageId : "";
        await purgeCardCache(pageId, origin, cache);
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
async function purgeFromWebhookBody(body, origin, cache) {
    try {
        const payload = await body.json();
        const payment = payload?.payload?.payment?.entity || {};
        const pageId = typeof payment?.notes?.pageId === "string"
            ? payment.notes.pageId.trim().slice(0, 60)
            : "";
        await purgeCardCache(pageId, origin, cache);
    } catch {
        // Ignore malformed payloads.
    }
}

function edgeCachePolicy(response, scope) {
    if (response.headers.has("Set-Cookie")) return null;

    if (scope === "og") {
        if (response.status === 302) {
            const location = response.headers.get("Location") || "";
            if (!location) return null;
            const ttl = location.endsWith("/og/v1/default.png")
                ? OG_DEFAULT_TTL_SECONDS
                : OG_STORED_TTL_SECONDS;
            return { ttl, swr: 60, stripVary: true };
        }
        if (response.status === 200) {
            return { ttl: OG_PNG_FALLBACK_TTL_SECONDS, swr: 300, stripVary: true };
        }
        return null;
    }

    if (response.status !== 200) return null;

    const cacheControl = response.headers.get("Cache-Control") || "";
    const isCacheable = (cacheControl.includes("s-maxage") || cacheControl.includes("max-age")) &&
        !cacheControl.includes("no-store") &&
        !cacheControl.includes("private");
    if (!isCacheable) return null;

    if (scope === "card") return { ttl: CARD_EDGE_TTL_SECONDS, swr: 300, stripVary: false };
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
    headers.set("Cache-Control", `public, s-maxage=${policy.ttl}, stale-while-revalidate=${policy.swr}`);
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

const recentEdgeAlerts = new Map();
const EDGE_ALERT_THROTTLE_MS = 10 * 60 * 1000;

async function sendEdgeCrashAlert(env, requestUrl, status, userAgent) {
    try {
        const apiKey = env.RESEND_API_KEY;
        if (!apiKey) return;

        const urlObj = new URL(requestUrl);
        const path = urlObj.pathname;
        const now = Date.now();
        const lastSent = recentEdgeAlerts.get(path);
        if (lastSent && now - lastSent < EDGE_ALERT_THROTTLE_MS) return;
        recentEdgeAlerts.set(path, now);

        const toEmail = env.ALERT_TO_EMAIL || "nirbhaysinghbe1@gmail.com";
        const fromEmail = env.ALERT_FROM_EMAIL || "alerts@nirbhay.online";
        const istTime = new Date(now + 5.5 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19) + " IST";

        await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                from: fromEmail,
                to: [toEmail],
                subject: `🚨 [CRITICAL] HTTP ${status} error on ${path} — Birthday Generator`,
                html: `
                    <div style="font-family:sans-serif;background:#111;color:#fff;padding:24px;border-radius:8px;">
                        <h2 style="color:#ef4444;margin:0 0 12px;">🚨 Production Page Error Alert</h2>
                        <p><strong>URL:</strong> <a href="${requestUrl}" style="color:#60a5fa;">${requestUrl}</a></p>
                        <p><strong>Status:</strong> HTTP ${status}</p>
                        <p><strong>Time:</strong> ${istTime}</p>
                        <p><strong>User Agent:</strong> ${userAgent || "N/A"}</p>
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

        // 1. Cron / internal worker triggers bypass cache
        if (request.headers.get("User-Agent") === "Cloudflare-Worker-Cron/1.0") {
            return openNextWorker.fetch(request, env, ctx);
        }

        const isGet = request.method === "GET";
        const isHead = request.method === "HEAD";
        const isReadMethod = isGet || isHead;

        // 1b. Fast-reject common scanner / CMS probe paths before booting Next.js
        if (isReadMethod && isBotProbe(url.pathname)) {
            return new Response(isHead ? null : "Not Found", {
                status: 404,
                headers: { "Cache-Control": "public, max-age=3600" },
            });
        }

        const isApi = url.pathname.startsWith("/api/");
        const isBypass = request.headers.has("Authorization") ||
            request.headers.has("x-prerender-revalidate") ||
            request.headers.has("x-isr") ||
            request.headers.get("cache-control")?.includes("no-cache") ||
            url.searchParams.has("vip") ||
            url.searchParams.has("fresh");

        const cacheScope = isReadMethod ? getCacheScope(url, isBypass) : null;
        const cacheKey = cacheScope ? getCacheKey(request, cacheScope) : null;

        // Razorpay webhooks can mark a card VIP without the client ever calling
        // /api/premium/verify. Clone before Next.js consumes the body.
        const webhookBody = !isReadMethod && url.pathname === "/api/premium/webhook"
            ? request.clone()
            : null;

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
        const response = await openNextWorker.fetch(upstreamRequest, env, ctx);

        // 3b. Monitor user-facing card and home routes for 5xx errors and send instant alerts
        if (response.status >= 500 && (url.pathname.startsWith("/b/") || url.pathname === "/")) {
            ctx.waitUntil(
                sendEdgeCrashAlert(env, request.url, response.status, request.headers.get("user-agent"))
            );
        }

        // 4. Invalidate edge cache on card updates / verification
        if (!isReadMethod && isApi && response.status >= 200 && response.status < 300) {
            const bMatch = url.pathname.match(/^\/api\/birthday\/([a-zA-Z0-9_-]+)/);
            if (bMatch) {
                ctx.waitUntil(purgeCardCache(bMatch[1], url.origin, cache));
            } else if (url.pathname === "/api/premium/verify") {
                ctx.waitUntil(purgeFromVerifyResponse(response.clone(), url.origin, cache));
            } else if (webhookBody) {
                ctx.waitUntil(purgeFromWebhookBody(webhookBody, url.origin, cache));
            }
        }

        // 5. Cache eligible responses in Cloudflare Edge Cache
        if (cacheKey) {
            const policy = edgeCachePolicy(response, cacheScope);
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
        const route = CRON_ROUTES[event.cron];
        if (!route) {
            console.warn(`[Cron] Unrecognized cron schedule: ${event.cron}`);
            return;
        }

        const siteUrl = env.NEXT_PUBLIC_SITE_URL || "https://birthday.nirbhay.online";
        const cronSecret = env.CRON_SECRET || "";
        const url = `${siteUrl}${route}`;

        console.log(`[Cron Trigger] Firing ${event.cron} -> ${route}`);

        const request = new Request(url, {
            method: "GET",
            headers: {
                "Authorization": `Bearer ${cronSecret}`,
                "User-Agent": "Cloudflare-Worker-Cron/1.0",
            },
        });

        ctx.waitUntil(
            openNextWorker.fetch(request, env, ctx).then(async (response) => {
                const text = await response.text();
                console.log(`[Cron Complete] ${route} -> Status ${response.status}: ${text.slice(0, 200)}`);
            }).catch((err) => {
                console.error(`[Cron Error] ${route} failed:`, err?.message || err);
            })
        );
    },
};

export default worker;
