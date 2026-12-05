/**
 * "Their song": rendering a take, and rescuing the ones that got stuck.
 *
 * runTake(takeId) is what the queue consumer calls (through POST
 * /api/songs/run) and what `next dev` runs after the response. It is safe to
 * call twice, concurrently, or after a crash:
 *
 *   1. claim   queued, or rendering with an expired lease -> rendering, a 6 minute
 *              lease, attempts + 1 (a take is tried 3 times; attempt 3 may use the
 *              fallback provider). Only one caller wins the conditional update.
 *   2. cancel  a refunded or deleted song stops here.
 *   3. render  the provider call, aborted after 240 s.
 *   4. store   timing document and track in R2, the take becomes ready, music
 *              minutes are counted.
 *   5. publish the first ready take goes on the card (the caller purges the edge).
 *   6. mail    the "ready" email, once.
 *
 * Provider errors: busy / timeout / a retryable failure wait for the queue's
 * next delivery; auth and quota hold the take without using up an attempt (and
 * alert the owner, quota also pauses sales for an hour); `rejected` and the
 * third failed attempt fail the take, which is NOT counted against the song's
 * two paid takes, and email the buyer.
 *
 * Result: { status, http, purgeCardId? }. `http` is the status /api/songs/run
 * answers; worker.js acks 2xx/400/409/410/422 and retries everything else.
 *   ready, already_done, paused   200
 *   in_progress                   409  another worker holds the lease
 *   gone                          410  no such take, or its song was deleted or refunded
 *   failed                        422  the take was given up on
 *   retry                         503
 */

import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { queueAlert } from '@/lib/alerts';
import { isSongProviderError, renderSong } from './providers/index.js';
import { buildTimingDoc } from './timing.js';
import { deleteSongFiles, newSongBase, putSongFile } from './storage.js';
import { publishTake } from './publish.js';
import { sendSongReadyEmail, sendSongTroubleEmail } from './notify.js';
import { addUsage, pauseSales } from './budget.js';
import { scheduleTake } from './queue.js';
import {
    GIVE_UP_AFTER_MS,
    LEASE_MS,
    MAX_ATTEMPTS,
    RENDER_TIMEOUT_MS,
    REQUEUE_AFTER_MS,
    renderPaused,
} from './core.js';

const OK = (status, extra = {}) => ({ status, http: 200, ...extra });
const GONE = { status: 'gone', http: 410 };
const RETRY = { status: 'retry', http: 503 };

/** Server-side rows the owner reads in the dashboard (no lyrics, no names). */
async function recordEvent(event, { cardId, label }) {
    try {
        await prisma.supportEvent.create({ data: { event, cardId: cardId || null, label: String(label || '').slice(0, 40) || null } });
    } catch { }
}

/** Put a take that was being rendered back in the queue's hands. */
async function releaseTake(takeId, { code, holdMs = REQUEUE_AFTER_MS, refundAttempt = false }) {
    await prisma.songTake.updateMany({
        where: { id: takeId, status: 'rendering' },
        data: {
            status: 'queued',
            leaseUntil: new Date(Date.now() + holdMs),
            errorCode: code,
            ...(refundAttempt ? { attempts: { decrement: 1 } } : {}),
        },
    });
}

/**
 * Give up on a take: it is marked failed (not counted), its text is wiped, the
 * owner is alerted and the buyer gets the "trouble" email, once.
 * → { failed:boolean } (false when it had already finished)
 */
export async function failTake(takeId, code) {
    const take = await prisma.songTake.findUnique({ where: { id: takeId }, select: { id: true, songId: true, n: true, attempts: true } });
    if (!take) return { failed: false };
    const done = await prisma.songTake.updateMany({
        where: { id: takeId, status: { in: ['queued', 'rendering'] } },
        data: { status: 'failed', errorCode: String(code).slice(0, 60), finishedAt: new Date(), leaseUntil: null, spec: Prisma.DbNull },
    });
    if (done.count !== 1) return { failed: false };

    const song = await prisma.song.findUnique({ where: { id: take.songId }, select: { pageId: true } });
    queueAlert({
        title: 'A paid song take failed',
        message: `Take ${take.n} of song ${take.songId} (card ${song?.pageId || 'unknown'}) failed with "${code}" after ${take.attempts} attempt${take.attempts === 1 ? '' : 's'}. It does not count against the buyer's takes, and they have been emailed. Check the provider, then record it again for them or refund the order.`,
        level: 'critical',
        key: `song-take-failed:${take.id}`,
    });
    await recordEvent('song_take_failed', { cardId: song?.pageId, label: code });
    await sendSongTroubleEmail(take.songId, take.id);
    return { failed: true };
}

