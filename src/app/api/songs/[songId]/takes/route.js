import prisma from '@/lib/prisma';
import { limitedResponse, requireOwnerOfSong } from '@/lib/songs/auth';
import { gateResponse, songError, songJson, startTake } from '@/lib/songs/core';
import { songView, takeView } from '@/lib/songs/view';

/**
 * POST /api/songs/<songId>/takes
 *
 * Record another take of a PAID song (owner only; header `x-edit-token`). The
 * first take starts by itself when the payment lands, so this is for the second
 * take, after editing the lyrics or changing the style. It uses the song's
 * lyrics as they are right now. Paid takes are never held by SONGS_PAUSED.
 *
 * 202 { success, take, song }   the take is queued; poll GET /api/songs/<songId>
 * 400 song_not_ready, 402 not_paid, 409 take_in_progress | no_takes_left | locked,
 * 429 rate_limited, 403 not_owner, 404 not_found | off
 */
const STATUS = { not_paid: 402, take_in_progress: 409, no_takes_left: 409, locked: 409, song_not_ready: 400, not_found: 404 };

export async function POST(request, { params }) {
    try {
        const gate = gateResponse();
        if (gate) return gate;
        const limited = await limitedResponse(request, 'RL_SONG');
        if (limited) return limited;

        const { songId } = await params;
        const owner = await requireOwnerOfSong(request, songId);
        if (!owner.ok) return owner.response;

        const result = await startTake(owner.song.id, { auto: false });
        if (!result.ok) return songError(STATUS[result.code] || 409, result.code);
        const song = await prisma.song.findUnique({ where: { id: owner.song.id } });
        const takes = await prisma.songTake.findMany({ where: { songId: owner.song.id } });
        return songJson({ success: true, take: takeView(result.take), song: songView(song, takes) }, 202);
    } catch (error) {
        console.error('Song take error:', error?.message || error);
        return songError(500, 'server_error');
    }
}
