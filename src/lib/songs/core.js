/**
 * "Their song": the shared constants, response helpers and take creation used
 * by every song route and runtime lib.
 *
 * Money and lifecycle in one picture:
 *   Song     draft -> paid -> (refunded | deleted)         one open draft per card
 *   SongTake queued -> rendering -> ready | failed | deleted   slots n = 1..5
 * A take's `spec` is the frozen provider input and embeds the lyrics, so it is
 * personal data: publish.js / retention.js wipe it whenever a song is deleted.
 *
 * Owner endpoints answer { success, ... } and, on a refusal,
 * { success:false, code, error, ...extra } with a stable `code` (see
 * ERROR_COPY) and `Cache-Control: no-store`.
 */

import crypto from 'crypto';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { ipBucket } from '@/lib/rateLimit';
import { SONG } from '@/lib/pricing';
import { SONGS_LIVE } from '@/lib/features';
import { readServerEnv } from '@/lib/razorpayKeys';
import { buildSpec } from './styles.js';
import { scheduleTake } from './queue.js';

// ------------------------------------------------------------------ limits

/** A take is tried this many times; attempt 3 may use the fallback provider. */
export const MAX_ATTEMPTS = 3;
/** One worker owns a rendering take for this long. */
export const LEASE_MS = 6 * 60 * 1000;
/** The provider call is aborted after this long (the lease outlives it). */
export const RENDER_TIMEOUT_MS = 240000;
/** The cron re-queues a take that nobody picked up for this long. */
export const REQUEUE_AFTER_MS = 10 * 60 * 1000;
/** A paid take still unfinished after this long is given up (the owner is told and refunds). */
export const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1000;
/** Typical render time, for the owner's progress estimate. */
export const TYPICAL_RENDER_SEC = 90;
/** What one take is budgeted at in the monthly music-minutes check. */
export const TAKE_BUDGET_MS = 90000;
/** New songs one network may open per day. */
export const IP_SONGS_PER_DAY = 5;

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Takes that use up one of the song's paid takes (a failed take is free). */
export const COUNTED_TAKE_STATUSES = ['ready', 'queued', 'rendering'];
export const IN_FLIGHT_TAKE_STATUSES = ['queued', 'rendering'];
/** A song the owner can still work on. */
export const OPEN_SONG_STATUSES = ['draft', 'paid'];

// ----------------------------------------------------------------- runtime

function envFlag(name) {
    return ['1', 'true', 'yes'].includes(readServerEnv(name).toLowerCase());
}

/** SONGS_PAUSED=1: no new songs or sales; paid takes keep rendering. */
export function songsPaused() {
    return envFlag('SONGS_PAUSED');
}

/** SONG_RENDER_PAUSED=1: takes wait in the queue (nothing is lost). */
export function renderPaused() {
    return envFlag('SONG_RENDER_PAUSED');
}

