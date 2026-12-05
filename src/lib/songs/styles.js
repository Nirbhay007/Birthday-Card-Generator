/**
 * "Their song": genre, voice and language -> provider styles, and the lyrics ->
 * a timed arrangement (the "spec" stored on each SongTake).
 *
 * Styles are descriptive words only and never name an artist, band or song
 * (the music provider's terms forbid it). Nothing a person types reaches this
 * file's output except lyric lines, which validate.js has already stripped of
 * `[ ]` and `{ }`.
 *
 * Arrangement, about 88 s: intro 6, then every lyric section sized by its
 * lines (a 4-line verse or chorus = 18 s, a 2-line outro = 10 s), scaled so
 * the whole track is 88 s however many lines an owner edited in. Each chunk is
 * 3-120 s, which is what the provider accepts.
 *
 * Pure (imports only the pure validate.js).
 */

import { isMinor } from './validate.js';

export const TARGET_MS = 88000;
export const INTRO_MS = 6000;
export const CHUNK_MIN_MS = 3000;
export const CHUNK_MAX_MS = 120000;
const SECONDS_PER_LINE = 4.5;
const OUTRO_SECONDS_PER_LINE = 5;

export const GENRE_STYLES = {
    bollywood: {
        positive: ['upbeat Bollywood pop', 'dhol and tabla percussion', 'lush strings', 'celebratory Hindi film song feel', 'catchy hook'],
        negative: ['heavy metal', 'dubstep', 'aggressive', 'sad', 'spoken word'],
    },
    acoustic: {
        positive: ['warm acoustic guitar', 'gentle hand percussion', 'intimate singer-songwriter', 'soft piano', 'heartfelt'],
        negative: ['electronic dance', 'distorted guitar', 'rap', 'heavy drums'],
    },
    pop: {
        positive: ['modern upbeat pop', 'punchy drums', 'bright synths', 'catchy singalong chorus', 'feel-good'],
        negative: ['metal', 'rap', 'slow dirge', 'aggressive'],
    },
    lofi: {
        positive: ['mellow lofi beat', 'vinyl crackle', 'warm electric piano', 'laid-back groove', 'dreamy'],
        negative: ['aggressive', 'distorted', 'loud brass', 'frantic tempo'],
    },
    kids: {
        positive: ["cheerful children's birthday song", 'playful xylophone and glockenspiel', 'claps and hand percussion', 'simple singalong melody', 'bright and bouncy'],
        negative: ['dark', 'romantic', 'heavy bass', 'sad', 'distorted'],
    },
    sufi: {
        positive: ['sufi-inspired folk', 'harmonium and tabla', 'soulful expressive vocals', 'warm and heartfelt', 'rhythmic clapping'],
        negative: ['EDM', 'rap', 'aggressive', 'harsh'],
    },
};

const VOICE_STYLES = {
    female: { positive: ['female lead vocals', 'clear warm female voice'], negative: ['male vocals'] },
    male: { positive: ['male lead vocals', 'warm male voice'], negative: ['female vocals'] },
};

const LANGUAGE_STYLES = {
    en: { positive: ['English lyrics'], negative: [] },
    hinglish: { positive: ['Hindi and English mixed lyrics', 'Indian pronunciation'], negative: [] },
    hi: { positive: ['Hindi lyrics', 'Indian pronunciation'], negative: [] },
};

const TONE_STYLES = {
    sweet: ['sweet and tender', 'mid-tempo'],
    funny: ['playful and humorous', 'upbeat and bouncy'],
    emotional: ['emotional and heartfelt', 'gently building'],
};

const ALWAYS_POSITIVE = ['birthday celebration', 'clean studio production'];
const ALWAYS_NEGATIVE = ['explicit lyrics', 'profanity', 'spoken intro', 'crowd noise'];
const MINOR_NEGATIVE = ['romantic', 'sensual', 'nightclub', 'alcohol'];

const SECTION_STYLES = {
    intro: { positive: ['instrumental intro', 'short build', 'instrumental only'], negative: ['vocals', 'singing', 'spoken word'] },
    verse: { positive: ['verse', 'steady groove', 'lead vocal'], negative: [] },
    chorus: { positive: ['chorus', 'big memorable hook', 'fuller arrangement', 'layered vocals'], negative: [] },
    bridge: { positive: ['bridge', 'a lift in energy', 'lead vocal'], negative: [] },
    outro: { positive: ['outro', 'warm resolving ending', 'gentle fade'], negative: [] },
};

