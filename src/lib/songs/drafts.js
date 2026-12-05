/**
 * "Their song": the free part, writing and editing lyrics.
 *
 *   createSongDraft  open (or restart) the card's draft and write the first lyrics
 *   rewriteLyrics    a new draft in one of five directions (the `nudge` enum)
 *   editLyrics       the owner's own edits, checked, plus style and consent
 *
 * All three return { ok:true, song } or { ok:false, status, code, ...extra } and
 * leave the HTTP shape to the routes. Rules that keep it cheap and safe:
 *   - a lyric draft costs real money, so every one claims a unit of the day's
 *     budget (SONG_DAILY_DRAFT_CAP) and one of the song's own drafts (3 free,
 *     3 more once paid) with conditional updates; a draft that failed for our
 *     reasons gives both back, one the writer REFUSED stays counted
 *   - one open draft per card; at most 5 new songs a day per network
 *   - the model only ever sees the brief as data (lyrics.js), a rewrite takes
 *     an enum, and hand edits are moderated (contact details, a Haiku verdict,
 *     fail-closed) before they are stored
 *   - nothing here logs the brief or the lyrics
 */

import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { queueAlert } from '@/lib/alerts';
import { LyricsError, generateLyrics } from './lyrics.js';
import { ModerationError, moderateLyrics } from './moderation.js';
import {
    LIMITS,
    NUDGES,
    normalizeLyricsEdit,
    validateBrief,
    validateLyricsDoc,
} from './validate.js';
import { addUsage, giveBackBudget, takeBudget } from './budget.js';
import {
    DAY_MS,
    IN_FLIGHT_TAKE_STATUSES,
    IP_SONGS_PER_DAY,
    OPEN_SONG_STATUSES,
    draftLimit,
} from './core.js';

const WRITE_TIMEOUT_MS = 60000;
const STYLE_KEYS = ['genre', 'tone', 'voice'];

function fail(status, code, extra = {}) {
    return { ok: false, status, code, ...extra };
}

/**
 * A lyric-writer failure -> { refusal, refused }. `refused` is true when the
 * writer declined the brief (the draft stays counted); false when we failed
 * (the draft is given back).
 */
function lyricsFailure(error) {
    if (error instanceof LyricsError) {
        if (error.code === 'brief_rejected') return { refusal: fail(422, 'brief_rejected', { reason: error.reason || null }), refused: true };
        if (error.code === 'auth' || error.code === 'quota') {
            queueAlert({
                title: error.code === 'auth' ? 'Lyric writer rejected our key' : 'Lyric writer is out of credit',
                message: `Song lyrics cannot be written: ${error.message} Drafts answer "busy" until this is fixed; check ANTHROPIC_API_KEY and the Anthropic spend limit.`,
                level: 'critical',
                key: `song-lyrics-${error.code}`,
            });
        }
    } else {
        console.error('[Songs] lyric writer error:', error?.message || error);
    }
    return { refusal: fail(503, 'lyrics_busy'), refused: false };
}

async function recordLlmSpend(costMicros) {
    try {
        await addUsage({ llmMicros: costMicros });
    } catch (error) {
        console.error('[Songs] spend not recorded:', error?.message || error);
    }
}

async function reload(songId) {
    return prisma.song.findUnique({ where: { id: songId } });
}

// ------------------------------------------------------------------- drafts

/**
 * @param {object} args
 * @param {object} args.page    the owner's card (requireOwnerOfCard)
 * @param {object} args.brief   the raw brief from the client
 * @param {string|null} args.ipHash
 */
