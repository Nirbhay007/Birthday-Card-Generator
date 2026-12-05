import prisma from '@/lib/prisma';
import { REACTIONS_LIVE } from '@/lib/features';
import { mediaTokenSecret } from '@/lib/signedToken';
import {
    REACTION_CONSENT_VERSION,
    REACTION_HARD_MAX_MS,
    REACTION_LIFETIME_LIMIT,
    REACTION_MAX_BYTES,
    REACTION_MIN_MS,
    hashDeleteToken,
    newDeleteToken,
    newReactionId,
    reactionExpiry,
    reactionKey,
    reactionLimit,
    sniffVideo,
    verifyReactionTicket,
} from '@/lib/reactions';
import { ReactionStoreUnavailable, deleteReactionObjects, putReactionObject } from '@/lib/reactionStore';
import { queueReactionReadyAlert } from '@/lib/reactionAlert';
import {
    CARD_ID_RE,
    gateRefusal,
    isSupportRequest,
    limited,
    loadCard,
    notFound,
    ownerRefusal,
    readBodyCapped,
    reactionGate,
    refuse,
    respond,
    tooMany,
} from '@/lib/socialApi';

/**
 * Reaction clips of one card.
 *
 *   POST    the recipient sends the clip they recorded and reviewed. Raw body
 *           (video/mp4 or video/webm, at most 8 MiB), headers x-reaction-ticket
 *           (from .../reactions/ticket) and x-reaction-duration (ms). The type
 *           is decided from the bytes, never from the headers. → 201
 *           { reactionId, deleteToken, expiresAt }; the delete token is shown
 *           once and only its hash is kept.
 *   GET     the owner's list of clips that can still be watched.
 *   DELETE  the owner (or a support takedown with Bearer CRON_SECRET) deletes
 *           every clip of the card.
 *
 * worker.js allows 10 MB for POST here; this route caps it at 8 MiB.
 */

// A row still `uploading` after this long is an abandoned attempt, not a taken slot.
const UPLOAD_GRACE_MS = 10 * 60 * 1000;

export async function POST(request, { params }) {
    try {
        const { id } = await params;
        if (!CARD_ID_RE.test(id || '') || !REACTIONS_LIVE) return notFound();
        if (await limited(request, 'RL_UPLOAD', 'reaction-up')) return tooMany();

        const secret = mediaTokenSecret();
        if (!secret) return refuse(503, 'unavailable', 'Reactions are not available right now.');
        const ticket = await verifyReactionTicket(secret, request.headers.get('x-reaction-ticket') || '', id);
        if (!ticket) return refuse(403, 'invalid_ticket', 'This recording link has expired. Record it again.');

        const duration = Number(request.headers.get('x-reaction-duration'));
        if (!Number.isInteger(duration) || duration < REACTION_MIN_MS || duration > REACTION_HARD_MAX_MS) {
            return refuse(400, 'invalid_duration', 'That recording is not the right length.');
        }

        // A ticket that already produced a clip says so (a retry after a lost response), rather than "full".
        if (await prisma.reaction.findUnique({ where: { ticketNonce: ticket.nonce }, select: { id: true } })) {
            return refuse(409, 'ticket_used', 'This recording was already sent.');
        }

        const page = await loadCard(id);
        if (!page) return notFound();
        const blocked = reactionGate(page);
        if (blocked) return gateRefusal(blocked);

        const now = Date.now();
        const [active, lifetime] = await Promise.all([
            prisma.reaction.count({
                where: {
                    pageId: id,
                    OR: [{ status: 'ready' }, { status: 'uploading', createdAt: { gt: new Date(now - UPLOAD_GRACE_MS) } }],
                },
            }),
            prisma.reaction.count({ where: { pageId: id } }),
        ]);
        if (active >= reactionLimit(page) || lifetime >= REACTION_LIFETIME_LIMIT) {
            return refuse(409, 'full', 'This card has all the reactions it can hold.');
        }

        const body = await readBodyCapped(request, REACTION_MAX_BYTES);
        if (body.tooLarge) return refuse(413, 'too_large', 'That recording is too large.');
        if (body.bytes.length === 0) return refuse(400, 'empty', 'There was nothing to send.');
        const kind = sniffVideo(body.bytes);
        if (!kind) return refuse(415, 'unsupported_type', 'That is not a video this card can keep.');

        // Row first: its unique ticket nonce is what makes a ticket single-use.
        const reactionId = newReactionId();
        const storageKey = reactionKey(id, reactionId, kind.ext);
        const deleteToken = newDeleteToken();
        const expiresAt = reactionExpiry();
        try {
            await prisma.reaction.create({
                data: {
                    id: reactionId,
                    pageId: id,
                    storageKey,
                    mime: kind.mime,
                    sizeBytes: body.bytes.length,
                    durationMs: duration,
                    ticketNonce: ticket.nonce,
                    deleteTokenHash: await hashDeleteToken(deleteToken),
                    consentVersion: REACTION_CONSENT_VERSION,
                    status: 'uploading',
                    expiresAt,
                },
            });
        } catch (err) {
            if (err?.code === 'P2002') return refuse(409, 'ticket_used', 'This recording was already sent.');
            throw err;
        }

        try {
            await putReactionObject(storageKey, body.bytes, kind.mime);
        } catch (err) {
            await prisma.reaction.deleteMany({ where: { id: reactionId } }).catch(() => {});
            if (!(err instanceof ReactionStoreUnavailable)) console.error('[Reactions] storing a clip failed:', err?.message || err);
            return refuse(503, 'storage_unavailable', 'We could not save your reaction. Try again in a moment.');
        }
        await prisma.reaction.update({ where: { id: reactionId }, data: { status: 'ready' } });

        queueReactionReadyAlert(reactionId);
        return respond({ success: true, reactionId, deleteToken, expiresAt: expiresAt.toISOString() }, 201);
    } catch (error) {
        console.error('Reaction upload error:', error);
        return refuse(500, 'server_error', 'Failed to save the reaction.');
    }
}