function uniq(list) {
    return [...new Set(list.filter(Boolean))];
}

/** Global styles for a brief: `{positive:string[], negative:string[]}`. */
export function stylesFor(brief) {
    const genre = GENRE_STYLES[brief?.genre] || GENRE_STYLES.pop;
    const voice = VOICE_STYLES[brief?.voice] || VOICE_STYLES.female;
    const language = LANGUAGE_STYLES[brief?.language] || LANGUAGE_STYLES.en;
    const tone = TONE_STYLES[brief?.tone] || TONE_STYLES.sweet;
    return {
        positive: uniq([...genre.positive, ...voice.positive, ...language.positive, ...tone, ...ALWAYS_POSITIVE]),
        negative: uniq([...genre.negative, ...voice.negative, ...language.negative, ...ALWAYS_NEGATIVE, ...(isMinor(brief) ? MINOR_NEGATIVE : [])]),
    };
}

function sectionLabel(kind, counters) {
    if (kind === 'verse') {
        counters.verse += 1;
        return counters.verseTotal > 1 ? `Verse ${counters.verse}` : 'Verse';
    }
    return { chorus: 'Chorus', bridge: 'Bridge', outro: 'Outro' }[kind] || 'Verse';
}

/**
 * Chunk durations (ms) for sections with the given line counts and kinds:
 * proportional to lines (outro slightly longer per line), summing to
 * TARGET_MS with the intro, each within the provider's 3-120 s window.
 */
export function planDurations(sections) {
    const raw = sections.map((s) => s.lineCount * (s.kind === 'outro' ? OUTRO_SECONDS_PER_LINE : SECONDS_PER_LINE) * 1000);
    const rawSum = raw.reduce((a, b) => a + b, 0) || 1;
    const budget = TARGET_MS - INTRO_MS;
    const scaled = raw.map((ms) => Math.max(CHUNK_MIN_MS, Math.round((ms * budget) / rawSum / 100) * 100));
    const drift = budget - scaled.reduce((a, b) => a + b, 0);
    if (drift !== 0 && scaled.length) {
        let biggest = 0;
        scaled.forEach((ms, i) => { if (ms > scaled[biggest]) biggest = i; });
        scaled[biggest] += drift;
    }
    return scaled.map((ms) => Math.min(CHUNK_MAX_MS, ms));
}

/**
 * The arrangement a provider renders.
 * @returns {{v:1, genre, voice, language, tone, title, styles:{positive:string[],negative:string[]},
 *   chunks:Array<{name:string, kind:string, text:string, durationMs:number, lineCount:number,
 *     positiveStyles:string[], negativeStyles:string[]}>, totalMs:number}}
 */
export function buildSpec({ brief, lyrics }) {
    const styles = stylesFor(brief);
    const sections = (lyrics?.sections || []).map((s) => ({ kind: s.kind, lines: s.lines || [], lineCount: (s.lines || []).length }));
    const durations = planDurations(sections);
    const counters = { verse: 0, verseTotal: sections.filter((s) => s.kind === 'verse').length };

    const chunks = [{
        name: 'Intro',
        kind: 'intro',
        text: '[Intro]',
        durationMs: INTRO_MS,
        lineCount: 0,
        positiveStyles: uniq([...styles.positive.filter((s) => !/vocal|voice|lyrics|pronunciation/i.test(s)), ...SECTION_STYLES.intro.positive]),
        negativeStyles: uniq([...styles.negative, ...SECTION_STYLES.intro.negative]),
    }];
    sections.forEach((section, i) => {
        const name = sectionLabel(section.kind, counters);
        const local = SECTION_STYLES[section.kind] || SECTION_STYLES.verse;
        chunks.push({
            name,
            kind: section.kind,
            text: `[${name}]\n${section.lines.map((l) => l.sing || l.text).join('\n')}`,
            durationMs: durations[i],
            lineCount: section.lineCount,
            positiveStyles: uniq([...styles.positive, ...local.positive]),
            negativeStyles: uniq([...styles.negative, ...local.negative]),
        });
    });

    return {
        v: 1,
        genre: brief?.genre,
        voice: brief?.voice,
        language: brief?.language,
        tone: brief?.tone,
        title: lyrics?.title || '',
        styles,
        chunks,
        totalMs: chunks.reduce((sum, c) => sum + c.durationMs, 0),
    };
}
