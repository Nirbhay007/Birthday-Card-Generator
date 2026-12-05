import prisma from '@/lib/prisma';
import { getEntitlements } from '@/lib/entitlements';
import { PARTY_LIVE } from '@/lib/features';
import { isPartyOpen, partyWindow } from '@/lib/party/window';
import { EMPTY_PARTY_STATUS, getPartyStatus } from '@/lib/party/roomClient';
import { CARD_ID_RE, limited, notFound, refuse, respond, tooMany } from '@/lib/socialApi';

/**
 * GET /api/party/[id]/status → { live, count, names, star }: who is in the
 * card's room right now, for the recipient's gate ("Meera, Kabir and 3 others
 * are here live"). `count` leaves out the crown seat (the recipient), `names`
 * is at most three of those, `star` says whether the seat is taken.
 *
 * Anyone with the card link can ask (RL_PUBLIC), so the room is only consulted
 * for a real Group card whose party is switched on and inside its window: a
 * made-up id, or a card with no party, never reaches a Durable Object.
 */
export async function GET(request, { params }) {
    try {
        const { id } = await params;
        if (!CARD_ID_RE.test(id || '') || !PARTY_LIVE) return notFound();
        if (await limited(request, 'RL_PUBLIC', 'party-status')) return tooMany();

        const page = await prisma.birthdayPage.findUnique({
            where: { id },
            select: { id: true, plan: true, isVip: true, isVipPro: true, isGroup: true, revealAt: true, birthdayDate: true, partyOff: true },
        });
        if (!page) return notFound();

        const open = getEntitlements(page).party && page.partyOff !== true && isPartyOpen(partyWindow(page));
        return respond({ success: true, ...(open ? await getPartyStatus(id) : EMPTY_PARTY_STATUS) });
    } catch (error) {
        console.error('Party status error:', error);
        return refuse(500, 'server_error', 'Could not check the party.');
    }
}
