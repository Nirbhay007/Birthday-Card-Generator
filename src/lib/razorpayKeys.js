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

// The live site. A deployed build that calls itself this host reads and
// writes the production database (Hyperdrive), whatever its worker name.
export const PRODUCTION_SITES = ['https://birthday.nirbhay.online'];

function normalizeSite(value) {
    return typeof value === 'string' ? value.trim().replace(/\/+$/, '').toLowerCase() : '';
}

/**
 * Every host that counts as the live site: PRODUCTION_SITES plus the
 * comma-separated NEXT_PUBLIC_EXTRA_PRODUCTION_SITES (set it to the new
 * domain before moving, so the test-keys-on-production guard keeps working
 * while both hosts are live).
 */
export function productionSites() {
    const extra = readServerEnv('NEXT_PUBLIC_EXTRA_PRODUCTION_SITES').split(',');
    return [...PRODUCTION_SITES, ...extra].map(normalizeSite).filter(Boolean);
}

function isProductionSite() {
    const site = normalizeSite(readServerEnv('NEXT_PUBLIC_SITE_URL'));
    return process.env.NODE_ENV === 'production' && (!site || productionSites().includes(site));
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

/** True for a Razorpay test-mode key id (rzp_test_…). */
export function isTestKeyId(keyId) {
    return /^rzp_test_/.test(String(keyId || ''));
}

/**
 * A deployed build that serves the production site with Razorpay TEST keys
 * (the dev worker in wrangler.jsonc shares the production Hyperdrive and
 * NEXT_PUBLIC_SITE_URL). A test-card payment there would grant real plans and
 * real magic links on production rows, so order creation and verification
 * refuse to run. Local dev (NODE_ENV development) and QA (its own site URL)
 * are never affected.
 */
export function testKeysOnProductionSite() {
    if (!isProductionSite()) return false;
    const keyId = readServerEnv('RAZORPAY_KEY_ID') || readServerEnv('NEXT_PUBLIC_RAZORPAY_KEY_ID');
    return isTestKeyId(keyId);
}

export const TEST_KEYS_ON_PRODUCTION_ERROR = 'Payments are switched off on this test deployment. It shares the live database, so test payments cannot unlock anything here.';

/**
 * provider:'test' (simulated purchase) is a development affordance. It is
 * never available in a production build unless ALLOW_TEST_PAYMENTS=1 is set
 * explicitly, and it no longer turns on just because a secret is missing.
 * Even with ALLOW_TEST_PAYMENTS=1 it stays off on a build that serves the
 * production site (it would upgrade production cards for free).
 */
export function testPaymentsAllowed() {
    if (process.env.NODE_ENV !== 'production') return true;
    return readServerEnv('ALLOW_TEST_PAYMENTS') === '1' && !isProductionSite();
}
