/**
 * "Their song": how long personal data and files are kept, and the sweeps that
 * enforce it. runSongRetention() is called by the five-minute song cron (and
 * may be called by the daily cleanup cron too: every step is idempotent and
 * bounded). Nothing here touches a song that is still inside its window.
 *
 *   unpaid drafts            30 days after the last change: brief and lyrics wiped
 *   brief facts              30 days after the song is ready: the "three things only you know" wiped
 *   unpublished takes        30 days after they finished: files and lyric text deleted
 *   everything               730 days after the song was made: files, text and rows gone
 *   delete or refund         immediate (publish.js unpublishSong; this file only retries a
 *                            file delete that R2 refused)
 *   orphan files             a song file no take points at (a render that was cancelled
 *                            mid-write): one day's key range per pass, rotating, so every
 *                            old file is looked at about every 2.5 days
 *
 * A take's `spec` embeds the lyric text, so every path that removes a take or a
 * song wipes it too.
 *
 *   deleteSongsForCard(pageId)  for any code that removes a card: its songs go with it.
 */

import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { SONG } from '@/lib/pricing';
import { SONGS_LIVE } from '@/lib/features';
import { DAY_MS } from './core.js';
import { unpublishSong } from './publish.js';
import { deleteSongFiles, listSongFiles } from './storage.js';

const BATCH = 100;
const SWEEP_SLICE_MS = 5 * 60 * 1000;
const SWEEP_AGE_DAYS = SONG.retentionDays;

function pad13(ms) {
    return String(Math.max(0, Math.floor(ms))).padStart(13, '0');
}

/** Delete the files of takes, then clear their keys and text. → files removed (false = R2 refused) */
async function removeTakes(takeIds) {
    if (!takeIds.length) return true;
    const takes = await prisma.songTake.findMany({ where: { id: { in: takeIds } }, select: { audioKey: true, lyricsKey: true } });
    const keys = takes.flatMap((t) => [t.audioKey, t.lyricsKey]).filter(Boolean);
    let filesDeleted = true;
    try {
        if (keys.length) await deleteSongFiles(keys);
    } catch (error) {
        filesDeleted = false;
        console.error('[Songs] retention could not delete files:', error?.message || error);
    }
    await prisma.songTake.updateMany({
        where: { id: { in: takeIds } },
        data: { status: 'deleted', spec: Prisma.DbNull, leaseUntil: null, ...(filesDeleted ? { audioKey: null, lyricsKey: null } : {}) },
    });
    return filesDeleted;
}

/** Orphan sweep: one day's slice of the `songs/` key range per call. */
async function sweepOrphans(now) {
    const slice = Math.floor(now.getTime() / SWEEP_SLICE_MS) % SWEEP_AGE_DAYS;
    const to = now.getTime() - DAY_MS - slice * DAY_MS;
    const from = to - DAY_MS;
    const upper = `songs/${pad13(to)}`;
    const page = await listSongFiles({ startAfter: `songs/${pad13(from)}`, limit: 500 });
    const keys = page.files.map((f) => f.key).filter((key) => key < upper);
    if (!keys.length) return 0;
    const referenced = await prisma.songTake.findMany({
        where: { OR: [{ audioKey: { in: keys } }, { lyricsKey: { in: keys } }] },
        select: { audioKey: true, lyricsKey: true },
    });
    const known = new Set(referenced.flatMap((t) => [t.audioKey, t.lyricsKey]).filter(Boolean));
    const orphans = keys.filter((key) => !known.has(key));
    if (orphans.length) await deleteSongFiles(orphans);
    return orphans.length;
}

/**
 * Run every retention step within a time budget.
 * @param {{ now?: Date, budgetMs?: number }} [options]
 * @returns {Promise<{draftsExpired:number, factsWiped:number, takesExpired:number, songsExpired:number, filesRetried:number, orphans:number, errors:string[]}>}
 */
export async function runSongRetention({ now = new Date(), budgetMs = 20000 } = {}) {
    const started = Date.now();
    const out = { draftsExpired: 0, factsWiped: 0, takesExpired: 0, songsExpired: 0, filesRetried: 0, orphans: 0, errors: [] };
    const within = () => Date.now() - started < budgetMs;
    const step = async (name, fn) => {
        if (!within()) return;
        try {
            await fn();
        } catch (error) {
            out.errors.push(name);
            console.error(`[Songs] retention step "${name}" failed:`, error?.message || error);
        }
    };

    await step('drafts', async () => {
        const drafts = await prisma.song.findMany({
            where: { status: 'draft', updatedAt: { lt: new Date(now.getTime() - SONG.draftDays * DAY_MS) } },
            select: { id: true },
            take: BATCH,
        });
        for (const { id } of drafts) {
            if (!within()) break;
            if ((await unpublishSong(id)).ok) out.draftsExpired += 1;
        }
    });

    await step('facts', async () => {
        const cutoff = new Date(now.getTime() - 30 * DAY_MS);
        out.factsWiped = await prisma.$executeRaw`
            UPDATE "Song" SET "brief" = jsonb_set("brief", '{facts}', '[]'::jsonb), "updatedAt" = ${now}
            WHERE "status" = 'paid' AND "readyAt" < ${cutoff} AND "brief" IS NOT NULL
              AND (CASE WHEN jsonb_typeof("brief"->'facts') = 'array' THEN jsonb_array_length("brief"->'facts') ELSE 0 END) > 0`;
    });

    await step('takes', async () => {
        const cutoff = new Date(now.getTime() - 30 * DAY_MS);
        const rows = await prisma.$queryRaw`
            SELECT t."id" AS "id" FROM "SongTake" t JOIN "Song" s ON s."id" = t."songId"
            WHERE t."status" = 'ready' AND t."finishedAt" < ${cutoff} AND s."publishedTakeId" IS DISTINCT FROM t."id"
            ORDER BY t."finishedAt" ASC LIMIT ${BATCH}`;
        await removeTakes(rows.map((r) => r.id));
        out.takesExpired = rows.length;
    });

    await step('songs', async () => {
        const old = await prisma.song.findMany({
            where: { createdAt: { lt: new Date(now.getTime() - SONG.retentionDays * DAY_MS) } },
            select: { id: true },
            take: 50,
        });
        for (const { id } of old) {
            if (!within()) break;
            const res = await unpublishSong(id);
            // Rows go only once every file is really gone.
            if (res.ok && res.filesDeleted) {
                await prisma.songTake.deleteMany({ where: { songId: id } });
                await prisma.song.delete({ where: { id } });
                out.songsExpired += 1;
            }
        }
    });

    await step('retry-deletes', async () => {
        const pending = await prisma.songTake.findMany({
            where: { status: 'deleted', OR: [{ audioKey: { not: null } }, { lyricsKey: { not: null } }] },
            select: { id: true },
            take: BATCH,
        });
        if (await removeTakes(pending.map((t) => t.id))) out.filesRetried = pending.length;
    });

    // Only while songs are on: with the feature off nothing may touch the bucket.
    if (SONGS_LIVE) await step('orphans', async () => { out.orphans = await sweepOrphans(now); });

    return out;
}

/**
 * Delete every song of a card (unpublish, files, brief, lyrics, take text).
 * For code that removes a card. → { songs } how many were deleted.
 */
export async function deleteSongsForCard(pageId) {
    const songs = await prisma.song.findMany({ where: { pageId, status: { not: 'deleted' } }, select: { id: true } });
    let deleted = 0;
    for (const { id } of songs) {
        if ((await unpublishSong(id)).ok) deleted += 1;
    }
    return { songs: deleted };
}