/**
 * A ready take: publish it if the song has nothing published yet, remember when
 * the song first became ready, and send the "ready" email once. Idempotent, so
 * a retried message that finds the take already ready repairs a half-finished run.
 * → the card id to purge, or undefined
 */
async function finishReady(take) {
    const published = await publishTake({ songId: take.songId, takeId: take.id, ifUnpublished: true });
    await prisma.song.updateMany({ where: { id: take.songId, readyAt: null }, data: { readyAt: new Date() } });
    await sendSongReadyEmail(take.songId);
    return published.ok && published.changed ? published.pageId : undefined;
}

function alertProvider(code, take) {
    if (code === 'auth') {
        queueAlert({
            title: 'Music provider rejected our key',
            message: `Rendering song take ${take.id} failed: the music provider refused the API key (or the plan has no music access). Paid takes are waiting. Fix ELEVENLABS_API_KEY / the plan; waiting takes are retried automatically and given up after 24 hours.`,
            level: 'critical',
            key: 'song-provider-auth',
        });
    } else if (code === 'quota') {
        queueAlert({
            title: 'Music provider is out of credit',
            message: 'The music provider reports no credit or a plan limit. Song sales are paused for an hour (and again each time this happens); paid takes already waiting are retried automatically. Top up or raise the plan.',
            level: 'critical',
            key: 'song-provider-quota',
        });
    }
}

/** @returns {Promise<{status:string, http:number, purgeCardId?:string}>} */
export async function runTake(takeId) {
    try {
        return await run(takeId);
    } catch (error) {
        // A database or storage hiccup: the lease (or the queue retry) sorts it out.
        console.error('[Songs] runTake error:', error?.message || error);
        return RETRY;
    }
}

async function run(takeId) {
    const now = new Date();
    const take = await prisma.songTake.findUnique({ where: { id: takeId } });
    if (!take || take.status === 'deleted') return GONE;
    if (take.status === 'ready') return OK('already_done', { purgeCardId: await finishReady(take) });
    if (take.status === 'failed') return { status: 'failed', http: 422 };

    const song = await prisma.song.findUnique({ where: { id: take.songId }, select: { id: true, pageId: true, status: true } });
    if (!song || song.status !== 'paid' || !take.spec) {
        await prisma.songTake.updateMany({
            where: { id: takeId, status: { in: ['queued', 'rendering'] } },
            data: { status: 'deleted', spec: Prisma.DbNull, leaseUntil: null },
        });
        return GONE;
    }
    if (renderPaused()) return OK('paused');

    const claim = await prisma.songTake.updateMany({
        where: {
            id: takeId,
            attempts: { lt: MAX_ATTEMPTS },
            OR: [
                { status: 'queued' },
                { status: 'rendering', leaseUntil: { lt: now } },
                { status: 'rendering', leaseUntil: null },
            ],
        },
        data: { status: 'rendering', leaseUntil: new Date(now.getTime() + LEASE_MS), attempts: { increment: 1 }, startedAt: take.startedAt || now },
    });
    if (claim.count === 0) {
        const fresh = await prisma.songTake.findUnique({ where: { id: takeId } });
        if (!fresh || fresh.status === 'deleted') return GONE;
        if (fresh.status === 'ready') return OK('already_done', { purgeCardId: await finishReady(fresh) });
        if (fresh.status === 'failed') return { status: 'failed', http: 422 };
        if (fresh.attempts >= MAX_ATTEMPTS) {
            await failTake(takeId, 'attempts_exhausted');
            return { status: 'failed', http: 422 };
        }
        return { status: 'in_progress', http: 409 };
    }
    const attempt = (await prisma.songTake.findUnique({ where: { id: takeId }, select: { attempts: true } }))?.attempts || take.attempts + 1;

    let result;
    try {
        result = await renderSong({
            lyrics: take.spec.lyrics,
            spec: take.spec,
            signal: AbortSignal.timeout(RENDER_TIMEOUT_MS),
            attempt,
        });
    } catch (error) {
        return handleRenderError(error, take, attempt);
    }

    // Store the track and its timing, then flip the take. Files first: a take is
    // never ready without them, and a cancelled take's files are removed below.
    const timing = buildTimingDoc({
        lyrics: take.spec.lyrics,
        words: result.words,
        durationMs: result.durationMs,
        title: take.spec.title,
        language: take.spec.language,
        chunks: take.spec.chunks,
    });
    const base = newSongBase();
    const audioKey = `${base}.${result.ext}`;
    const lyricsKey = `${base}.json`;
    try {
        await putSongFile(audioKey, result.audio, result.contentType);
        await putSongFile(lyricsKey, JSON.stringify(timing), 'application/json; charset=utf-8');
    } catch (error) {
        console.error('[Songs] storing a take failed:', error?.message || error);
        await deleteSongFiles([audioKey, lyricsKey]).catch(() => { });
        return handleRenderError(error, take, attempt);
    }

    const finished = await prisma.songTake.updateMany({
        where: { id: takeId, status: 'rendering' },
        data: {
            status: 'ready',
            audioKey,
            lyricsKey,
            durationMs: timing.durationMs,
            timing: timing.timing,
            provider: result.provider,
            providerRef: result.providerRef ? String(result.providerRef).slice(0, 120) : null,
            costMicros: Number.isFinite(result.costMicros) ? Math.round(result.costMicros) : null,
            finishedAt: new Date(),
            leaseUntil: null,
            errorCode: null,
        },
    });
    if (finished.count === 0) {
        // Deleted or refunded while it rendered: throw our own output away.
        await deleteSongFiles([audioKey, lyricsKey]).catch((error) => console.error('[Songs] cleanup of a cancelled take failed:', error?.message || error));
        return GONE;
    }

    try {
        if (result.provider !== 'mock') await addUsage({ musicMs: result.durationMs });
    } catch (error) {
        console.error('[Songs] usage not recorded:', error?.message || error);
    }
    await recordEvent('song_take_ready', { cardId: song.pageId, label: `${result.provider}:n${take.n}` });

    const purgeCardId = await finishReady({ ...take, status: 'ready' });
    return OK('ready', purgeCardId ? { purgeCardId } : {});
}

