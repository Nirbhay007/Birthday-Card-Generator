/**
 * "Their song": lyric timing.
 *
 * Pure (no imports) so Node, route handlers and Playwright specs can load it.
 *
 * Providers do not agree on word timestamps (ElevenLabs documents a
 * `words_timestamps` array but not its item fields), so extractWords() takes
 * the first array of `{word|text, start|start_ms}` objects it finds and works
 * out for itself whether the numbers are seconds or milliseconds. When too few
 * of the provider's words line up with the lyrics we sing, buildTimingDoc()
 * falls back to an honest estimate: whole lines, weighted by syllables.
 *
 * TimingDoc = { v:1, title, language, timing:'word'|'line', durationMs,
 *               lines:[{ k, t, s, e, w:[[wordIdx, sMs, eMs]] }] }
 *   k = section kind, t = display text, s/e = line start/end, w = display-word
 *   timings (empty for 'line' timing).
 */

export const ALIGN_MIN_RATIO = 0.6;
// Lines are spread across this slice of the track when nothing better is known.
export const LINE_SPREAD = { from: 0.06, to: 0.94 };

export function normalizeToken(value) {
    return String(value ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

export function splitWords(text) {
    return String(text ?? '').split(/\s+/).filter(Boolean);
}

/** Rough syllable count; good enough to weight line lengths. Devanagari aware. */
export function estimateSyllables(text) {
    let total = 0;
    for (const word of splitWords(text)) {
        let n = 0;
        let hasDevanagari = false;
        let bases = 0;
        let viramas = 0;
        for (const ch of word) {
            const c = ch.codePointAt(0);
            if (c >= 0x0900 && c <= 0x097f) {
                hasDevanagari = true;
                if ((c >= 0x0904 && c <= 0x0914) || (c >= 0x0915 && c <= 0x0939) || (c >= 0x0958 && c <= 0x095f)) bases += 1;
                if (c === 0x094d) viramas += 1;
            }
        }
        if (hasDevanagari) {
            n = Math.max(1, bases - viramas);
        } else {
            const lower = word.toLowerCase().replace(/[^a-z]/g, '');
            n = (lower.match(/[aeiouy]+/g) || []).length;
            if (n > 1 && /[^aeiouyl]e$/.test(lower) && !/ee$/.test(lower)) n -= 1;
            n = Math.max(1, n);
        }
        total += n;
    }
    return Math.max(1, total);
}

// ---------------------------------------------------------------- extraction

const WORD_KEYS = ['word', 'text', 'w', 'token', 'value'];
// [key, unit]; unit null = decide from the numbers.
const START_KEYS = [
    ['start_ms', 'ms'], ['startMs', 'ms'], ['start_time_ms', 'ms'], ['startTimeMs', 'ms'],
    ['start_s', 's'], ['start_sec', 's'], ['start_seconds', 's'], ['startSeconds', 's'],
    ['start', null], ['start_time', null], ['startTime', null], ['begin', null], ['from', null], ['offset', null],
];
const END_KEYS = [
    ['end_ms', 'ms'], ['endMs', 'ms'], ['end_time_ms', 'ms'], ['endTimeMs', 'ms'],
    ['end_s', 's'], ['end_sec', 's'], ['end_seconds', 's'], ['endSeconds', 's'],
    ['end', null], ['end_time', null], ['endTime', null], ['to', null],
];

function readKey(obj, keys) {
    for (const [key, unit] of keys) {
        const v = obj[key];
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return { value: v, unit };
    }
    return null;
}

function readWordText(obj) {
    for (const key of WORD_KEYS) {
        const v = obj[key];
        if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return null;
}

function readItem(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    if (typeof item.type === 'string' && item.type !== 'word') return null; // spacing / audio events
    const w = readWordText(item);
    const s = readKey(item, START_KEYS);
    if (w === null || !s) return null;
    return { w, s, e: readKey(item, END_KEYS) };
}

function isWordArray(arr) {
    if (!Array.isArray(arr) || arr.length < 2) return false;
    const sample = arr.slice(0, 8);
    const ok = sample.filter((it) => readItem(it)).length;
    return ok >= Math.ceil(sample.length * 0.6);
}

function findWordArray(node, key, depth, out) {
    if (depth > 6 || node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
        if (isWordArray(node)) {
            out.push({ arr: node, preferred: /word/i.test(key || '') });
            return;
        }
        for (const child of node.slice(0, 50)) findWordArray(child, key, depth + 1, out);
        return;
    }
    for (const [k, v] of Object.entries(node)) findWordArray(v, k, depth + 1, out);
}

/**
 * Pull `[{w, s, e}]` (integer ms, sorted, non-overlapping starts) out of a
 * provider JSON blob, or null when it holds no usable word timestamps.
 * `expectedMs` (the planned or measured track length) settles seconds vs ms.
 */
export function extractWords(json, { expectedMs = 0 } = {}) {
    const found = [];
    findWordArray(json, '', 0, found);
    if (!found.length) return null;
    const chosen = found.find((f) => f.preferred) || found[0];
    const items = chosen.arr.map(readItem).filter(Boolean);
    if (!items.length) return null;

    const maxValue = items.reduce((m, it) => Math.max(m, it.e?.value ?? 0, it.s.value), 0);
    let ambiguousScale = 1; // ms per unit for keys without a unit in their name
    if (expectedMs > 0) ambiguousScale = maxValue < expectedMs / 50 ? 1000 : 1;
    else ambiguousScale = maxValue < 600 ? 1000 : 1;

    const toMs = (r) => Math.round(r.value * (r.unit === 'ms' ? 1 : r.unit === 's' ? 1000 : ambiguousScale));
    const words = items.map((it) => ({ w: it.w, s: toMs(it.s), e: it.e ? toMs(it.e) : -1 }));
    words.sort((a, b) => a.s - b.s);
    for (let i = 0; i < words.length; i += 1) {
        const next = words[i + 1];
        if (words[i].e < words[i].s) words[i].e = next ? Math.max(words[i].s, next.s) : words[i].s + 300;
    }
    return words;
}

// ----------------------------------------------------------------- alignment

function editDistanceAtMostOne(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    let j = 0;
    let edits = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) { i += 1; j += 1; continue; }
        edits += 1;
        if (edits > 1) return false;
        if (a.length > b.length) i += 1;
        else if (b.length > a.length) j += 1;
        else { i += 1; j += 1; }
    }
    return edits + (a.length - i) + (b.length - j) <= 1;
}

function tokensMatch(a, b) {
    if (a === b) return true;
    if (a.length < 4 || b.length < 4) return false;
    return editDistanceAtMostOne(a, b);
}

/** Sung tokens per lyrics line, normalised. */
function sungTokens(lyrics) {
    const lines = [];
    for (const section of lyrics?.sections || []) {
        for (const line of section.lines || []) {
            lines.push({ kind: section.kind, text: line.text, sing: line.sing || line.text });
        }
    }
    return lines.map((l) => ({
        ...l,
        tokens: splitWords(l.sing).map(normalizeToken).filter(Boolean),
        displayCount: splitWords(l.text).length,
    }));
}

/**
 * Order-preserving match (LCS) between the words we asked to be sung and the
 * words the provider returned. Returns the per-sung-token provider index (or
 * -1) and the share of sung tokens that matched.
 */
export function alignWords(lyrics, words) {
    const lines = sungTokens(lyrics);
    const sung = lines.flatMap((l) => l.tokens);
    const provider = (words || []).map((w) => normalizeToken(w.w));
    const n = sung.length;
    const m = provider.length;
    if (!n || !m) return { ratio: 0, matched: 0, total: n, pairs: new Array(n).fill(-1), lines };

    const width = m + 1;
    const table = new Uint16Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i -= 1) {
        for (let j = m - 1; j >= 0; j -= 1) {
            table[i * width + j] = provider[j] && tokensMatch(sung[i], provider[j])
                ? table[(i + 1) * width + j + 1] + 1
                : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
        }
    }
    const pairs = new Array(n).fill(-1);
    let i = 0;
    let j = 0;
    let matched = 0;
    while (i < n && j < m) {
        if (provider[j] && tokensMatch(sung[i], provider[j]) && table[i * width + j] === table[(i + 1) * width + j + 1] + 1) {
            pairs[i] = j;
            matched += 1;
            i += 1;
            j += 1;
        } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
            i += 1;
        } else {
            j += 1;
        }
    }
    return { ratio: matched / n, matched, total: n, pairs, lines };
}

