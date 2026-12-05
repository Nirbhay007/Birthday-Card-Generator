/**
 * "Their song": putting a take on the card, and taking it off again.
 *
 * Publishing writes the card's `songUrl` (the same-origin audio path) and
 * `songInfo` ({ title, lyricsUrl, durationMs, timing, language }), which is all
 * the card page needs to play it (entitlements.js toClientSong). Take 1
 * publishes itself the moment it is ready; the owner may publish take 2
 * instead. Callers that change what a card shows must tell the edge: send
 * `x-bgen-purge-card: <pageId>` (routes) or return `purgeCardId` (/api/songs/run).
 *
 * Deleting is complete: the card stops playing it, every file goes, and the
 * brief, lyrics and each take's `spec` (which embeds the lyric text) are wiped.
 * If R2 refuses the delete, the keys are kept on the 'deleted' take so the
 * retention cron retries; nothing is left that points at the song.
 */

import { revalidatePath } from 'next/cache';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { deleteSongFiles, songFileUrl } from './storage.js';

function revalidateCard(pageId) {
    try {
        revalidatePath(`/b/${pageId}`);
    } catch {
        // Outside a request scope (the queue path purges the edge cache itself).
    }
}

function infoFor(take, song) {
    return {
        title: String(take.spec?.title || song.lyrics?.title || '').slice(0, 120),
        lyricsUrl: songFileUrl(take.lyricsKey),
        durationMs: take.durationMs ?? null,
        timing: take.timing === 'word' || take.timing === 'line' ? take.timing : null,
        language: take.spec?.language || song.lyrics?.language || song.brief?.language || null,
    };
}

/**
 * Make a ready take the one the card plays.
 * @param {object} args
 * @param {string} args.songId
 * @param {string} args.takeId
 * @param {boolean} [args.ifUnpublished]  only when the song has no published take
 *   yet (the automatic first publish); otherwise it replaces the current one
 * @returns {Promise<{ok:true, changed:boolean, pageId:string} | {ok:false, code:'not_found'|'locked'|'take_not_ready'}>}
 *   changed:true means the card now shows something new: purge it.
 */
export async function publishTake({ songId, takeId, ifUnpublished = false }) {
    const song = await prisma.song.findUnique({ where: { id: songId } });
    if (!song) return { ok: false, code: 'not_found' };
    if (song.status !== 'paid') return { ok: false, code: 'locked' };
    if (ifUnpublished && song.publishedTakeId) return { ok: true, changed: false, pageId: song.pageId };

    const take = await prisma.songTake.findUnique({ where: { id: takeId } });
    if (!take || take.songId !== songId || take.status !== 'ready' || !take.audioKey) return { ok: false, code: 'take_not_ready' };

    const writePage = () => prisma.birthdayPage.updateMany({
        where: { id: song.pageId },
        data: { songUrl: songFileUrl(take.audioKey), songInfo: infoFor(take, song) },
    });

    if (ifUnpublished) {
        // Claim first: two finishers can never both publish. Give the claim back if the card write fails.
        const claim = await prisma.song.updateMany({
            where: { id: songId, status: 'paid', publishedTakeId: null },
            data: { publishedTakeId: take.id },
        });
        if (claim.count === 0) return { ok: true, changed: false, pageId: song.pageId };
        try {
            await writePage();
        } catch (error) {
            await prisma.song.updateMany({ where: { id: songId, publishedTakeId: take.id }, data: { publishedTakeId: null } }).catch(() => { });
            throw error;
        }
    } else {
        // The card first: a failure here leaves the old take playing, never a card that silently lost its song.
        await writePage();
        const set = await prisma.song.updateMany({ where: { id: songId, status: 'paid' }, data: { publishedTakeId: take.id } });
        if (set.count === 0) return { ok: false, code: 'locked' };
    }
    revalidateCard(song.pageId);
    return { ok: true, changed: true, pageId: song.pageId };
}

/**
 * Take a song off its card and, by default, delete it for good.
 * @param {string} songId
 * @param {object} [options]
 * @param {boolean} [options.deleteFiles=true]  false: only stop the card playing it (files and text stay)
 * @param {'deleted'|'refunded'} [options.status='deleted']  the status the song ends in
 * @returns {Promise<{ok:true, pageId:string, filesDeleted:boolean} | {ok:false, code:'not_found'}>}
 *   Safe to repeat. A take still rendering is cancelled: the runner sees it
 *   'deleted' and throws its own output away.
 */
export async function unpublishSong(songId, { deleteFiles = true, status = 'deleted' } = {}) {
    const song = await prisma.song.findUnique({ where: { id: songId } });
    if (!song) return { ok: false, code: 'not_found' };
    const takes = await prisma.songTake.findMany({ where: { songId } });

    const urls = takes.map((t) => songFileUrl(t.audioKey)).filter(Boolean);
    if (urls.length) {
        await prisma.birthdayPage.updateMany({
            where: { id: song.pageId, songUrl: { in: urls } },
            data: { songUrl: null, songInfo: Prisma.DbNull },
        });
    }

    if (!deleteFiles) {
        await prisma.song.update({ where: { id: songId }, data: { publishedTakeId: null } });
        revalidateCard(song.pageId);
        return { ok: true, pageId: song.pageId, filesDeleted: false };
    }

    const keys = takes.flatMap((t) => [t.audioKey, t.lyricsKey]).filter(Boolean);
    let filesDeleted = true;
    if (keys.length) {
        try {
            await deleteSongFiles(keys);
        } catch (error) {
            filesDeleted = false;
            console.error('[Songs] file delete failed, will retry:', error?.message || error);
        }
    }
    await prisma.songTake.updateMany({
        where: { songId },
        data: {
            status: 'deleted',
            spec: Prisma.DbNull,
            leaseUntil: null,
            ...(filesDeleted ? { audioKey: null, lyricsKey: null } : {}),
        },
    });
    await prisma.song.update({
        where: { id: songId },
        data: { status, deletedAt: new Date(), brief: Prisma.DbNull, lyrics: Prisma.DbNull, publishedTakeId: null },
    });
    revalidateCard(song.pageId);
    return { ok: true, pageId: song.pageId, filesDeleted };
}
