import prisma from '@/lib/prisma';
import { limitedResponse, requireOwnerOfSong } from '@/lib/songs/auth';
import { gateResponse, songError, songJson, songRefusal } from '@/lib/songs/core';
import { editLyrics } from '@/lib/songs/drafts';
import { unpublishSong } from '@/lib/songs/publish';
import { songView } from '@/lib/songs/view';

/**
 * "Their song", one song (owner only; header `x-edit-token`).
 *
 * GET /api/songs/<songId>             the poll (RL_PUBLIC; every 3 s, then 6 s)
 *   200 { success, song: SongView }   404 not_found | off, 403 not_owner
 *
 * PATCH /api/songs/<songId>   { lyrics?, style?:{genre?,tone?,voice?}, consent? }  (at most 8 KB)
 *   Saves the owner's edits. Only the title and each line's display text come
 *   from the client; what is sung is derived server-side. Lyrics pass a
 *   contact-detail check and a safety check before they are stored.
 *   200 { success, song }
 *   400 invalid_lyrics { errors } | invalid_brief { errors }, 409 locked (a take
 *   is rendering, or the song is refunded or deleted), 413 too_large,
 *   422 lyrics_rejected { verdict, line }, 429 rate_limited,
 *   503 lyrics_busy (the safety check could not run: nothing is saved)
 *
 * DELETE /api/songs/<songId>
 *   Takes the song off the card, deletes its files and wipes the brief, the
 *   lyrics and every take's text. Works whether or not songs are switched on,
 *   and cancels a take that is still rendering. No refund is implied.
 *   200 { success, deleted:true } plus `x-bgen-purge-card` (the worker purges the card)
 */

async function takesOf(songId) {
    return prisma.songTake.findMany({ where: { songId } });
}

export async function GET(request, { params }) {
    try {
        const gate = gateResponse();
        if (gate) return gate;
        const limited = await limitedResponse(request, 'RL_PUBLIC', 'poll');
        if (limited) return limited;

        const { songId } = await params;
        const owner = await requireOwnerOfSong(request, songId);
        if (!owner.ok) return owner.response;
        return songJson({ success: true, song: songView(owner.song, await takesOf(owner.song.id)) });
    } catch (error) {
        console.error('Song read error:', error?.message || error);
        return songError(500, 'server_error');
    }
}

export async function PATCH(request, { params }) {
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

        const result = await editLyrics({ song: owner.song, body });
        if (!result.ok) return songRefusal(result);
        return songJson({ success: true, song: songView(result.song, await takesOf(result.song.id)) });
    } catch (error) {
        console.error('Song edit error:', error?.message || error);
        return songError(500, 'server_error');
    }
}

export async function DELETE(request, { params }) {
    try {
        const limited = await limitedResponse(request, 'RL_WRITE', 'delete');
        if (limited) return limited;

        const { songId } = await params;
        const owner = await requireOwnerOfSong(request, songId);
        if (!owner.ok) return owner.response;

        const result = await unpublishSong(owner.song.id);
        if (!result.ok) return songError(404, 'not_found');
        return songJson({ success: true, deleted: true }, 200, { 'x-bgen-purge-card': result.pageId });
    } catch (error) {
        console.error('Song delete error:', error?.message || error);
        return songError(500, 'server_error');
    }
}
