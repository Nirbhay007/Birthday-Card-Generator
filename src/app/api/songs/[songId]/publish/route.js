import prisma from '@/lib/prisma';
import { limitedResponse, requireOwnerOfSong } from '@/lib/songs/auth';
import { cleanRowId, gateResponse, songError, songJson } from '@/lib/songs/core';
import { publishTake } from '@/lib/songs/publish';
import { songView } from '@/lib/songs/view';

/**
 * POST /api/songs/<songId>/publish   { takeId }
 *
 * Make a ready take the one the card plays (owner only; header `x-edit-token`).
 * Take 1 publishes itself; this is how take 2 replaces it, or take 1 comes back.
 * The answer carries `x-bgen-purge-card` so the worker clears the card's edge copy.
 *
 * 200 { success, song }
 * 400 invalid_take, 409 take_not_ready | locked, 429 rate_limited,
 * 403 not_owner, 404 not_found | off
 */
export async function POST(request, { params }) {
    try {
        const gate = gateResponse();
        if (gate) return gate;
        const limited = await limitedResponse(request, 'RL_WRITE', 'publish');
        if (limited) return limited;

        const body = await request.json().catch(() => null);
        const takeId = cleanRowId(body?.takeId);
        if (!takeId) return songError(400, 'invalid_take');

        const { songId } = await params;
        const owner = await requireOwnerOfSong(request, songId, body);
        if (!owner.ok) return owner.response;

        const result = await publishTake({ songId: owner.song.id, takeId });
        if (!result.ok) return songError(result.code === 'not_found' ? 404 : 409, result.code);

        const song = await prisma.song.findUnique({ where: { id: owner.song.id } });
        const takes = await prisma.songTake.findMany({ where: { songId: owner.song.id } });
        return songJson({ success: true, song: songView(song, takes) }, 200, { 'x-bgen-purge-card': result.pageId });
    } catch (error) {
        console.error('Song publish error:', error?.message || error);
        return songError(500, 'server_error');
    }
}
