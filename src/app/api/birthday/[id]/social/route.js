import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { getEntitlements, reactionBlock } from '@/lib/entitlements';
import { PARTY_LIVE, REACTIONS_LIVE } from '@/lib/features';
import { partyWindow } from '@/lib/party/window';
import { reactionLimit } from '@/lib/reactions';
import {
    CARD_ID_RE,
    limited,
    loadCard,
    notFound,
    ownerRefusal,
    refuse,
    respond,
    tooMany,
} from '@/lib/socialApi';

/**
 * The owner's social settings for a card (x-edit-token, RL_WRITE):
 * reaction replay ("Ask {name} to record a reaction") and the live party room.
 *
 *   GET    → { social }
 *   PATCH  { reactionAsk?, reactionAdult?: true, reactionMax?: 1-3, partyOff? }
 *          → { social }
 *
 * social = {
 *   reactionAsk      saved switch
 *   reactionAdult    the "{name} is 18 or older" tick is saved
 *   reactionMax      1-3 people who may record
 *   reactionBlocked  null | 'plan' | 'kids_look' | 'under_18': why it cannot be on
 *   reactionActive   the recipient will really be asked (flag, plan, tick, switch, look)
 *   partyOff         the party room is switched off
 *   party            { opensAt, closesAt } while the room can open, else null
 *   reactionsLive, partyLive   the feature flags
 * }
 *
 * Turning the ask on needs Premiere or higher, a look that is not for children,
 * a card age of 18+ (when one is set) and the 18+ tick; otherwise 400
 * reaction_not_allowed with `reason`. Turning it off is always allowed. A
 * change answers with x-bgen-purge-card, so the card page is rebuilt at once.
 */

// The columns describe() reads back after a write (everything else on the card is unchanged).
const SAVED_SETTINGS = { reactionAsk: true, reactionAdultAt: true, reactionMax: true, partyOff: true };

function describe(page) {
    const ent = getEntitlements(page);
    const block = reactionBlock(page, ent);
    return {
        reactionAsk: page.reactionAsk === true,
        reactionAdult: !!page.reactionAdultAt,
        reactionMax: reactionLimit(page),
        reactionBlocked: block,
        reactionActive: REACTIONS_LIVE && page.reactionAsk === true && !!page.reactionAdultAt && !block,
        partyOff: page.partyOff === true,
        party: PARTY_LIVE && ent.party && page.partyOff !== true ? partyWindow(page) : null,
        reactionsLive: REACTIONS_LIVE,
        partyLive: PARTY_LIVE,
    };
}

async function loadOwned(request, params) {
    const { id } = await params;
    if (!CARD_ID_RE.test(id || '') || (!REACTIONS_LIVE && !PARTY_LIVE)) return { response: notFound() };
    if (await limited(request, 'RL_WRITE', 'social')) return { response: tooMany() };
    const page = await loadCard(id);
    if (!page) return { response: notFound() };
    const denied = ownerRefusal(request, page);
    return denied ? { response: denied } : { id, page };
}

export async function GET(request, { params }) {
    try {
        const { response, page } = await loadOwned(request, params);
        if (response) return response;
        return respond({ success: true, social: describe(page) }, 200, { Vary: 'x-edit-token' });
    } catch (error) {
        console.error('Social settings error:', error);
        return refuse(500, 'server_error', 'Failed to load the settings.');
    }
}

export async function PATCH(request, { params }) {
    try {
        const { response, id, page } = await loadOwned(request, params);
        if (response) return response;

        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') return refuse(400, 'invalid_request', 'Invalid request');
        const { reactionAsk, reactionAdult, reactionMax, partyOff } = body;
        const invalid = (reactionAsk !== undefined && typeof reactionAsk !== 'boolean')
            || (reactionAdult !== undefined && reactionAdult !== true)
            || (reactionMax !== undefined && !(Number.isInteger(reactionMax) && reactionMax >= 1 && reactionMax <= 3))
            || (partyOff !== undefined && typeof partyOff !== 'boolean');
        if (invalid || [reactionAsk, reactionAdult, reactionMax, partyOff].every((value) => value === undefined)) {
            return refuse(400, 'invalid_request', 'Nothing valid to update.');
        }

        const data = {};
        if (partyOff !== undefined) data.partyOff = partyOff;
        if (reactionAsk === false) data.reactionAsk = false;

        const changesAsk = reactionAsk === true || reactionAdult === true || reactionMax !== undefined;
        if (changesAsk) {
            const notAllowed = (reason) => refuse(400, 'reaction_not_allowed', 'Reactions cannot be turned on for this card.', { reason });
            if (!REACTIONS_LIVE) return notAllowed('off');
            const block = reactionBlock(page);
            if (block) return notAllowed(block);

            if (reactionAdult === true) data.reactionAdultAt = page.reactionAdultAt || new Date();
            if (reactionMax !== undefined) data.reactionMax = reactionMax === 1 ? null : reactionMax;
            if (reactionAsk === true) {
                if (!page.reactionAdultAt && !data.reactionAdultAt) return notAllowed('adult_required');
                data.reactionAsk = true;
            }
        }

        const updated = await prisma.birthdayPage.update({ where: { id }, data, select: SAVED_SETTINGS });
        try {
            revalidatePath(`/b/${id}`);
        } catch {
            // The next request rebuilds the page anyway; the purge header covers the edge copy.
        }
        return respond({ success: true, social: describe({ ...page, ...updated }) }, 200, { 'x-bgen-purge-card': id });
    } catch (error) {
        if (error?.code === 'P2025') return notFound();
        console.error('Social settings update error:', error);
        return refuse(500, 'server_error', 'Failed to save the settings.');
    }
}
