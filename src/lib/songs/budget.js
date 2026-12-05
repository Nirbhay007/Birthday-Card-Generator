/**
 * "Their song": availability and spend limits.
 *
 * The caps are what keep a runaway (a bug, an abuser) cheap:
 *   SONG_DAILY_DRAFT_CAP    300  lyric drafts a day (about $10 of Claude at most)
 *   SONG_DAILY_ORDER_CAP     10  songs sold a day
 *   SONG_MONTHLY_MINUTES     55  minutes of music a month (the music plan's cap
 *                                less a margin): sales stop BEFORE a paid take
 *                                could fail for lack of credit
 * Counters live in SongUsage, one row per UTC day, and are claimed with
 * conditional updates so concurrent requests can never overshoot a cap.
 * A provider quota error also sets `pausedUntil`, which stops sales for an hour.
 */

import prisma from '@/lib/prisma';
import { SONGS_LIVE } from '@/lib/features';
import { SONG } from '@/lib/pricing';
import { readServerEnv } from '@/lib/razorpayKeys';
import { lyricsProviderName } from './lyrics.js';
import { providerReadiness } from './providers/index.js';
import {
    IN_FLIGHT_TAKE_STATUSES,
    TAKE_BUDGET_MS,
    dailyDraftCap,
    dailyOrderCap,
    monthlyMinutes,
    songsPaused,
} from './core.js';

const HOUR_MS = 60 * 60 * 1000;

/** UTC 'YYYY-MM-DD'. */
export function dayKey(now = new Date()) {
    return now.toISOString().slice(0, 10);
}

const KINDS = {
    draft: { field: 'drafts', cap: dailyDraftCap },
};

async function ensureDay(day) {
    await prisma.songUsage.createMany({ data: [{ day }], skipDuplicates: true });
}

/**
 * Claim one unit of today's budget.
 * @param {'draft'} kind
 * @returns {Promise<{ok:boolean}>} ok:false when the cap is already reached
 */
export async function takeBudget(kind, now = new Date()) {
    const { field, cap } = KINDS[kind];
    const day = dayKey(now);
    await ensureDay(day);
    const claimed = await prisma.songUsage.updateMany({
        where: { day, [field]: { lt: cap() } },
        data: { [field]: { increment: 1 } },
    });
    return { ok: claimed.count === 1 };
}

/** Return a unit claimed with takeBudget (the work did not happen). */
export async function giveBackBudget(kind, now = new Date()) {
    const { field } = KINDS[kind];
    await prisma.songUsage.updateMany({
        where: { day: dayKey(now), [field]: { gt: 0 } },
        data: { [field]: { decrement: 1 } },
    });
}

/** Add measured spend to today's row: music milliseconds, Claude micro-dollars, sold songs. */
export async function addUsage({ musicMs = 0, llmMicros = 0, orders = 0 } = {}, now = new Date()) {
    const data = {};
    if (musicMs > 0) data.musicMs = { increment: Math.round(musicMs) };
    if (llmMicros > 0) data.llmMicros = { increment: Math.round(llmMicros) };
    if (orders > 0) data.orders = { increment: Math.round(orders) };
    if (!Object.keys(data).length) return;
    const day = dayKey(now);
    await ensureDay(day);
    await prisma.songUsage.update({ where: { day }, data });
}

/** Stop sales for an hour (the music provider is out of credit). */
export async function pauseSales(now = new Date()) {
    const day = dayKey(now);
    await ensureDay(day);
    await prisma.songUsage.update({ where: { day }, data: { pausedUntil: new Date(now.getTime() + HOUR_MS) } });
}

async function monthlyMusicMs(now) {
    const prefix = `${dayKey(now).slice(0, 7)}-`;
    const sum = await prisma.songUsage.aggregate({ where: { day: { startsWith: prefix } }, _sum: { musicMs: true } });
    return sum._sum.musicMs || 0;
}

/**
 * Whether new work can start right now.
 * @param {{ forSale?: boolean }} [options]  forSale also checks the limits that
 *   stop SALES (orders per day, the monthly minutes, a quota pause)
 * @returns {Promise<{ok:boolean, reason?:'off'|'paused'|'unavailable'|'fully_booked'}>}
 *   Drafting stays open while sales are 'fully_booked'. "Fully booked" is only
 *   ever reported when a limit really is reached.
 */
export async function songsAvailable({ forSale = false, now = new Date() } = {}) {
    if (!SONGS_LIVE) return { ok: false, reason: 'off' };
    if (songsPaused()) return { ok: false, reason: 'paused' };
    if (!providerReadiness().ok) return { ok: false, reason: 'unavailable' };
    if (lyricsProviderName() === 'anthropic' && !readServerEnv('ANTHROPIC_API_KEY')) return { ok: false, reason: 'unavailable' };
    if (!forSale) return { ok: true };

    const today = await prisma.songUsage.findUnique({ where: { day: dayKey(now) } });
    if (today?.pausedUntil && today.pausedUntil > now) return { ok: false, reason: 'fully_booked' };
    if ((today?.orders || 0) >= dailyOrderCap()) return { ok: false, reason: 'fully_booked' };

    // Minutes already used this month, plus every take still to render, plus
    // the two takes this new song will want.
    const inFlight = await prisma.songTake.count({ where: { status: { in: IN_FLIGHT_TAKE_STATUSES } } });
    const needMs = (inFlight + SONG.takes) * TAKE_BUDGET_MS;
    if ((await monthlyMusicMs(now)) + needMs > monthlyMinutes() * 60000) return { ok: false, reason: 'fully_booked' };
    return { ok: true };
}