// -------------------------------------------------------------- word timing

function wordTimingLines(lyrics, words, durationMs, aligned) {
    const { pairs, lines } = aligned;
    const total = pairs.length;
    const durations = pairs.filter((p) => p >= 0).map((p) => Math.max(1, words[p].e - words[p].s)).sort((a, b) => a - b);
    const avg = durations.length ? Math.min(900, Math.max(180, durations[Math.floor(durations.length / 2)])) : 350;

    const sung = new Array(total); // {s, e} per sung token
    pairs.forEach((p, idx) => { if (p >= 0) sung[idx] = { s: words[p].s, e: words[p].e }; });

    let idx = 0;
    while (idx < total) {
        if (sung[idx]) { idx += 1; continue; }
        let end = idx;
        while (end < total && !sung[end]) end += 1;
        const run = end - idx;
        const before = idx > 0 ? sung[idx - 1].e : null;
        const after = end < total ? sung[end].s : null;
        let from;
        let to;
        if (before !== null && after !== null) { from = before; to = Math.max(before, after); }
        else if (after !== null) { to = after; from = Math.max(0, after - run * avg); }
        else { from = before ?? 0; to = Math.min(durationMs, from + run * avg); }
        const step = (to - from) / run;
        for (let k = 0; k < run; k += 1) {
            sung[idx + k] = { s: Math.round(from + step * k), e: Math.round(from + step * (k + 1)) };
        }
        idx = end;
    }

    const out = [];
    let cursor = 0;
    let prevStart = 0;
    for (const line of lines) {
        const count = line.tokens.length;
        const tokenTimes = sung.slice(cursor, cursor + count);
        cursor += count;
        if (!tokenTimes.length) {
            out.push({ k: line.kind, t: line.text, s: prevStart, e: prevStart, w: [] });
            continue;
        }
        const display = Math.max(1, line.displayCount);
        const w = [];
        for (let i = 0; i < display; i += 1) {
            const j0 = Math.min(count - 1, Math.floor((i * count) / display));
            const j1 = Math.min(count - 1, Math.max(j0, Math.ceil(((i + 1) * count) / display) - 1));
            const s = clampMs(Math.max(tokenTimes[j0].s, w.length ? w[w.length - 1][1] : 0), durationMs);
            w.push([i, s, clampMs(Math.max(s, tokenTimes[j1].e), durationMs)]);
        }
        const s = Math.max(prevStart, w[0][1]);
        out.push({ k: line.kind, t: line.text, s, e: Math.max(s, w[w.length - 1][2]), w });
        prevStart = s;
    }
    return out;
}

