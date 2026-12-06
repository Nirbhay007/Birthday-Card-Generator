import prisma from '@/lib/prisma';
import { getClientIp } from '@/lib/clientIp';
import { verifyTurnstile } from '@/lib/turnstile';
import { limitedResponse, requireOwnerOfSong } from '@/lib/songs/auth';
import { songsAvailable } from '@/lib/songs/budget';
import { availabilityResponse, gateResponse, songError, songJson, songRefusal } from '@/lib/songs/core';
import { rewriteLyrics } from '@/lib/songs/drafts';
import { songView } from '@/lib/songs/view';

/**
 * POST /api/songs/<songId>/lyrics   { nudge: funnier | emotional | simpler | more_hindi | more_english }
 *
 * A new draft of the same song in one direction (owner only; header
 * `x-edit-token`). Three drafts are free, three more once the song is paid. A
 * draft that failed on our side is given back; one the writer refused is not.
 *
 * 200 { success, song }
 * 400 invalid_nudge | invalid_body, 409 locked, 422 brief_rejected,
 * 429 draft_limit | daily_cap | rate_limited,
 * 503 lyrics_busy | songs_paused | unavailable, 403 not_owner, 404 not_found | off
 */
export async function POST(request, { params }) {
    try {
        const gate = gateResponse();
        if (gate) return gate;
        const limited = await limitedResponse(request, 'RL_SONG');
        if (limited) return limited;

        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') return songError(400, 'invalid_body');

        const { songId } = await params;
        const owner = await requireOwnerOfSong(request, songId, body);
        if (!owner.ok) return owner.response;

        if (!(await verifyTurnstile(body.turnstileToken, getClientIp(request)))) return songError(403, 'challenge_failed');

        const available = await songsAvailable();
        if (!available.ok) return availabilityResponse(available.reason);

        const result = await rewriteLyrics({ song: owner.song, nudge: body.nudge });
        if (!result.ok) return songRefusal(result);
        const takes = await prisma.songTake.findMany({ where: { songId: result.song.id } });
        return songJson({ success: true, song: songView(result.song, takes) });
    } catch (error) {
        console.error('Song rewrite error:', error?.message || error);
        return songError(500, 'server_error');
    }
}
