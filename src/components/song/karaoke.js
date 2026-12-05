/**
 * "Their song": the lyric clock, as plain functions.
 *
 * The timing document (src/lib/songs/timing.js) is
 *   { v:1, title, language, timing:'word'|'line', durationMs,
 *     lines:[{ k, t, s, e, w:[[wordIdx, sMs, eMs]] }] }
 * (k = section kind, t = the line as displayed, s/e = line start/end, w = the
 * time of each displayed word, empty for 'line' timing). Everything here turns
 * that into what a screen needs and answers "what is being sung at 41.2 s?".
 *
 * Pure on purpose (no imports, no React, no window): the player, the status
 * video and the node tests share it.
 */

/** Words the browser split on whitespace, the way timing.js counted them. */
export function splitDisplayWords(text) {
    return String(text ?? '').split(/\s+/).filter(Boolean);
}

/**
 * Validate and shape a fetched timing document. Anything wrong returns null
 * (the player then says the synced lyrics could not load) rather than half
 * a clock.
 * @returns {null | { timing:'word'|'line', durationMs:number, title:string, lines:Array<{k:string,t:string,s:number,e:number,words:Array<{text:string,s:number,e:number}>}> }}
 */
export function buildTimeline(doc) {
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.lines) || doc.lines.length === 0) return null;
    const timing = doc.timing === 'word' ? 'word' : 'line';
    const lines = [];
    let prevStart = 0;
    for (const raw of doc.lines) {
        if (!raw || typeof raw.t !== 'string' || !raw.t.trim()) continue;
        const s = Number.isFinite(raw.s) ? Math.max(prevStart, Math.round(raw.s)) : prevStart;
        const e = Number.isFinite(raw.e) ? Math.max(s, Math.round(raw.e)) : s;
        const texts = splitDisplayWords(raw.t);
        const timed = new Map();
        if (timing === 'word' && Array.isArray(raw.w)) {
            for (const entry of raw.w) {
                if (Array.isArray(entry) && Number.isInteger(entry[0]) && Number.isFinite(entry[1]) && Number.isFinite(entry[2])) {
                    timed.set(entry[0], { s: Math.round(entry[1]), e: Math.round(entry[2]) });
                }
            }
        }
        const words = texts.map((text, i) => ({ text, s: timed.get(i)?.s ?? -1, e: timed.get(i)?.e ?? -1 }));
        // A word with no time inherits the one before it; the first takes the line's start.
        let last = s;
        for (const word of words) {
            if (word.s < 0) { word.s = last; word.e = last; } else last = word.s;
        }
        lines.push({ k: typeof raw.k === 'string' ? raw.k : 'verse', t: raw.t.trim(), s, e, words });
        prevStart = s;
    }
    if (!lines.length) return null;
    const durationMs = Number.isFinite(doc.durationMs) && doc.durationMs > 0
        ? Math.round(doc.durationMs)
        : lines[lines.length - 1].e + 2000;
    return { timing, durationMs, title: typeof doc.title === 'string' ? doc.title : '', lines };
}

/** Index of the line being sung at `ms` (the last one that has started), or -1 before the first. */
export function activeLine(lines, ms) {
    let lo = 0;
    let hi = (lines?.length || 0) - 1;
    let found = -1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (lines[mid].s <= ms) { found = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return found;
}

/** Index of the word being sung inside a line at `ms`, or -1 before its first word. */
export function activeWord(line, ms) {
    const words = line?.words || [];
    let found = -1;
    for (let i = 0; i < words.length; i += 1) {
        if (words[i].s <= ms) found = i; else break;
    }
    return found;
}

/** Lines grouped by consecutive section kind: [{ k, from, lines }] (`from` = index of its first line). */
export function groupSections(lines) {
    const out = [];
    (lines || []).forEach((line, i) => {
        const last = out[out.length - 1];
        if (last && last.k === line.k) last.lines.push(line);
        else out.push({ k: line.k, from: i, lines: [line] });
    });
    return out;
}

/** 88000 → '1:28'. */
export function formatClock(ms) {
    const total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** The lyrics as plain text, a blank line between sections. */
export function plainLyrics(timeline) {
    return groupSections(timeline?.lines).map((section) => section.lines.map((l) => l.t).join('\n')).join('\n\n');
}

/**
 * The slice of the song the status video uses: the first chorus (a little
 * before its first line), at most `maxMs`. Falls back to the start of the
 * lyrics when the song has no chorus line.
 * @returns {{ startMs:number, endMs:number }}
 */
export function videoWindow(timeline, maxMs = 30000) {
    const lines = timeline?.lines || [];
    const duration = timeline?.durationMs || 0;
    const chorus = lines.find((l) => l.k === 'chorus') || lines[0];
    const startMs = Math.max(0, (chorus?.s ?? 0) - 500);
    const endMs = Math.min(duration || startMs + maxMs, startMs + maxMs);
    return { startMs, endMs: Math.max(startMs + 1000, endMs) };
}

/** Wrap `text` into lines no wider than `maxWidth` (px) using a measuring function. Words are never split. */
export function wrapWords(words, maxWidth, measure) {
    const rows = [];
    let row = [];
    let rowWidth = 0;
    const space = measure(' ');
    for (let i = 0; i < words.length; i += 1) {
        const w = measure(words[i]);
        const next = row.length ? rowWidth + space + w : w;
        if (row.length && next > maxWidth) {
            rows.push(row);
            row = [i];
            rowWidth = w;
        } else {
            row.push(i);
            rowWidth = next;
        }
    }
    if (row.length) rows.push(row);
    return rows;
}
