import prisma from '@/lib/prisma';
import { deleteTokenMatches, REACTION_ID_RE } from '@/lib/reactions';
import { deleteReactionObjects } from '@/lib/reactionStore';
import {
    CARD_ID_RE,
    isSupportRequest,
    limited,
    notFound,
    ownerState,
    ownerRefusal,
    refuse,
    respond,
    tooMany,
} from '@/lib/socialApi';

/**
 * One reaction clip.
 *
 *   PATCH   { watched: true }  the owner watched it; stamps watchedAt once
 *           (so the day-23 reminder is not sent). → { watchedAt }
 *   DELETE  idempotent. Allowed for the owner (x-edit-token), the recipient who
 *           sent it (x-reaction-delete: the token shown once at upload) and a
 *           support takedown (Bearer CRON_SECRET). The bytes go first; the row
 *           only becomes `deleted` once they are gone, so a storage failure
 *           answers 503 and can simply be retried.
 *
 * Deleting is always possible, whatever the feature flag says.
 */

async function find(id, rid) {
    if (!CARD_ID_RE.test(id || '') || !REACTION_ID_RE.test(rid || '')) return null;
    return prisma.reaction.findFirst({
        where: { id: rid, pageId: id },
        select: { id: true, status: true, storageKey: true, deleteTokenHash: true, watchedAt: true, page: { select: { editToken: true } } },
    });
}

export async function PATCH(request, { params }) {
    try {
        const { id, rid } = await params;
        if (await limited(request, 'RL_WRITE', 'reaction-patch')) return tooMany();

        const body = await request.json().catch(() => null);
        if (!body || body.watched !== true) return refuse(400, 'invalid_request', 'Nothing to update.');

        const reaction = await find(id, rid);
        if (!reaction) return notFound();
        const denied = ownerRefusal(request, reaction.page);
        if (denied) return denied;
        if (reaction.status !== 'ready') return refuse(404, 'not_found', 'That reaction is no longer available.');

        const stamped = new Date();
        const first = await prisma.reaction.updateMany({
            where: { id: rid, status: 'ready', watchedAt: null },
            data: { watchedAt: stamped },
        });
        const watchedAt = first.count > 0 ? stamped : reaction.watchedAt;
        return respond({ success: true, watchedAt: watchedAt ? watchedAt.toISOString() : null });
    } catch (error) {
        console.error('Reaction update error:', error);
        return refuse(500, 'server_error', 'Failed to update the reaction.');
    }
}

export async function DELETE(request, { params }) {
    try {
        const { id, rid } = await params;
        if (await limited(request, 'RL_WRITE', 'reaction-del')) return tooMany();

        const reaction = await find(id, rid);
        if (!reaction) return notFound();

        let reason = null;
        if (isSupportRequest(request)) reason = 'support';
        else if (ownerState(request, reaction.page) === 'owner') reason = 'owner';
        else if (await deleteTokenMatches(request.headers.get('x-reaction-delete') || '', reaction.deleteTokenHash)) reason = 'recipient';
        if (!reason) return refuse(403, 'not_allowed', 'You cannot delete this reaction.');

        if (reaction.status === 'deleted') return respond({ success: true, deleted: false });

        try {
            await deleteReactionObjects(reaction.storageKey);
        } catch (err) {
            console.error('[Reactions] deleting a clip failed:', err?.message || err);
            return refuse(503, 'storage_unavailable', 'We could not delete the reaction. Try again in a moment.');
        }
        const done = await prisma.reaction.updateMany({
            where: { id: rid, status: { not: 'deleted' } },
            data: { status: 'deleted', deletedAt: new Date(), deleteReason: reason },
        });
        return respond({ success: true, deleted: done.count > 0 });
    } catch (error) {
        console.error('Reaction delete error:', error);
        return refuse(500, 'server_error', 'Failed to delete the reaction.');
    }
}
