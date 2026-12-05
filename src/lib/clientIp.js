import { ipBucket } from '@/lib/rateLimit';

/**
 * Resolve the client IP used for per-visitor rate limiting.
 *
 * Cloudflare Workers run before the edge proxy re-adds `X-Forwarded-For`, so
 * that header is absent inside the Worker. Reading it (as the routes used to)
 * collapsed every visitor into the same `'unknown'` bucket, turning per-IP
 * limits into one global limit for the entire site.
 *
 * `CF-Connecting-IP` is set by Cloudflare's edge on every request and cannot be
 * forged by the client. The other headers keep the same code working on Vercel
 * and local dev.
 */
export function getClientIp(request) {
    const headers = request?.headers;
    if (!headers) return null;

    for (const name of ['cf-connecting-ip', 'true-client-ip', 'x-real-ip']) {
        const ip = normalizeIp(headers.get(name));
        if (ip) return ip;
    }

    const forwarded = headers.get('x-forwarded-for');
    if (forwarded) {
        // The first entry is the original client for Vercel / standard proxies.
        for (const part of forwarded.split(',')) {
            const ip = normalizeIp(part);
            if (ip) return ip;
        }
    }

    return null;
}

/**
 * Prisma `where` fragment for "rows from the same network as `ip`". IPv4 is an
 * exact (indexable) match. IPv6 is matched by its /64, the unit one subscriber
 * can rotate addresses inside: stored values are RFC 5952 text, so the /64's
 * possible spellings (zero runs compress differently) become a few prefixes.
 * Prefixes can over-match, so callers must confirm with sameIpNetwork().
 */
export function ipNetworkWhere(ip) {
    const bucket = ipBucket(ip);
    if (!bucket.endsWith('::/64')) return { ipAddress: ip };
    const g = bucket.slice(0, -5).split(':'); // 4 groups, leading zeros stripped
    if (g.length !== 4) return { ipAddress: ip };

    const prefixes = new Set([`${g.join(':')}:`]);
    for (let s = 0; s < 4; s++) {
        if (g[s] !== '0') continue;
        const head = g.slice(0, s).join(':');
        // `::` swallowing group s through 3 (and possibly more groups after).
        if (g.slice(s).every((x) => x === '0')) prefixes.add(`${head}::`);
        // `::` ending inside the /64 (e.g. 2001:db8::5:1:2:3 → g2 = 0, g3 = 5).
        for (let e = s + 1; e <= 2; e++) {
            if (g.slice(s, e + 1).every((x) => x === '0')) prefixes.add(`${head}::${g.slice(e + 1).join(':')}:`);
        }
    }
    return { OR: [...prefixes].map((p) => ({ ipAddress: { startsWith: p } })) };
}

/** True when two client IPs share a rate-limit bucket (same IPv4, or same IPv6 /64). */
export function sameIpNetwork(a, b) {
    return typeof a === 'string' && typeof b === 'string' && ipBucket(a) === ipBucket(b);
}

function normalizeIp(value) {
    if (typeof value !== 'string') return null;
    const ip = value.trim();
    if (!ip || ip.length > 45) return null;

    if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip)) {
        const valid = ip.split('.').every((octet) => Number(octet) <= 255);
        return valid ? ip : null;
    }

    // IPv6, including `::1` and IPv4-mapped addresses.
    if (/^[0-9a-f:.]+$/i.test(ip) && ip.includes(':')) return ip;

    return null;
}