export async function createSongDraft({ page, brief, ipHash }) {
    const checked = validateBrief(brief);
    if (!checked.ok) return fail(400, 'invalid_brief', { errors: checked.errors });

    const existing = await prisma.song.findFirst({
        where: { pageId: page.id, status: { in: OPEN_SONG_STATUSES } },
        orderBy: { createdAt: 'desc' },
    });
    if (existing?.status === 'paid') return fail(409, 'song_exists');

    if (!existing && ipHash) {
        const recent = await prisma.song.count({ where: { ipHash, createdAt: { gte: new Date(Date.now() - DAY_MS) } } });
        if (recent >= IP_SONGS_PER_DAY) return fail(429, 'ip_limit');
    }
    if (!(await takeBudget('draft')).ok) return fail(429, 'daily_cap');

    let song = existing;
    if (song) {
        const claim = await prisma.song.updateMany({
            where: { id: song.id, status: 'draft', draftsUsed: { lt: draftLimit(song) } },
            data: { draftsUsed: { increment: 1 } },
        });
        if (claim.count === 0) {
            await giveBackBudget('draft');
            return fail(429, 'draft_limit');
        }
    } else {
        song = await prisma.song.create({
            data: { pageId: page.id, status: 'draft', brief: checked.brief, draftsUsed: 1, ipHash },
        });
        // Two requests may have opened a draft at once: the oldest wins, the other steps aside.
        const open = await prisma.song.findMany({ where: { pageId: page.id, status: 'draft' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
        if (open.length > 1 && open[0].id !== song.id) {
            await prisma.song.delete({ where: { id: song.id } });
            await giveBackBudget('draft');
            return fail(409, 'locked');
        }
    }

    let written;
    try {
        written = await generateLyrics({ brief: checked.brief, signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) });
    } catch (error) {
        const { refusal, refused } = lyricsFailure(error);
        if (!existing) {
            // A refused brief keeps its row (counted toward the per-network limit, text wiped); anything else is erased.
            if (refused) {
                await prisma.song.update({ where: { id: song.id }, data: { status: 'deleted', deletedAt: new Date(), brief: Prisma.DbNull } });
            } else {
                await prisma.song.delete({ where: { id: song.id } });
            }
        } else if (!refused) {
            await prisma.song.updateMany({ where: { id: song.id, draftsUsed: { gt: 0 } }, data: { draftsUsed: { decrement: 1 } } });
        }
        if (!refused) await giveBackBudget('draft');
        return refusal;
    }

    await recordLlmSpend(written.costMicros);
    await prisma.song.updateMany({
        where: { id: song.id, status: 'draft' },
        data: { brief: checked.brief, lyrics: written.lyrics, lyricsVersion: { increment: 1 } },
    });
    return { ok: true, song: await reload(song.id) };
}

/**
 * A new draft of the same song in one direction.
 * @param {object} args
 * @param {object} args.song   the owner's Song row (requireOwnerOfSong)
 * @param {string} args.nudge  one of NUDGES
 */
export async function rewriteLyrics({ song, nudge }) {
    if (!NUDGES.includes(nudge)) return fail(400, 'invalid_nudge');
    if (!OPEN_SONG_STATUSES.includes(song.status) || !song.brief || !song.lyrics) return fail(409, 'locked');

    if (!(await takeBudget('draft')).ok) return fail(429, 'daily_cap');
    const claim = await prisma.song.updateMany({
        where: { id: song.id, status: song.status, draftsUsed: { lt: draftLimit(song) } },
        data: { draftsUsed: { increment: 1 } },
    });
    if (claim.count === 0) {
        await giveBackBudget('draft');
        return fail(429, 'draft_limit');
    }

    let written;
    try {
        written = await generateLyrics({ brief: song.brief, nudge, previous: song.lyrics, signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) });
    } catch (error) {
        const { refusal, refused } = lyricsFailure(error);
        if (!refused) {
            await prisma.song.updateMany({ where: { id: song.id, draftsUsed: { gt: 0 } }, data: { draftsUsed: { decrement: 1 } } });
            await giveBackBudget('draft');
        }
        return refusal;
    }

    await recordLlmSpend(written.costMicros);
    await prisma.song.updateMany({
        where: { id: song.id, status: { in: OPEN_SONG_STATUSES } },
        data: { lyrics: written.lyrics, lyricsVersion: { increment: 1 } },
    });
    return { ok: true, song: await reload(song.id) };
}

// -------------------------------------------------------------------- edits

/**
 * The owner's edits: `{ lyrics?, style?:{genre?,tone?,voice?}, consent? }`.
 * Only the display text of each line and the title come from the client; what
 * is sung is derived here (validate.normalizeLyricsEdit), and nothing is
 * stored that did not pass the contact-detail check and the Haiku verdict.
 * @param {object} args
 * @param {object} args.song
 * @param {object} args.body  the parsed request body
 */
export async function editLyrics({ song, body }) {
    if (!OPEN_SONG_STATUSES.includes(song.status)) return fail(409, 'locked');
    if (JSON.stringify(body ?? {}).length > LIMITS.editBytesMax + 512) return fail(413, 'too_large');

    const takes = await prisma.songTake.findMany({ where: { songId: song.id }, select: { status: true } });
    if (takes.some((t) => IN_FLIGHT_TAKE_STATUSES.includes(t.status))) return fail(409, 'locked');

    const data = {};

    if (body?.style !== undefined) {
        if (!song.brief) return fail(409, 'locked');
        const picked = {};
        for (const key of STYLE_KEYS) {
            if (body.style && typeof body.style[key] === 'string') picked[key] = body.style[key];
        }
        const merged = validateBrief({ ...song.brief, ...picked });
        if (!merged.ok) return fail(400, 'invalid_brief', { errors: merged.errors });
        data.brief = merged.brief;
    }

    if (body?.lyrics !== undefined) {
        if (!song.lyrics) return fail(409, 'locked');
        if (JSON.stringify(body.lyrics ?? null).length > LIMITS.editBytesMax) return fail(413, 'too_large');
        const checked = validateLyricsDoc(normalizeLyricsEdit(body.lyrics, song.lyrics), data.brief || song.brief);
        if (!checked.ok) {
            return fail(400, 'invalid_lyrics', { errors: checked.errors.map(({ code, message, section, line }) => ({ code, message, section, line })) });
        }
        if (JSON.stringify(checked.doc) !== JSON.stringify(song.lyrics)) {
            let verdict;
            try {
                verdict = await moderateLyrics({ lyrics: checked.doc, brief: data.brief || song.brief, signal: AbortSignal.timeout(30000) });
            } catch (error) {
                if (!(error instanceof ModerationError)) console.error('[Songs] moderation error:', error?.message || error);
                return fail(503, 'lyrics_busy');
            }
            await recordLlmSpend(verdict.costMicros);
            if (!verdict.ok) return fail(422, 'lyrics_rejected', { verdict: verdict.verdict, line: verdict.line });
            data.lyrics = checked.doc;
            data.lyricsVersion = { increment: 1 };
        }
    }

    if (body?.consent === true && !song.consentAt) data.consentAt = new Date();
    if (body?.consent === false && song.status === 'draft') data.consentAt = null;

    if (Object.keys(data).length) {
        await prisma.song.updateMany({ where: { id: song.id, status: { in: OPEN_SONG_STATUSES } }, data });
    }
    return { ok: true, song: await reload(song.id) };
}
