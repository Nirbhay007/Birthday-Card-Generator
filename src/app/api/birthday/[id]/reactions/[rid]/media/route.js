import prisma from '@/lib/prisma';
import { REACTION_ID_RE } from '@/lib/reactions';
import { ReactionStoreUnavailable, getReactionObject } from '@/lib/reactionStore';
import { CARD_ID_RE, limited, notFound, ownerRefusal, refuse, tooMany } from '@/lib/socialApi';

/**
 * GET /api/birthday/[id]/reactions/[rid]/media: the clip's bytes, for the
 * owner only (x-edit-token). The viewer fetches them into one Blob and plays
 * it from a blob: URL, so there is no address to share, sign or leak and no
 * Range handling to get wrong.
 *
 * Headers: the stored type (sniffed at upload), private/no-store, nosniff, a
 * CSP that allows nothing and sandboxes the response, and CORP same-origin.
 */
export async function GET(request, { params }) {
    try {
        const { id, rid } = await params;
        if (!CARD_ID_RE.test(id || '') || !REACTION_ID_RE.test(rid || '')) return notFound();
        if (await limited(request, 'RL_PUBLIC', 'reaction-media')) return tooMany();

        const reaction = await prisma.reaction.findFirst({
            where: { id: rid, pageId: id },
            select: { status: true, expiresAt: true, mime: true, storageKey: true, page: { select: { editToken: true } } },
        });
        if (!reaction) return notFound();
        const denied = ownerRefusal(request, reaction.page);
        if (denied) return denied;
        if (reaction.status !== 'ready' || reaction.expiresAt <= new Date()) {
            return refuse(404, 'not_found', 'That reaction is no longer available.');
        }

        let object;
        try {
            object = await getReactionObject(reaction.storageKey);
        } catch (err) {
            if (!(err instanceof ReactionStoreUnavailable)) console.error('[Reactions] reading a clip failed:', err?.message || err);
            return refuse(503, 'storage_unavailable', 'We could not load the reaction. Try again in a moment.');
        }
        if (!object) return refuse(404, 'not_found', 'That reaction is no longer available.');

        return new Response(object.bytes, {
            status: 200,
            headers: {
                'Content-Type': reaction.mime === 'video/webm' ? 'video/webm' : 'video/mp4',
                'Content-Length': String(object.bytes.byteLength),
                'Cache-Control': 'private, no-store',
                Vary: 'x-edit-token',
                'X-Content-Type-Options': 'nosniff',
                'Content-Security-Policy': "default-src 'none'; sandbox",
                'Cross-Origin-Resource-Policy': 'same-origin',
            },
        });
    } catch (error) {
        console.error('Reaction media error:', error);
        return refuse(500, 'server_error', 'Failed to load the reaction.');
    }
}
