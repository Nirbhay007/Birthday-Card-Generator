import crypto from 'crypto';
import { resolveRazorpaySecret } from '@/lib/razorpayKeys';

/**
 * Per-order bearer token for the order-status poller, failure reporting and
 * signed recovery links.
 *
 * Derivation (frozen; links already in buyers' inboxes depend on it):
 *   HMAC-SHA256(RAZORPAY_KEY_SECRET, `poll:<orderId>`)
 * The token is returned only to the browser that created the order, so
 * knowing a bare order id can never fetch an unlock key or write failure data.
 */

function hmacPoll(key, orderId) {
    return crypto.createHmac('sha256', key).update(`poll:${orderId}`).digest('hex');
}

/**
 * pollTokenFor(orderId, secret?) → 64-hex token, or null.
 * Pass the secret the caller already resolved; without one it falls back to
 * the env. An empty secret returns null: an HMAC over '' is forgeable by
 * anyone, so it is never minted as a real token.
 */
export function pollTokenFor(orderId, secret) {
    const key = typeof secret === 'string' ? secret.trim() : resolveRazorpaySecret();
    if (!key || !orderId) return null;
    return hmacPoll(key, String(orderId));
}

/**
 * Whether poll-token routes (status, failure, resume) can run at all.
 * Production without a secret refuses (503). Local keyless dev/QA keeps the
 * historical empty-key derivation so seeded orders can still be exercised
 * (premium-failure.spec computes the same token); no real order can exist
 * there because order creation needs keys.
 */
export function pollTokensAvailable() {
    return !!resolveRazorpaySecret() || process.env.NODE_ENV !== 'production';
}

/** The token a poll-token route should expect for this order, or null. */
export function expectedPollToken(orderId) {
    if (!orderId) return null;
    const secret = resolveRazorpaySecret();
    if (secret) return pollTokenFor(orderId, secret);
    return process.env.NODE_ENV !== 'production' ? hmacPoll('', String(orderId)) : null;
}

/** Constant-time hex/string comparison. False when nothing is expected. */
export function safeEqual(expected, provided) {
    if (typeof expected !== 'string' || !expected) return false;
    if (typeof provided !== 'string' || provided.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < expected.length; i++) {
        diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
    }
    return diff === 0;
}
