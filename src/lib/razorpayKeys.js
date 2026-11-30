/**
 * Razorpay key resolution shared by every payment route.
 *
 * The key id is public by design; the secret never leaves the server. Prefer
 * runtime server env vars (`RAZORPAY_KEY_ID` from Worker `vars` or Cloudflare
 * context) before falling back to build-time `NEXT_PUBLIC_RAZORPAY_KEY_ID` so
 * a dev build can never leak a test key id alongside a live secret.
 *
 * Every route reads the secret through this module (Cloudflare context first,
 * then process.env), so order creation, verify, the webhook and the poll-token
 * routes can never disagree about which secret is live.
 */
const cfContextSymbol = Symbol.for('__cloudflare-context__');

function cleanEnvValue(value) {
    return typeof value === 'string'
        ? value.trim().replace(/^["']|["']$/g, '')
        : '';
}

function cfEnv() {
    return globalThis[cfContextSymbol]?.env || {};
}

/** A server env value: Cloudflare context first, then process.env. */
export function readServerEnv(name) {
    return cleanEnvValue(cfEnv()[name] || process.env[name]);
}

export function resolveRazorpayKeys() {
    const env = cfEnv();
    const keyId = cleanEnvValue(
        env.RAZORPAY_KEY_ID ||
        process.env.RAZORPAY_KEY_ID ||
        env.NEXT_PUBLIC_RAZORPAY_KEY_ID ||
        process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID
    );
    const secret = cleanEnvValue(env.RAZORPAY_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET);
    if (!keyId || !secret) return { keyId: null, secret: null };

    return { keyId, secret };
}

/**
 * The API secret on its own (signature checks and poll tokens need it even
 * when the public key id is missing). Uses resolveRazorpayKeys() first, then
 * falls back to the env directly. '' when unset.
 */
export function resolveRazorpaySecret() {
    return resolveRazorpayKeys().secret || readServerEnv('RAZORPAY_KEY_SECRET');
}

/** Webhook signing secret ('' when the webhook is not configured). */
export function resolveWebhookSecret() {
    return readServerEnv('RAZORPAY_WEBHOOK_SECRET');
}

/**
 * provider:'test' (simulated purchase) is a development affordance. It is
 * never available in a production build unless ALLOW_TEST_PAYMENTS=1 is set
 * explicitly, and it no longer turns on just because a secret is missing.
 */
export function testPaymentsAllowed() {
    return process.env.NODE_ENV !== 'production' || readServerEnv('ALLOW_TEST_PAYMENTS') === '1';
}
