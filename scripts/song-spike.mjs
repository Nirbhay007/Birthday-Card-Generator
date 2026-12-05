#!/usr/bin/env node

/**
 * "Their song" spike: the go / no-go gate before launch.
 *
 * Runs six briefs end to end (lyrics -> arrangement -> music render -> timing)
 * and writes every result to a folder you can listen to. It checks what a
 * machine can check (latency, word timestamps, timing quality, cost) and
 * prints the two judgements only a person can make.
 *
 *   ANTHROPIC_API_KEY=... ELEVENLABS_API_KEY=... node scripts/song-spike.mjs
 *   node scripts/song-spike.mjs --mock                 # offline: mock lyrics + mock music
 *
 * Options
 *   --out <dir>          where to write (default: a new folder in the OS temp dir)
 *   --only <a,b>         run only these first names (Saanvi,Aarav,Lakshmi,Rohan,Priyanka,Mohammed)
 *   --model <id>         ELEVENLABS_MUSIC_MODEL: music_v2 (default) or music_v2_5
 *   --hi-script <s>      SONG_HI_SING_SCRIPT: devanagari (default) or roman
 *   --lyrics-only        stop after the lyrics (about $0.035 each; no music credits used)
 *   --timeout-ms <n>     per-render abort (default 240000)
 *
 * Export your keys in the shell (this script never reads .env files and never
 * prints a key). Real renders spend ElevenLabs credits: about 1.5 minutes of
 * music per brief, so about 9 minutes for all six.
 *
 * GO only if: the name is recognisable in at least 5 of 6 songs (listen), the
 * Hinglish songs are intelligible (listen), p50 render time is under 90 s,
 * and word timestamps are present (this script reports it).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name, fallback = '') => {
    const i = args.indexOf(`--${name}`);
    return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};

const MOCK = flag('mock');
if (MOCK) {
    process.env.SONG_PROVIDER = 'mock';
    process.env.SONG_LYRICS_PROVIDER = 'mock';
    process.env.SONG_MOCK_DELAY_MS ||= '300';
}
process.env.SONG_LANGUAGES = 'en,hinglish,hi';
if (option('model')) process.env.ELEVENLABS_MUSIC_MODEL = option('model');
if (option('hi-script')) process.env.SONG_HI_SING_SCRIPT = option('hi-script');
if (option('timeout-ms')) process.env.SONG_PROVIDER_TIMEOUT_MS = option('timeout-ms');

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);

const BRIEFS = [
    { name: 'Saanvi', sayAs: '', relationship: 'daughter', age: 8, facts: ['loves drawing unicorns', 'dances in the kitchen'], genre: 'kids', tone: 'sweet', voice: 'female', language: 'en' },
    { name: 'Aarav', sayAs: '', relationship: 'best_friend', age: 28, facts: ['always runs ten minutes late', 'makes the best chai'], genre: 'pop', tone: 'funny', voice: 'male', language: 'en' },
    { name: 'Lakshmi', sayAs: 'Luck-shmee', relationship: 'grandparent', age: 72, facts: ['tells the best bedtime stories'], genre: 'acoustic', tone: 'emotional', voice: 'female', language: 'hinglish' },
    { name: 'Rohan', sayAs: '', relationship: 'brother', age: 25, facts: ['cricket every Sunday', 'steals my hoodies'], genre: 'bollywood', tone: 'funny', voice: 'male', language: 'hinglish' },
    { name: 'Priyanka', sayAs: '', relationship: 'sister', age: 31, facts: ['calls every Friday night', 'the family peacemaker'], genre: 'bollywood', tone: 'sweet', voice: 'female', language: 'hi' },
    { name: 'Mohammed', sayAs: '', relationship: 'father', age: 55, facts: ['walks every morning at six', 'a garden full of roses'], genre: 'sufi', tone: 'emotional', voice: 'male', language: 'hi' },
];

const only = option('only').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const briefs = only.length ? BRIEFS.filter((b) => only.includes(b.name.toLowerCase())) : BRIEFS;
if (!briefs.length) {
    console.error('No brief matches --only.');
    process.exit(2);
}

if (!MOCK) {
    const need = ['ANTHROPIC_API_KEY'];
    if (!flag('lyrics-only')) need.push('ELEVENLABS_API_KEY');
    const missing = need.filter((k) => !(process.env[k] || '').trim());
    if (missing.length) {
        console.error(`Missing in the environment: ${missing.join(', ')}. Export them, or use --mock for an offline dry run.`);
        process.exit(2);
    }
}

const outDir = option('out') || fs.mkdtempSync(path.join(os.tmpdir(), 'song-spike-'));
fs.mkdirSync(outDir, { recursive: true });

const { validateBrief } = await load('src/lib/songs/validate.js');
const { generateLyrics } = await load('src/lib/songs/lyrics.js');
const { buildSpec } = await load('src/lib/songs/styles.js');
const { renderSong, SongProviderError, primaryProviderName } = await load('src/lib/songs/providers/index.js');
const { buildTimingDoc, alignWords } = await load('src/lib/songs/timing.js');

const seconds = (ms) => (ms / 1000).toFixed(1);
const usd = (micros) => `$${(micros / 1e6).toFixed(3)}`;
const median = (list) => {
    if (!list.length) return null;
    const s = [...list].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
};

console.log(`Song spike: ${briefs.length} brief(s), ${MOCK ? 'MOCK' : `provider ${primaryProviderName()}`}, output ${outDir}\n`);

const rows = [];
for (const [index, input] of briefs.entries()) {
    const label = `${index + 1}. ${input.name} (${input.language}, ${input.genre})`;
    const row = { name: input.name, language: input.language, ok: false };
    rows.push(row);
    const checked = validateBrief(input);
    if (!checked.ok) {
        row.error = `invalid brief: ${JSON.stringify(checked.errors)}`;
        console.log(`${label}: ${row.error}`);
        continue;
    }
    const slug = `${String(index + 1).padStart(2, '0')}-${input.name.toLowerCase()}`;
    try {
        let t0 = Date.now();
        const draft = await generateLyrics({ brief: checked.brief });
        row.lyricsMs = Date.now() - t0;
        row.lyricsCost = draft.costMicros;
        fs.writeFileSync(path.join(outDir, `${slug}.lyrics.json`), JSON.stringify(draft.lyrics, null, 2));

        const spec = buildSpec({ brief: checked.brief, lyrics: draft.lyrics });
        fs.writeFileSync(path.join(outDir, `${slug}.spec.json`), JSON.stringify(spec, null, 2));
        console.log(`${label}: lyrics ${seconds(row.lyricsMs)}s ${usd(draft.costMicros)}, plan ${seconds(spec.totalMs)}s in ${spec.chunks.length} chunks`);

        if (flag('lyrics-only')) {
            row.ok = true;
            continue;
        }

        t0 = Date.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), Number(process.env.SONG_PROVIDER_TIMEOUT_MS) || 240000);
        let song;
        try {
            song = await renderSong({ lyrics: draft.lyrics, spec, signal: controller.signal, attempt: 1 });
        } finally {
            clearTimeout(timer);
        }
        row.renderMs = Date.now() - t0;
        row.renderCost = song.costMicros;
        row.bytes = song.audio.length;
        row.durationMs = song.durationMs;
        row.words = song.words ? song.words.length : 0;

        const align = song.words ? alignWords(draft.lyrics, song.words) : null;
        const timing = buildTimingDoc({ lyrics: draft.lyrics, words: song.words, durationMs: song.durationMs, chunks: spec.chunks });
        row.timing = timing.timing;
        row.alignPct = align ? Math.round(align.ratio * 100) : null;

        fs.writeFileSync(path.join(outDir, `${slug}.${song.ext}`), song.audio);
        fs.writeFileSync(path.join(outDir, `${slug}.timing.json`), JSON.stringify(timing, null, 2));
        if (song.words) fs.writeFileSync(path.join(outDir, `${slug}.words.json`), JSON.stringify(song.words, null, 2));
        row.ok = true;
        console.log(`   rendered ${seconds(row.renderMs)}s, ${(row.bytes / 1024 / 1024).toFixed(2)} MB, ${seconds(row.durationMs)}s long, ${row.words} timed words, ${row.timing} timing${row.alignPct === null ? '' : ` (${row.alignPct}% aligned)`}, ${usd(row.renderCost)}`);
    } catch (error) {
        row.error = error instanceof SongProviderError
            ? `${error.code}${error.status ? ` ${error.status}` : ''}${error.detail ? ` (${error.detail})` : ''}: ${error.message}`
            : `${error?.code || error?.name || 'error'}: ${error?.message || error}`;
        console.log(`   FAILED ${row.error}`);
    }
}

const done = rows.filter((r) => r.ok);
const renders = done.filter((r) => r.renderMs);
const p50 = median(renders.map((r) => r.renderMs));
const withWords = renders.filter((r) => r.words > 0).length;
const wordTiming = renders.filter((r) => r.timing === 'word').length;
const totalCost = rows.reduce((sum, r) => sum + (r.lyricsCost || 0) + (r.renderCost || 0), 0);

fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ when: new Date().toISOString(), mock: MOCK, rows }, null, 2));

console.log('\nSummary');
console.log(`  finished:             ${done.length}/${rows.length}`);
if (!flag('lyrics-only')) {
    console.log(`  p50 render time:      ${p50 === null ? 'n/a' : `${seconds(p50)} s`}  (gate: under 90 s)${p50 !== null && p50 >= 90000 ? '  FAIL' : ''}`);
    console.log(`  word timestamps:      ${withWords}/${renders.length} renders returned them, ${wordTiming}/${renders.length} aligned well enough for word timing  (gate: present)`);
}
console.log(`  estimated spend:      ${usd(totalCost)}`);
console.log(`\nNow listen to the files in ${outDir}:`);
console.log('  [ ] Is the name recognisable in at least 5 of 6 songs?  (if not, add sayAs / rely on take 2)');
console.log('  [ ] Are the Hinglish songs intelligible?');
console.log('  [ ] Does Hindi (Devanagari) sing cleanly? If not, rerun with --hi-script roman, or launch with SONG_LANGUAGES=en,hinglish.');
console.log('  [ ] Pick the model: rerun with --model music_v2_5 and compare.');
process.exit(done.length === rows.length ? 0 : 1);
