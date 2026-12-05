/**
 * Plan ids and their order. Kept in its own tiny module so entitlements.js
 * (imported by the recipient card) doesn't pull the whole pricing catalogue
 * into the recipient bundle. pricing.js re-exports both.
 */
export const PLAN_IDS = ['free', 'vip', 'premiere', 'group'];
export const PLAN_RANK = { free: 0, vip: 1, premiere: 2, group: 3 };
