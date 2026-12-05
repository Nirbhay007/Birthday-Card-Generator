/**
 * "Their song": what the owner's screens receive.
 *
 *   SongView = { id, cardId, status, brief, lyrics, lyricsVersion, consent,
 *     draftsLeft, takesLeft, paid, publishedTakeId, readyAt,
 *     takes:[{ id, n, status, startedAt, etaSec, audioUrl, lyricsUrl,
 *              durationMs, timing, errorCode }] }
 *
 * The brief and lyrics go to the owner only (every song route is owner-only);
 * `spec` (the frozen provider input) never leaves the server.
 */

import { SONG } from '@/lib/pricing';
import { TYPICAL_RENDER_SEC, draftLimit, takesLeft } from './core.js';
import { songFileUrl } from './storage.js';

/** One take, shaped for the client. `etaSec` is an estimate and only set while it renders. */
export function takeView(take, now = Date.now()) {
    const waiting = take.status === 'queued' || take.status === 'rendering';
    const since = (take.startedAt || take.createdAt)?.getTime?.() ?? now;
    const ready = take.status === 'ready';
    return {
        id: take.id,
        n: take.n,
        status: take.status,
        startedAt: take.startedAt ? take.startedAt.toISOString() : null,
        etaSec: waiting ? Math.max(5, TYPICAL_RENDER_SEC - Math.round((now - since) / 1000)) : null,
        audioUrl: ready ? songFileUrl(take.audioKey) : null,
        lyricsUrl: ready ? songFileUrl(take.lyricsKey) : null,
        durationMs: ready ? take.durationMs ?? null : null,
        timing: ready ? take.timing ?? null : null,
        errorCode: take.status === 'failed' ? take.errorCode ?? 'failed' : null,
    };
}

/** @param {object} song a Song row  @param {object[]} takes its SongTake rows */
export function songView(song, takes = [], now = Date.now()) {
    const sorted = [...takes].sort((a, b) => a.n - b.n);
    return {
        id: song.id,
        cardId: song.pageId,
        status: song.status,
        brief: song.brief ?? null,
        lyrics: song.lyrics ?? null,
        lyricsVersion: song.lyricsVersion,
        consent: !!song.consentAt,
        draftsLeft: Math.max(0, draftLimit(song) - song.draftsUsed),
        takesLeft: song.status === 'paid' ? takesLeft(song, sorted) : song.takesAllowed,
        paid: song.status === 'paid',
        publishedTakeId: song.publishedTakeId ?? null,
        readyAt: song.readyAt ? song.readyAt.toISOString() : null,
        takes: sorted.filter((t) => t.status !== 'deleted').map((t) => takeView(t, now)),
    };
}

// The card's own free-text relationship (create form) -> the song brief's enum.
const RELATIONSHIP_HINTS = {
    mom: 'mother', mother: 'mother', mum: 'mother',
    dad: 'father', father: 'father',
    partner: 'partner', boyfriend: 'partner', girlfriend: 'partner',
    husband: 'spouse', wife: 'spouse', spouse: 'spouse',
    'best friend': 'best_friend', friend: 'friend',
    grandma: 'grandparent', grandpa: 'grandparent', grandmother: 'grandparent', grandfather: 'grandparent',
    sister: 'sister', brother: 'brother', son: 'son', daughter: 'daughter',
    colleague: 'colleague', boss: 'colleague', teacher: 'colleague',
};

/** The brief relationship that best matches the card's label, or null. */
export function suggestRelationship(label) {
    const key = typeof label === 'string' ? label.trim().toLowerCase() : '';
    return key ? RELATIONSHIP_HINTS[key] || 'other' : null;
}

/** The slice of the card the studio prefills the brief from. */
export function cardView(page) {
    return {
        id: page.id,
        recipientName: page.recipientName || '',
        senderName: page.senderName || '',
        relationship: page.relationship || '',
        suggestedRelationship: suggestRelationship(page.relationship),
        age: Number.isInteger(page.age) ? page.age : null,
        hasSong: !!page.songUrl,
    };
}

/** Limits the studio shows ("2 rewrites left"). */
export function songLimits() {
    return {
        freeDrafts: SONG.freeDrafts,
        paidDrafts: SONG.paidDrafts,
        takes: SONG.takes,
        lengthSec: SONG.lengthSec,
    };
}