async function handleRenderError(error, take, attempt) {
    const known = isSongProviderError(error);
    const code = known ? error.code : 'failed';
    const retryable = known ? error.retryable : true;
    console.error(`[Songs] take ${take.id} attempt ${attempt} failed (${code}): ${error?.message || error}`);

    if (code === 'rejected') {
        await failTake(take.id, 'rejected');
        return { status: 'failed', http: 422 };
    }
    if (code === 'auth' || code === 'quota') {
        // Our problem, not the take's: hold it without using up an attempt.
        alertProvider(code, take);
        if (code === 'quota') await pauseSales().catch(() => { });
        await releaseTake(take.id, { code, refundAttempt: true });
        return RETRY;
    }
    if (!retryable || attempt >= MAX_ATTEMPTS) {
        await failTake(take.id, code === 'failed' ? 'render_failed' : code);
        return { status: 'failed', http: 422 };
    }
    await releaseTake(take.id, { code, holdMs: REQUEUE_AFTER_MS });
    return RETRY;
}

/**
 * Rescue takes nobody is working on: a rendering take whose lease ran out, a
 * queued one that was never picked up (its message was lost, or the queue was
 * not connected), and a take that has been stuck for a day (given up on, so the
 * buyer is told and can be refunded). Also finishes ready takes that never got
 * published. Called by the five-minute cron.
 * @returns {Promise<{requeued:number, failed:number, healed:number}>}
 */
export async function requeueStaleTakes({ now = new Date(), limit = 50 } = {}) {
    const out = { requeued: 0, failed: 0, healed: 0 };
    const cutoff = new Date(now.getTime() - REQUEUE_AFTER_MS);
    const stale = await prisma.songTake.findMany({
        where: {
            OR: [
                { status: 'rendering', leaseUntil: { lt: now } },
                { status: 'queued', leaseUntil: { lt: now } },
                { status: 'queued', leaseUntil: null, createdAt: { lt: cutoff } },
            ],
        },
        select: { id: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
        take: limit,
    });
    for (const take of stale) {
        if (now.getTime() - take.createdAt.getTime() > GIVE_UP_AFTER_MS) {
            if ((await failTake(take.id, 'gave_up')).failed) out.failed += 1;
            continue;
        }
        if (renderPaused()) continue;
        // Hold it (so the next sweep leaves it alone) and send it round again.
        const held = await prisma.songTake.updateMany({
            where: { id: take.id, status: { in: ['queued', 'rendering'] } },
            data: { status: 'queued', leaseUntil: new Date(now.getTime() + REQUEUE_AFTER_MS) },
        });
        if (held.count !== 1) continue;
        await scheduleTake(take.id);
        out.requeued += 1;
    }

    // A take that finished but whose publish or email step failed and was never retried.
    const unpublished = await prisma.$queryRaw`
        SELECT t."id" AS "id", t."songId" AS "songId"
        FROM "SongTake" t JOIN "Song" s ON s."id" = t."songId"
        WHERE t."status" = 'ready' AND s."status" = 'paid' AND s."publishedTakeId" IS NULL
          AND t."finishedAt" < ${new Date(now.getTime() - 2 * 60 * 1000)}
        ORDER BY t."finishedAt" ASC LIMIT 20`;
    for (const row of unpublished) {
        await finishReady({ id: row.id, songId: row.songId });
        out.healed += 1;
    }
    return out;
}