function clampMs(value, durationMs) {
    return Math.max(0, Math.min(durationMs, Math.round(value)));
}

// -------------------------------------------------------------- line timing

function spreadLines(lineList, from, to) {
    const weights = lineList.map((l) => estimateSyllables(l.sing || l.text));
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    const out = [];
    let cursor = from;
    lineList.forEach((l, i) => {
        const span = ((to - from) * weights[i]) / sum;
        out.push({ k: l.kind, t: l.text, s: Math.round(cursor), e: Math.round(cursor + span), w: [] });
        cursor += span;
    });
    return out;
}

/**
 * Honest estimate. With the planned chunk layout (sung chunks carry their
 * `lineCount`, and the provider enforces chunk durations) each section's lines
 * are placed inside that chunk's window; without it, every line is weighted
 * by syllables across 6-94% of the track.
 */
export function estimateLineTiming(lyrics, durationMs, chunks) {
    const lines = sungTokens(lyrics).map((l) => ({ kind: l.kind, text: l.text, sing: l.sing }));
    const planned = Array.isArray(chunks)
        ? chunks.reduce((sum, c) => sum + (Number(c?.durationMs) || 0), 0)
        : 0;
    const chunkLines = Array.isArray(chunks) ? chunks.reduce((sum, c) => sum + (Number(c?.lineCount) || 0), 0) : 0;
    const usable = planned > 0 && Math.abs(planned - durationMs) / durationMs <= 0.03 && chunkLines === lines.length;
    if (!usable) return spreadLines(lines, durationMs * LINE_SPREAD.from, durationMs * LINE_SPREAD.to);

    const out = [];
    let start = 0;
    let cursor = 0;
    for (const chunk of chunks) {
        const dur = Number(chunk.durationMs) || 0;
        const count = Number(chunk.lineCount) || 0;
        if (count > 0) {
            const lead = Math.min(600, dur * 0.06);
            const tail = dur * 0.04;
            out.push(...spreadLines(lines.slice(cursor, cursor + count), start + lead, start + dur - tail));
            cursor += count;
        }
        start += dur;
    }
    return out;
}

// ---------------------------------------------------------------------- doc

/**
 * Build the stored TimingDoc.
 * @param {object} args
 * @param {object} args.lyrics   LyricsDoc
 * @param {Array<{w:string,s:number,e:number}>|null} args.words  provider words (ms) or null
 * @param {number} args.durationMs  track length
 * @param {Array} [args.chunks]  spec.chunks, used only to improve line estimates
 */
export function buildTimingDoc({ lyrics, words, durationMs, title, language, chunks }) {
    const total = Math.max(1000, Math.round(Number(durationMs) || 0));
    const meta = { v: 1, title: title ?? lyrics?.title ?? '', language: language ?? lyrics?.language ?? 'en' };
    if (Array.isArray(words) && words.length) {
        const aligned = alignWords(lyrics, words);
        if (aligned.ratio >= ALIGN_MIN_RATIO) {
            return { ...meta, timing: 'word', durationMs: total, lines: wordTimingLines(lyrics, words, total, aligned) };
        }
    }
    return { ...meta, timing: 'line', durationMs: total, lines: estimateLineTiming(lyrics, total, chunks) };
}

/** Index of the line being sung at `ms` (or -1 before the first line). For players and tests. */
export function activeLineAt(doc, ms) {
    const lines = doc?.lines || [];
    let active = -1;
    for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].s <= ms) active = i;
        else break;
    }
    return active;
}
