/**
 * Birthday Pass key format (isomorphic: no Node APIs, safe in client code).
 *
 * A pass is a paid PremiumOrder (tier 'pass') whose `unlockToken` is
 * `pass_<48 hex>` (192 bits of crypto.randomBytes, minted by
 * mintUnlockToken('pass') in lib/grants.js). The prefix keeps it apart from
 * the Love Letter's `unlock_…` keys on purpose: /api/premium/verify
 * provider:'key' only accepts `unlock_…`, so a pass key can never open a
 * universe, and a universe key can never redeem on a card.
 */
export const PASS_KEY_PREFIX = 'pass_';
export const PASS_KEY_RE = /^pass_[0-9a-f]{48}$/;

/** localStorage key holding this browser's pass key (client only). */
export const PASS_STORAGE_KEY = 'bgen-pass-v1';

export function isPassKey(value) {
    return typeof value === 'string' && PASS_KEY_RE.test(value);
}
