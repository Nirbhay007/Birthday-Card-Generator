/**
 * Rate limiting that actually works on Cloudflare Workers.
 *
 * In-memory Maps live in one isolate, and production traffic is spread over
 * many isolates and colos, so per-isolate counters never stop a distributed
 * or parallel client. In production we use Workers Rate Limiting bindings
 * (declared under `ratelimits` in wrangler.jsonc). Locally (next dev, QA) the
 * bindings don't exist, so we fall back to a per-process Map with the same
 * limits — good enough for tests, never relied on in production.
 *
 * Bindings (wrangler.jsonc, top level AND env.dev — they are not inherited):
 *   RL_CREATE  card creation                         10 / 60 s
 *   RL_WRITE   card edits, delivery, group wishes    30 / 60 s
 *   RL_UPLOAD  photo / voice / audio uploads         30 / 60 s
 *   RL_ORDER   payment order creation / resume       12 / 60 s
 *   RL_PUBLIC  reactions, analytics, client alerts  120 / 60 s
 *   RL_SONG    song drafts, lyrics and takes          6 / 60 s
 *
 * Fail-open: if the binding throws, the request is allowed. Rate limiting is
 * abuse protection, never a reason to break checkout or card creation.
 */

export const RATE_LIMITS = {
    RL_CREATE: { limit: 10, periodSec: 60 },
    RL_WRITE: { limit: 30, periodSec: 60 },
    RL_UPLOAD: { limit: 30, periodSec: 60 },
    RL_ORDER: { limit: 12, periodSec: 60 },
    RL_PUBLIC: { limit: 120, periodSec: 60 },
    RL_SONG: { limit: 6, periodSec: 60 },
};

/**
 * Stable per-visitor key. IPv4 as-is; IPv6 collapsed to its /64 prefix, since
 * one subscriber usually owns a whole /64 and can rotate addresses inside it.
 */
export function ipBucket(ip) {
    if (typeof ip !== 'string' || !ip) return 'unknown';
    if (!ip.includes(':')) return ip;
    // IPv4-mapped IPv6 (::ffff:1.2.3.4) → the IPv4 address.
    const mapped = ip.match(/::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
    if (mapped) return mapped[1];
    const expanded = expandIpv6(ip);
    return expanded ? `${expanded.slice(0, 4).join(':')}::/64` : ip.toLowerCase();
}

function expandIpv6(ip) {
    const lower = ip.toLowerCase().split('%')[0];
    const parts = lower.split('::');
    if (parts.length > 2) return null;
    const head = parts[0] ? parts[0].split(':') : [];
    const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
    const missing = 8 - head.length - tail.length;
    if (parts.length === 1 && head.length !== 8) return null;
    if (missing < 0) return null;
    const groups = [...head, ...Array(parts.length === 2 ? missing : 0).fill('0'), ...tail];
    if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
    return groups.map((g) => g.replace(/^0+(?=.)/, ''));
}

const memory = new Map(); // `${binding}:${key}` → { count, resetAt }
const MEMORY_MAX_KEYS = 5000;

function memoryLimit(bindingName, key) {
    const cfg = RATE_LIMITS[bindingName] || { limit: 30, periodSec: 60 };
    const now = Date.now();
    const id = `${bindingName}:${key}`;
    const hit = memory.get(id);
    if (!hit || hit.resetAt <= now) {
        if (memory.size >= MEMORY_MAX_KEYS) {
            for (const [k, v] of memory) {
                if (v.resetAt <= now) memory.delete(k);
            }
            if (memory.size >= MEMORY_MAX_KEYS) memory.clear();
        }
        memory.set(id, { count: 1, resetAt: now + cfg.periodSec * 1000 });
        return true;
    }
    hit.count += 1;
    return hit.count <= cfg.limit;
}

/**
 * Only touch the Cloudflare context inside real workerd. Under `next dev`,
 * getCloudflareContext() boots Wrangler's platform proxy, which also swaps
 * Prisma onto the HYPERDRIVE localConnectionString (127.0.0.1:5432) — that
 * would silently move dev/QA traffic off the database they were pointed at.
 */
function isWorkersRuntime() {
    try {
        return typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || '');
    } catch {
        return false;
    }
}

async function getBinding(bindingName) {
    if (!isWorkersRuntime()) return null;
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        const ctx = await getCloudflareContext({ async: true });
        const binding = ctx?.env?.[bindingName];
        return binding && typeof binding.limit === 'function' ? binding : null;
    } catch {
        return null;
    }
}

/**
 * → true when the request is allowed, false when it should get a 429.
 *
 *   const ok = await rateLimit('RL_WRITE', `patch:${ipBucket(getClientIp(request))}`);
 *   if (!ok) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
 *
 * Prefix keys with the route/action so one noisy endpoint doesn't starve
 * another that shares a binding.
 */
export async function rateLimit(bindingName, key) {
    const safeKey = String(key || 'unknown').slice(0, 200);
    const binding = await getBinding(bindingName);
    if (binding) {
        try {
            const { success } = await binding.limit({ key: safeKey });
            return success !== false;
        } catch {
            return true;
        }
    }
    return memoryLimit(bindingName, safeKey);
}
