import { verifyTurnstile } from '@/lib/turnstile';
import prisma from '@/lib/prisma';
import { getClientIp } from '@/lib/clientIp';
import { limitedResponse, requireOwnerOfCard } from '@/lib/songs/auth';
import { songsAvailable } from '@/lib/songs/budget';
import { OPEN_SONG_STATUSES, availabilityResponse, gateResponse, hashIp, songError, songJson, songRefusal } from '@/lib/songs/core';
import { createSongDraft } from '@/lib/songs/drafts';
import { cardView, songLimits, songView } from '@/lib/songs/view';
import { enabledLanguages } from '@/lib/songs/validate';

/**
 * "Their song", owner endpoints. The owner is whoever holds the card's edit
 * token (header `x-edit-token`). Every answer is `Cache-Control: no-store`.
 * Refusals are { success:false, code, error, ...extra } (see songs/core.js).
 *
 * GET  /api/songs?cardId=<id>
 *   200 { success, song: SongView|null, card, languages, limits, availability }
 *       song is the card's open draft or paid song (null when none); `card` is
 *       what the brief prefills from; availability is { ok, reason? } for SALES
 *       (reason: fully_booked | paused | unavailable), so the studio can say
 *       "fully booked" before anyone writes lyrics.
 *   403 not_owner, 404 not_found | off (songs are switched off)
 *
 * POST /api/songs   { cardId, brief }
 *   Opens the card's draft (or restarts it) and writes the first lyrics. Free.
 *   200 { success, song }
 *   400 invalid_brief { errors: field -> code }, 409 song_exists (already paid),
 *   422 brief_rejected, 429 draft_limit | ip_limit | daily_cap | rate_limited,
 *   503 lyrics_busy | songs_paused | unavailable, 403 not_owner, 404 not_found | off
 */

export async function GET(request) {
    try {
        const gate = gateResponse();
        if (gate) return gate;
        const limited = await limitedResponse(request, 'RL_PUBLIC', 'list');
        if (limited) return limited;

        const cardId = new URL(request.url).searchParams.get('cardId') || '';
        const owner = await requireOwnerOfCard(request, cardId);
        if (!owner.ok) return owner.response;

        const song = await prisma.song.findFirst({
            where: { pageId: owner.page.id, status: { in: OPEN_SONG_STATUSES } },
            orderBy: { createdAt: 'desc' },
        });
        const takes = song ? await prisma.songTake.findMany({ where: { songId: song.id } }) : [];
        const availability = await songsAvailable({ forSale: true });
        return songJson({
            success: true,
            song: song ? songView(song, takes) : null,
            card: cardView(owner.page),
            languages: enabledLanguages(),
            limits: songLimits(),
            availability,
        });
    } catch (error) {
        console.error('Songs list error:', error?.message || error);
        return songError(500, 'server_error');
    }
}

export async function POST(request) {
    try {
        const gate = gateResponse();
        if (gate) return gate;
        const limited = await limitedResponse(request, 'RL_SONG');
        if (limited) return limited;

        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') return songError(400, 'invalid_body');

        const owner = await requireOwnerOfCard(request, body.cardId, body);
        if (!owner.ok) return owner.response;

        if (!(await verifyTurnstile(body.turnstileToken, getClientIp(request)))) return songError(403, 'challenge_failed');

        const available = await songsAvailable();
        if (!available.ok) return availabilityResponse(available.reason);

        const result = await createSongDraft({ page: owner.page, brief: body.brief, ipHash: hashIp(getClientIp(request)) });
        if (!result.ok) return songRefusal(result);
        return songJson({ success: true, song: songView(result.song, []) });
    } catch (error) {
        console.error('Songs create error:', error?.message || error);
        return songError(500, 'server_error');
    }
}
