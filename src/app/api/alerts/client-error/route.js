import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { queueAlert } from '@/lib/alerts';
import { SITE_URL } from '@/lib/site';

/**
 * POST /api/alerts/client-error — a crash report from the error boundaries
 * (src/app/error.js, src/app/b/[id]/error.js) that becomes an email to the
 * owner. The endpoint is public, so it is shaped to be a poor spam relay:
 *
 *   - same-origin requests only (Sec-Fetch-Site, else Origin vs this host);
 *   - the body is capped (16 KB) before it is parsed, every field is capped;
 *   - per-visitor limit (RL_PUBLIC) and a global cap on alert emails
 *     (RL_ORDER binding, key alert-email) so a flood of unique errors from
 *     many IPs still cannot turn into a flood of emails or burn the Resend
 *     quota the receipts share;
 *   - throttled by ERROR SIGNATURE (message shape + top stack frame), never by
 *     path: inventing new URLs does not make an error new;
 *   - the title carries a path PATTERN (ids collapsed), and everything that
 *     reaches the email is escaped plain text (lib/alerts.js);
 *   - the email is sent after the response (queueAlert).
 */

// Common benign errors caused by browser translation (Google Translate),
// browser extensions, in-app webviews, network drops, or autoplay policies.
const IGNORED_ERROR_PATTERNS = [
    // External DOM mutations (Google Translate, Grammarly, Password Managers, ChatGPT/Instagram webview)
    /not a child of this node/i,
    /removeChild/i,
    /insertBefore/i,
    /appendChild/i,

    // Layout observer benign notifications
    /ResizeObserver loop/i,

    // Browser extensions
    /chrome-extension:\/\//i,
    /moz-extension:\/\//i,
    /safari-extension:\/\//i,

    // Network interrupts / aborts / ad blockers
    /AbortError/i,
    /operation was aborted/i,
    /NetworkError/i,
    /Failed to fetch/i,
    /Load failed/i,

    // Audio autoplay policy
    /play\(\) failed/i,
    /NotAllowedError/i,

    // Storage restrictions in private/incognito mode
    /QuotaExceededError/i,
];

const MAX_BODY_BYTES = 16 * 1024;
const SIGNATURE_THROTTLE_MS = 30 * 60 * 1000;

/** The browser says the request came from our own pages. */
function isSameOrigin(request) {
    const site = request.headers.get('sec-fetch-site');
    if (site) return site === 'same-origin';
    // Browsers without Fetch Metadata still send Origin on a POST.
    const origin = request.headers.get('origin');
    if (!origin) return false;
    try {
        const host = new URL(origin).host.toLowerCase();
        const own = new Set();
        own.add(new URL(request.url).host.toLowerCase());
        const hostHeader = request.headers.get('host');
        if (hostHeader) own.add(hostHeader.toLowerCase());
        try {
            if (process.env.NEXT_PUBLIC_SITE_URL) own.add(new URL(process.env.NEXT_PUBLIC_SITE_URL).host.toLowerCase());
        } catch { }
        return own.has(host);
    } catch {
        return false;
    }
}

/** Plain, short text: control characters out, capped. */
function clip(value, max) {
    return String(value ?? '')
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]+/g, ' ')
        .slice(0, max);
}

/** '/b/ckx9a2…' → '/b/[id]': long id-like segments collapse, the rest is a short safe path. */
function pathPattern(url) {
    let pathname = '';
    try {
        pathname = url ? new URL(String(url), SITE_URL).pathname : '';
    } catch { }
    const segments = pathname
        .split('/')
        .filter(Boolean)
        .slice(0, 4)
        .map((seg) => (/^[a-z0-9_-]{12,}$/i.test(seg) || /^\d+$/.test(seg) ? '[id]' : seg.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 24)));
    return `/${segments.join('/')}`.slice(0, 80);
}

/** The error's shape: digits, hex runs and quoted values do not make a new error. */
function signatureOf(error, stack) {
    const message = String(error || '')
        .toLowerCase()
        .replace(/0x[0-9a-f]+|[0-9a-f]{8,}/g, '#')
        .replace(/\d+/g, '#')
        .replace(/(["'`]).*?\1/g, '$1$1')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 160);
    const frame = String(stack || '')
        .split('\n')
        .find((line) => /^\s*at\s/.test(line)) || '';
    const fn = frame.replace(/^\s*at\s+/, '').split(/[\s(]/)[0].slice(0, 80);
    return crypto.createHash('sha1').update(`${message}|${fn}`).digest('hex').slice(0, 12);
}

export async function POST(request) {
    try {
        if (!isSameOrigin(request)) {
            return NextResponse.json({ success: false }, { status: 403 });
        }

        const declared = Number(request.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
            return NextResponse.json({ success: false }, { status: 413 });
        }
        const raw = await request.text();
        if (raw.length > MAX_BODY_BYTES) {
            return NextResponse.json({ success: false }, { status: 413 });
        }
        let body = {};
        try {
            body = JSON.parse(raw) || {};
        } catch { }

        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_PUBLIC', `cerr:${ipBucket(ip)}`))) {
            return NextResponse.json({ success: false }, { status: 429 });
        }

        const errorStr = clip(body.error, 300);
        const stackStr = clip(body.stack, 1000);
        const combined = `${errorStr} ${stackStr}`;

        // Filter out known client-side false positives
        if (IGNORED_ERROR_PATTERNS.some((pattern) => pattern.test(combined))) {
            return NextResponse.json({ success: true, ignored: true });
        }

        // Global cap on alert emails, whatever the signatures or IPs.
        if (!(await rateLimit('RL_ORDER', 'alert-email:client-error'))) {
            return NextResponse.json({ success: true, dropped: true });
        }

        const signature = signatureOf(errorStr, stackStr);
        const path = pathPattern(body.url);
        const digest = clip(body.digest, 60);

        queueAlert({
            title: `Page Crash: ${path}`,
            message: [
                `Error: ${errorStr || 'Unknown client/render error'}`,
                digest ? `Next.js digest: ${digest}` : '',
                `Page: ${path}`,
                `Signature: ${signature}`,
            ].filter(Boolean).join('\n'),
            details: stackStr || undefined,
            level: 'critical',
            key: `client-error:${signature}`,
            throttleMs: SIGNATURE_THROTTLE_MS,
        });

        return NextResponse.json({ success: true });
    } catch (err) {
        console.error('Alert reporting error:', err);
        return NextResponse.json({ success: false }, { status: 200 });
    }
}
