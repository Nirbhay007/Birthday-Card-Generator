/**
 * Cloudflare Turnstile: a bot check on the steps that cost us money before
 * anyone has paid (writing song lyrics).
 *
 *   NEXT_PUBLIC_TURNSTILE_SITE_KEY   public widget key (build environment)
 *   TURNSTILE_SECRET_KEY             Worker secret
 *
 * With no secret set the check is off, so local dev, QA and a first deploy
 * work unchanged. Once the secret is set a missing or bad token is refused.
 * A Cloudflare outage lets people through (fail open): the daily budget and
 * per-network limits in src/lib/songs still bound the spend.
 */

import { readServerEnv } from '@/lib/razorpayKeys';

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 5000;

export function turnstileEnabled() {
    return !!readServerEnv('TURNSTILE_SECRET_KEY');
}

/** @returns {Promise<boolean>} true when the visitor may go on */
export async function verifyTurnstile(token, ip) {
    const secret = readServerEnv('TURNSTILE_SECRET_KEY');
    if (!secret) return true;
    if (typeof token !== 'string' || token.length < 10 || token.length > 2048) return false;
    try {
        const form = new URLSearchParams({ secret, response: token });
        if (ip) form.set('remoteip', ip);
        const res = await fetch(VERIFY_URL, { method: 'POST', body: form, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!res.ok) return true;
        const data = await res.json();
        return data?.success === true;
    } catch (error) {
        console.error('[Turnstile] verification unavailable:', error?.message || error);
        return true;
    }
}