export async function GET(request, { params }) {
    try {
        const { id } = await params;
        if (!CARD_ID_RE.test(id || '')) return notFound();
        if (await limited(request, 'RL_PUBLIC', 'reaction-list')) return tooMany();

        const page = await loadCard(id);
        if (!page) return notFound();
        const denied = ownerRefusal(request, page);
        if (denied) return denied;

        const rows = await prisma.reaction.findMany({
            where: { pageId: id, status: 'ready', expiresAt: { gt: new Date() } },
            orderBy: { createdAt: 'desc' },
            select: { id: true, createdAt: true, expiresAt: true, durationMs: true, sizeBytes: true, mime: true, watchedAt: true },
        });
        return respond({
            success: true,
            reactions: rows.map((row) => ({
                id: row.id,
                createdAt: row.createdAt.toISOString(),
                expiresAt: row.expiresAt.toISOString(),
                durationMs: row.durationMs,
                sizeBytes: row.sizeBytes,
                mime: row.mime,
                watchedAt: row.watchedAt ? row.watchedAt.toISOString() : null,
            })),
        }, 200, { Vary: 'x-edit-token' });
    } catch (error) {
        console.error('Reaction list error:', error);
        return refuse(500, 'server_error', 'Failed to load reactions.');
    }
}

export async function DELETE(request, { params }) {
    try {
        const { id } = await params;
        if (!CARD_ID_RE.test(id || '')) return notFound();
        if (await limited(request, 'RL_WRITE', 'reaction-del')) return tooMany();

        const support = isSupportRequest(request);
        if (!support) {
            const page = await loadCard(id);
            if (!page) return notFound();
            const denied = ownerRefusal(request, page);
            if (denied) return denied;
        }

        const rows = await prisma.reaction.findMany({
            where: { pageId: id, status: { in: ['uploading', 'ready'] } },
            select: { id: true, storageKey: true },
        });
        if (rows.length === 0) return respond({ success: true, deleted: 0 });

        // Bytes first: the rows only say "deleted" once they really are.
        try {
            await deleteReactionObjects(rows.map((row) => row.storageKey));
        } catch (err) {
            console.error('[Reactions] deleting clips failed:', err?.message || err);
            return refuse(503, 'storage_unavailable', 'We could not delete the reactions. Try again in a moment.');
        }
        const done = await prisma.reaction.updateMany({
            where: { id: { in: rows.map((row) => row.id) }, status: { not: 'deleted' } },
            data: { status: 'deleted', deletedAt: new Date(), deleteReason: support ? 'support' : 'owner' },
        });
        return respond({ success: true, deleted: done.count });
    } catch (error) {
        console.error('Reaction delete-all error:', error);
        return refuse(500, 'server_error', 'Failed to delete the reactions.');
    }
}
