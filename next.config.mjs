import { readFileSync } from 'node:fs';
import { PHASE_PRODUCTION_BUILD } from 'next/constants.js';

/**
 * Support contacts are public build-time values (/contact, the legal pages
 * and the footer are static HTML). wrangler.jsonc sets them for the Worker at
 * runtime only, which is too late for static pages, so the build reads the
 * same `vars` when the shell does not set them.
 */
const SUPPORT_KEYS = ['NEXT_PUBLIC_SUPPORT_WHATSAPP', 'NEXT_PUBLIC_SUPPORT_EMAIL'];

function wranglerVars() {
    try {
        const raw = readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8');
        // Drop // and /* */ comments outside strings (JSONC → JSON).
        const json = raw.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, str) => str ?? '');
        const vars = JSON.parse(json)?.vars;
        return vars && typeof vars === 'object' ? vars : {};
    } catch {
        return {};
    }
}

const deployVars = wranglerVars();

// Same value the Worker serves uploads from (R2_PUBLIC_DOMAIN in wrangler.jsonc).
const DEFAULT_R2_PUBLIC_HOSTNAME = 'pub-eeb46e39205c429a834ca24da0e5e4e7.r2.dev';
function hostnameOf(value) {
    try {
        return new URL(String(value)).hostname;
    } catch {
        return '';
    }
}
const r2PublicHostname = hostnameOf(deployVars.R2_PUBLIC_DOMAIN) || DEFAULT_R2_PUBLIC_HOSTNAME;

/**
 * WebSocket origins the live party may connect to (CSP connect-src). WebKit
 * matched 'self' to ws(s) only from 2022, so the site's own host (and any
 * declared extra production host, see razorpayKeys.js PRODUCTION_SITES) is
 * listed explicitly. NEXT_PUBLIC_PARTY_WS_ORIGIN (ws://127.0.0.1:8788 under
 * `next dev`, unset = same origin) is the dev worker; dev also allows it by
 * default.
 */
function partySocketOrigins(isDev) {
    const hosts = [
        deployVars.NEXT_PUBLIC_SITE_URL,
        ...String(process.env.NEXT_PUBLIC_EXTRA_PRODUCTION_SITES || '').split(','),
    ]
        .map((site) => hostnameOf(String(site || '').trim()))
        .filter(Boolean);
    const origins = new Set(hosts.map((host) => `wss://${host}`));
    if (isDev) {
        origins.add('ws://127.0.0.1:8788');
        origins.add('ws://localhost:8788');
    }
    try {
        const custom = new URL(String(process.env.NEXT_PUBLIC_PARTY_WS_ORIGIN || ''));
        if (custom.protocol === 'ws:' || custom.protocol === 'wss:') origins.add(custom.origin);
    } catch {
        // Unset or malformed: same origin.
    }
    return [...origins];
}

const supportEnv = {};
for (const key of SUPPORT_KEYS) {
    const value = String(process.env[key] || deployVars[key] || '').trim();
    if (value) supportEnv[key] = value;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
    env: supportEnv,
    experimental: {
        agentUpgrade: 'security',
    },
    // QA runs a second dev server without clobbering the developer's .next dir.
    distDir: process.env.NEXT_DIST_DIR || '.next',
    // The dev indicator sits in the bottom-left corner, exactly where the card
    // owner toolbar lives. Hide it only for the isolated QA dev server.
    devIndicators: process.env.NEXT_DIST_DIR === '.next-qa' ? false : undefined,
    // Don't advertise the framework version to the world.
    poweredByHeader: false,
    // /_next/image fetches and re-serves any host listed here, so only our own
    // R2 public bucket may be (KeepsakeCard reads card photos through it).
    images: {
        remotePatterns: [
            {
                protocol: 'https',
                hostname: r2PublicHostname,
            },
        ],
    },

    // One page per intent: the Hindi wishes hub moved to /hi (worker.js answers
    // the same URL first in production; this covers `next dev` and QA).
    async redirects() {
        return [{ source: '/wishes/hindi', destination: '/hi', permanent: true }];
    },

    async headers() {
        // Content-Security-Policy notes:
        // - 'unsafe-inline' in script-src is required by Next.js inline
        //   bootstrap scripts and our JSON-LD blocks (App Router nonces would
        //   force every page to render dynamically, killing ISR/CDN caching).
        // - 'wasm-unsafe-eval' + worker-src blob: are required by heic-to,
        //   which compiles WASM and spawns a blob worker for client-side HEIC
        //   conversion. Without them, HEIC photo uploads break silently.
        // - img/media allow `https:` broadly because user media lives on
        //   Cloudflare R2 (custom domain varies per environment);
        //   scripts/frames/connections stay narrowly allow-listed.
        const isDev = process.env.NODE_ENV !== 'production';
        const csp = [
            "default-src 'self'",
            // React's dev-only debugging features need eval(); production
            // never does. Without this, Next's dev overlay reports an eval
            // error on every page and its pill covers fixed UI in QA.
            // cdn.razorpay.com serves the risk-detection bundle loaded by
            // Razorpay's checkout script; without it the checkout logs a CSP
            // error and loses device-risk signals.
            `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''} 'wasm-unsafe-eval' https://checkout.razorpay.com https://cdn.razorpay.com https://www.googletagmanager.com https://static.cloudflareinsights.com https://challenges.cloudflare.com`,
            "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
            "img-src 'self' data: blob: https:",
            "font-src 'self' data: https://fonts.gstatic.com",
            "media-src 'self' blob: https:",
            "worker-src 'self' blob:",
            `connect-src 'self' ${partySocketOrigins(isDev).join(' ')} https://api.razorpay.com https://cdn.razorpay.com https://lumberjack.razorpay.com https://www.google-analytics.com https://region1.google-analytics.com https://cloudflareinsights.com`,
            "frame-src https://api.razorpay.com https://checkout.razorpay.com https://challenges.cloudflare.com",
            "object-src 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "frame-ancestors 'self'",
            "upgrade-insecure-requests",
        ].join('; ');

        return [
            {
                source: '/(.*)',
                headers: [
                    { key: 'Content-Security-Policy', value: csp },
                    // Aligned with frame-ancestors 'self' above.
                    { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
                    { key: 'X-Content-Type-Options', value: 'nosniff' },
                    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
                    // Microphone (candle blowing) and camera (an opt-in reaction
                    // clip) are used on card pages; the rest stay off. Never list
                    // accelerometer or gyroscope here: the foil opening's tilt
                    // needs them (they default to same-origin).
                    { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), usb=()' },
                    { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
                ],
            },
            {
                // /premium URLs carry the unlock key, names and the letter.
                // Only the origin leaves the page (Razorpay's website check
                // still sees our domain). Later rules win for the same key.
                source: '/premium',
                headers: [{ key: 'Referrer-Policy', value: 'strict-origin' }],
            },
            {
                // Reaction clips are user-recorded video: play them, never run them.
                source: '/api/birthday/:id/reactions/:rid/media',
                headers: [{ key: 'Content-Security-Policy', value: "default-src 'none'; sandbox" }],
            },
        ];
    },
};

export default function config(phase) {
    // A production build without any support contact would ship /contact and
    // every "message us" line with nowhere to go.
    if (phase === PHASE_PRODUCTION_BUILD && Object.keys(supportEnv).length === 0) {
        throw new Error(`Set ${SUPPORT_KEYS.join(' or ')} (or keep it in wrangler.jsonc vars) before building for production.`);
    }
    return nextConfig;
}
