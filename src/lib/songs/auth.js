/**
 * "Their song": who may touch a song.
 *
 * The owner is whoever holds the card's edit token (header `x-edit-token`,
 * handed out when the card was made and kept on that phone), compared in
 * constant time. Everything about a song is owner-only except the published
 * audio file (served by /api/songs/audio/<file>, whose name cannot be guessed).
 *
 *   requireOwnerOfCard(request, cardId)   -> { ok:true, page } | { ok:false, response }
 *   requireOwnerOfSong(request, songId)   -> { ok:true, song, page } | { ok:false, response }
 *
 * `response` is a ready 404 (no such card or song) or 403 not_owner.
 */

import prisma from '@/lib/prisma';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { secretsMatch } from '@/lib/secretCompare';
import { cleanRowId, songError } from './core.js';

const CARD_ID_RE = /^[A-Za-z0-9_-]{6,40}$/;

const CARD_SELECT = {
    id: true,
    editToken: true,
    recipientName: true,
    senderName: true,
    relationship: true,
    age: true,
    plan: true,
    isVip: true,
    isVipPro: true,
    isGroup: true,
    songUrl: true,
};

/** The owner's token: the header first, then a body field some clients send. */
function providedToken(request, body) {
    const header = request.headers.get('x-edit-token');
    if (header) return header;
    return typeof body?.editToken === 'string' ? body.editToken : '';
}

function isOwner(page, request, body) {
    return !!page?.editToken && secretsMatch(page.editToken, providedToken(request, body));
}

/**
 * @param {Request} request
 * @param {string} cardId
 * @param {object} [body]  the parsed JSON body, when the token may ride in it
 */
export async function requireOwnerOfCard(request, cardId, body) {
    if (typeof cardId !== 'string' || !CARD_ID_RE.test(cardId)) {
        return { ok: false, response: songError(404, 'not_found') };
    }
    const page = await prisma.birthdayPage.findUnique({ where: { id: cardId }, select: CARD_SELECT });
    if (!page) return { ok: false, response: songError(404, 'not_found') };
    // Cards made before edit tokens existed have no owner secret: nobody can prove ownership.
    if (!isOwner(page, request, body)) return { ok: false, response: songError(403, 'not_owner') };
    return { ok: true, page };
}

/**
 * @param {Request} request
 * @param {string} songId
 * @param {object} [body]
 * @param {{ allowDeleted?: boolean }} [options]  a deleted song answers 404 unless allowed
 */
export async function requireOwnerOfSong(request, songId, body, { allowDeleted = false } = {}) {
    const id = cleanRowId(songId);
    if (!id) return { ok: false, response: songError(404, 'not_found') };
    const song = await prisma.song.findUnique({ where: { id } });
    if (!song || (!allowDeleted && song.status === 'deleted')) return { ok: false, response: songError(404, 'not_found') };
    const page = await prisma.birthdayPage.findUnique({ where: { id: song.pageId }, select: CARD_SELECT });
    if (!page) return { ok: false, response: songError(404, 'not_found') };
    if (!isOwner(page, request, body)) return { ok: false, response: songError(403, 'not_owner') };
    return { ok: true, song, page };
}

/**
 * Per-visitor limit for the actions that cost money or call a model. Returns
 * the 429 response when the visitor is over the limit, else null.
 * @param {'RL_SONG'|'RL_WRITE'|'RL_PUBLIC'} binding
 */
export async function limitedResponse(request, binding, action) {
    const ip = getClientIp(request);
    if (!ip) return null;
    // RL_SONG is one shared bucket per network (draft, rewrite, edit, take).
    const key = binding === 'RL_SONG' ? `song:${ipBucket(ip)}` : `song-${action}:${ipBucket(ip)}`;
    return (await rateLimit(binding, key)) ? null : songError(429, 'rate_limited');
}
