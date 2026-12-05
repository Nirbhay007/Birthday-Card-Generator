import prisma from '@/lib/prisma';
import { REACTIONS_LIVE } from '@/lib/features';
import { mediaTokenSecret } from '@/lib/signedToken';
import {
    REACTION_LIFETIME_LIMIT,
    REACTION_MAX_BYTES,
    REACTION_MAX_MS,
    reactionLimit,
    signReactionTicket,
} from '@/lib/reactions';
import {
    CARD_ID_RE,
    gateRefusal,
    limited,
    loadCard,
    notFound,
    reactionGate,
    refuse,
    respond,
    tooMany,
} from '@/lib/socialApi';

/**
 * POST /api/birthday/[id]/reactions/ticket: permission to send ONE clip.
 *
 * Asked for by the recipient's browser after they agreed and the camera is on
 * (the clip itself is only sent after they watch it and tap Send). Refused
 * when the card is not asking, is still sealed, already holds every reaction
 * its creator allowed, or has reached the lifetime limit. The ticket is an
 * HMAC token for this card only, valid 45 minutes; its nonce is stored with
 * the clip, which makes it single-use.
 * → { ticket, maxMs, maxBytes, expiresAt }; 403 off | plan | kids_look |
 * under_18 | sealed; 409 full.
 */
export async function POST(request, { params }) {
    try {
        const { id } = await params;
        if (!CARD_ID_RE.test(id || '') || !REACTIONS_LIVE) return notFound();
        if (await limited(request, 'RL_PUBLIC', 'reaction-ticket')) return tooMany();

        const secret = mediaTokenSecret();
        if (!secret) return refuse(503, 'unavailable', 'Reactions are not available right now.');

        const page = await loadCard(id);
        if (!page) return notFound();
        const blocked = reactionGate(page);
        if (blocked) return gateRefusal(blocked);

        const [active, lifetime] = await Promise.all([
            prisma.reaction.count({
                where: {
                    pageId: id,
                    OR: [{ status: 'ready' }, { status: 'uploading', createdAt: { gt: new Date(Date.now() - 10 * 60 * 1000) } }],
                },
            }),
            prisma.reaction.count({ where: { pageId: id } }),
        ]);
        if (active >= reactionLimit(page) || lifetime >= REACTION_LIFETIME_LIMIT) {
            return refuse(409, 'full', 'This card has all the reactions it can hold.');
        }

        const { token, expiresAt } = await signReactionTicket(secret, id);
        return respond({
            success: true,
            ticket: token,
            maxMs: REACTION_MAX_MS,
            maxBytes: REACTION_MAX_BYTES,
            expiresAt: new Date(expiresAt).toISOString(),
        });
    } catch (error) {
        console.error('Reaction ticket error:', error);
        return refuse(500, 'server_error', 'Could not start the recording.');
    }
}
