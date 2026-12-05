/**
 * Helpers shared by the reaction and live-party routes (/api/birthday/[id]/
 * reactions/**, /api/birthday/[id]/social, /api/party/[id]/**): one JSON shape,
 * one owner check, one card lookup, one capped body reader.
 *
 * Responses are `{ success, ... }` and never cached. A refusal carries a
 * machine `code` (what the client switches on) and a plain `error` sentence.
 * The owner is whoever holds the card's edit token (header x-edit-token).
 */
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getEntitlements, isRevealPending, reactionBlock } from '@/lib/entitlements';
import { REACTIONS_LIVE } from '@/lib/features';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { secretsMatch } from '@/lib/secretCompare';

export const CARD_ID_RE = /^[A-Za-z0-9_-]{6,40}$/;

export function respond(body, status = 200, headers = {}) {
    return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export function refuse(status, code, error, extra = {}, headers = {}) {
    return respond({ success: false, code, error, ...extra }, status, headers);
}

export const notFound = () => refuse(404, 'not_found', 'Card not found');
export const notOwner = () => refuse(403, 'not_owner', 'To manage this, open the card on the phone you made it on.');
export const tooMany = () => refuse(429, 'rate_limited', 'Too many attempts. Wait a moment and try again.');
export const legacyLocked = () => refuse(
    403,
    'legacy_card_locked',
    'This card was made before editing links existed, so it cannot be changed from here. Contact support and we will help.',
);

/** `true` when this request exceeds `binding`'s per-network limit. No resolvable IP (local dev) is never limited. */
export async function limited(request, binding, key) {
    const ip = getClientIp(request);
    return !!ip && !(await rateLimit(binding, `${key}:${ipBucket(ip)}`));
}

/** What the gating rules need from a card, plus the owner's token and the social settings. */
export const CARD_FIELDS = {
    id: true,
    plan: true,
    isVip: true,
    isVipPro: true,
    isGroup: true,
    theme: true,
    occasion: true,
    age: true,
    revealAt: true,
    birthdayDate: true,
    editToken: true,
    recipientName: true,
    senderName: true,
    reactionAsk: true,
    reactionAdultAt: true,
    reactionMax: true,
    partyOff: true,
};

export function loadCard(id) {
    return prisma.birthdayPage.findUnique({ where: { id }, select: CARD_FIELDS });
}

/** 'owner' | 'legacy' (no edit token was ever issued) | 'denied'. */
export function ownerState(request, page) {
    if (!page?.editToken) return 'legacy';
    return secretsMatch(page.editToken, request.headers.get('x-edit-token') || '') ? 'owner' : 'denied';
}

/** → the refusal to return when the caller is not the owner, else null. */
export function ownerRefusal(request, page) {
    const state = ownerState(request, page);
    if (state === 'owner') return null;
    return state === 'legacy' ? legacyLocked() : notOwner();
}

/** A support takedown: `Authorization: Bearer <CRON_SECRET>`, and only when a secret is configured. */
export function isSupportRequest(request) {
    const secret = String(process.env.CRON_SECRET || '').trim();
    return !!secret && secretsMatch(`Bearer ${secret}`, request.headers.get('authorization') || '');
}

/**
 * Why this card cannot take a reaction right now, or null when it can: 'off'
 * (feature off, or the creator did not ask or attest), 'plan', 'kids_look',
 * 'under_18' (entitlements.js reactionBlock) or 'sealed' (midnight reveal
 * still ahead: nothing is recorded before the card can be opened).
 */
export function reactionGate(page, now = Date.now()) {
    if (!REACTIONS_LIVE) return 'off';
    const ent = getEntitlements(page);
    const block = reactionBlock(page, ent);
    if (block) return block;
    if (page.reactionAsk !== true || !page.reactionAdultAt) return 'off';
    return isRevealPending(page, ent, now) ? 'sealed' : null;
}

const GATE_MESSAGES = {
    off: 'This card is not asking for a reaction.',
    plan: 'This card is not asking for a reaction.',
    kids_look: 'This card is not asking for a reaction.',
    under_18: 'This card is not asking for a reaction.',
    sealed: 'This card is not open yet.',
};

export function gateRefusal(code) {
    return refuse(403, code, GATE_MESSAGES[code] || GATE_MESSAGES.off);
}

/**
 * Read a request body, giving up past `maxBytes`. → { bytes } or { tooLarge: true }.
 * Checks the declared length first so an honest oversize upload is refused
 * before a byte is read; the count while streaming covers the dishonest ones.
 */
export async function readBodyCapped(request, maxBytes) {
    const declared = Number(request.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) return { tooLarge: true };
    if (!request.body) return { bytes: new Uint8Array(0) };

    const reader = request.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel().catch(() => {});
            return { tooLarge: true };
        }
        chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return { bytes };
}