export function intEnv(name, fallback) {
    const n = Math.floor(Number(readServerEnv(name)));
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function dailyDraftCap() {
    return intEnv('SONG_DAILY_DRAFT_CAP', 100);
}

export function dailyOrderCap() {
    return intEnv('SONG_DAILY_ORDER_CAP', 10);
}

/** Minutes of music the plan allows per month, minus the owner's safety margin (set it to ~90% of the plan). */
export function monthlyMinutes() {
    return intEnv('SONG_MONTHLY_MINUTES', 55);
}

/** sha256 of the network and a secret salt, or null when no salt exists. */
export function hashIp(ip) {
    if (!ip) return null;
    const salt = readServerEnv('SONG_IP_SALT')
        || readServerEnv('CRON_SECRET')
        || (process.env.NODE_ENV !== 'production' ? 'dev-song-ip-salt' : '');
    if (!salt) return null;
    return crypto.createHash('sha256').update(`${ipBucket(ip)}|${salt}`).digest('hex');
}

// --------------------------------------------------------------------- ids

const ROW_ID_RE = /^[a-z0-9]{20,40}$/i;

/** A cuid-shaped id, or ''. */
export function cleanRowId(value) {
    return typeof value === 'string' && ROW_ID_RE.test(value) ? value : '';
}

// --------------------------------------------------------------- responses

const NO_STORE = { 'Cache-Control': 'no-store' };

export function songJson(body, status = 200, headers = {}) {
    return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

export const ERROR_COPY = {
    not_owner: 'To work on this song, open the card on the phone you made it on.',
    not_found: 'We could not find that song.',
    off: 'Songs are not available right now.',
    songs_paused: 'Songs are paused for a short while. Your draft is saved.',
    fully_booked: 'We are fully booked for songs right now. Please try again a little later.',
    invalid_body: 'That request was not understood.',
    invalid_brief: 'Please check the details you filled in.',
    invalid_lyrics: 'The lyrics need a small fix.',
    invalid_nudge: 'That rewrite is not available.',
    invalid_take: 'That take could not be found.',
    brief_rejected: 'We cannot write a song from these details. Please try different ones.',
    lyrics_rejected: 'These lyrics cannot go in a song. Please change the highlighted line.',
    lyrics_busy: 'The lyric writer is busy. Nothing was used up: please try again in a moment.',
    draft_limit: 'You have used all the lyric drafts for this song.',
    ip_limit: 'Too many songs were started from this network today. Please try again tomorrow.',
    daily_cap: 'A lot of songs are being written right now. Please try again in a little while.',
    song_exists: 'This card already has a song.',
    song_not_ready: 'Finish the lyrics and the consent line first.',
    already_paid: 'This song is already paid for.',
    locked: 'This song cannot be changed right now.',
    too_large: 'That is too much text for a song.',
    not_paid: 'Pay for the song first.',
    take_in_progress: 'A take is already being recorded.',
    no_takes_left: 'This song has no takes left.',
    take_not_ready: 'That take is not ready yet.',
    challenge_failed: 'We could not check that you are a person. Please reload the page and try again.',
    rate_limited: 'Slow down for a moment.',
    unavailable: 'Songs are not available right now.',
    server_error: 'Something went wrong on our side. Nothing was charged. Please try again.',
};

/** A refusal: { success:false, code, error, ...extra } */
export function songError(status, code, extra = {}, headers = {}) {
    return songJson({ success: false, code, error: ERROR_COPY[code] || 'Something went wrong.', ...extra }, status, headers);
}

/** { ok:false, status, code, ...extra } from a lib -> the HTTP refusal. */
export function songRefusal({ status, code, ...extra }) {
    return songError(status, code, extra);
}

/** The 404 every song route except delete, audio and the internal ones gives when songs are off. */
export function gateResponse() {
    return SONGS_LIVE ? null : songError(404, 'off');
}

/** Why songsAvailable() said no -> the HTTP refusal. */
export function availabilityResponse(reason) {
    if (reason === 'off') return songError(404, 'off');
    if (reason === 'fully_booked') return songError(503, 'fully_booked');
    if (reason === 'paused') return songError(503, 'songs_paused');
    return songError(503, 'unavailable');
}

// ------------------------------------------------------------------- takes

export function countedTakes(takes) {
    return (takes || []).filter((t) => COUNTED_TAKE_STATUSES.includes(t.status)).length;
}

/** Paid takes still available on a song (never below 0). */
export function takesLeft(song, takes) {
    return Math.max(0, (song?.takesAllowed ?? SONG.takes) - countedTakes(takes));
}

/** Lyric drafts allowed on a song: the free ones, plus the paid ones once it is paid. */
export function draftLimit(song) {
    return SONG.freeDrafts + (song?.status === 'paid' ? SONG.paidDrafts : 0);
}

/**
 * Open a take on a paid song and hand it to the queue.
 *   auto:true   the first take, started by the payment: slot 1, idempotent
 *   auto:false  an owner's retake: needs a free take and none in flight
 * → { ok:true, take, existing } | { ok:false, code }
 *   code: not_found | not_paid | locked | song_not_ready | take_in_progress | no_takes_left
 * The frozen `spec` (styles, timed chunks, lyrics) is built from the song as it
 * is right now, so later edits never change a take that is already queued.
 */
export async function startTake(songId, { auto = false } = {}) {
    const song = await prisma.song.findUnique({ where: { id: songId } });
    if (!song) return { ok: false, code: 'not_found' };
    if (song.status === 'draft') return { ok: false, code: 'not_paid' };
    if (song.status !== 'paid') return { ok: false, code: 'locked' };
    if (!song.brief || !song.lyrics) return { ok: false, code: 'song_not_ready' };

    const takes = await prisma.songTake.findMany({
        where: { songId },
        select: { id: true, n: true, status: true },
        orderBy: { n: 'asc' },
    });

    if (auto) {
        const first = takes.find((t) => t.n === 1);
        if (first) {
            // A retried grant: the take exists. If it is still waiting, nudge the queue again.
            if (first.status === 'queued') await scheduleTake(first.id);
            return { ok: true, take: await prisma.songTake.findUnique({ where: { id: first.id } }), existing: true };
        }
    } else {
        if (takes.some((t) => IN_FLIGHT_TAKE_STATUSES.includes(t.status))) return { ok: false, code: 'take_in_progress' };
        if (countedTakes(takes) >= song.takesAllowed) return { ok: false, code: 'no_takes_left' };
    }

    const n = takes.reduce((max, t) => Math.max(max, t.n), 0) + 1;
    if (n > SONG.maxSlots) return { ok: false, code: 'no_takes_left' };

    const spec = { ...buildSpec({ brief: song.brief, lyrics: song.lyrics }), lyrics: song.lyrics };
    let take;
    try {
        take = await prisma.songTake.create({ data: { songId, n, status: 'queued', spec } });
    } catch (error) {
        // The unique (songId, n) slot: another request made this take a moment ago.
        if (error?.code !== 'P2002') throw error;
        const existing = await prisma.songTake.findUnique({ where: { songId_n: { songId, n } } });
        return auto && existing ? { ok: true, take: existing, existing: true } : { ok: false, code: 'take_in_progress' };
    }
    await scheduleTake(take.id);
    return { ok: true, take, existing: false };
}
