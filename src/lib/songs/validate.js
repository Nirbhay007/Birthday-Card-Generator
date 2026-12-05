/**
 * "Their song": brief and lyrics validation.
 *
 * Pure on purpose: no imports, no framework, no `@/` alias. Route handlers,
 * the lyric generator, the spike script and Playwright specs all load it.
 *
 * The brief is typed by an owner and ends up inside prompts sent to Claude and
 * to the music provider, so everything here normalises before it validates:
 * control, bidi and zero-width characters go, whitespace collapses, and the
 * characters that carry meaning in those prompts (`< >` around the brief,
 * `[ ]` section names and `{ }` inline directions in a provider chunk) are
 * stripped from anything a person can type.
 */

export const RELATIONSHIPS = [
    'partner', 'spouse', 'friend', 'best_friend', 'mother', 'father', 'sister',
    'brother', 'son', 'daughter', 'grandparent', 'colleague', 'other',
];
export const GENRES = ['bollywood', 'acoustic', 'pop', 'lofi', 'kids', 'sufi'];
export const TONES = ['sweet', 'funny', 'emotional'];
export const VOICES = ['female', 'male'];
export const LANGUAGES = ['en', 'hinglish', 'hi'];
export const NUDGES = ['funnier', 'emotional', 'simpler', 'more_hindi', 'more_english'];
export const SECTION_KINDS = ['verse', 'chorus', 'bridge', 'outro'];
export const VERDICTS = [
    'ok', 'sexual', 'minor_unsafe', 'hate', 'harassment', 'self_harm',
    'real_artist', 'public_figure', 'off_topic', 'other',
];

export const LIMITS = {
    nameMax: 40,
    sayAsMax: 40,
    factsMax: 3,
    factMax: 80,
    ageMin: 1,
    ageMax: 120,
    titleMax: 60,
    lineMax: 70,
    singMax: 100,
    linesMin: 12,
    linesMax: 24,
    sectionsMin: 2,
    sectionsMax: 8,
    sectionLinesMax: 8,
    chorusNameMin: 2,
    editBytesMax: 8192,
};

export const MINOR_AGE = 18;
// Wholesome-only for minors: no lofi (late-night romance feel) and no romantic relationships.
export const MINOR_BLOCKED_GENRES = ['lofi'];
export const MINOR_BLOCKED_RELATIONSHIPS = ['partner', 'spouse'];

const DEFAULT_LANGUAGES_LIVE = ['en', 'hinglish'];

/** Languages the owner may pick. SONG_LANGUAGES=en,hinglish[,hi]; dev and QA offer all three. */
export function enabledLanguages(env = typeof process !== 'undefined' ? process.env : {}) {
    const raw = typeof env.SONG_LANGUAGES === 'string' ? env.SONG_LANGUAGES : '';
    const listed = raw.split(',').map((s) => s.trim().toLowerCase()).filter((s) => LANGUAGES.includes(s));
    if (listed.length) return [...new Set(listed)];
    return env.NODE_ENV === 'production' ? [...DEFAULT_LANGUAGES_LIVE] : [...LANGUAGES];
}

// Bidi overrides and isolates, zero-width space, BOM, soft hyphen. ZWJ and ZWNJ
// stay: Devanagari conjuncts need them.
const INVISIBLE_RE = /[​‎‏‪-‮⁠-⁩﻿­]/g;
const CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/g;

function codePoints(value) {
    return Array.from(value).length;
}

/** One-line text: NFC, no control/invisible characters, single spaces, trimmed. */
export function cleanOneLine(value) {
    if (typeof value !== 'string') return '';
    let out = value;
    if (typeof out.toWellFormed === 'function') out = out.toWellFormed().replace(/�/g, '');
    out = out.normalize('NFC').replace(CONTROL_RE, ' ').replace(INVISIBLE_RE, '');
    return out.replace(/\s+/g, ' ').trim();
}

/** Brief text: also drops the angle brackets that could close the `<brief>` data block. */
function cleanBriefText(value) {
    return cleanOneLine(typeof value === 'string' ? value.replace(/[<>]/g, ' ') : '');
}

/** A lyric line may never carry provider syntax: `[Section]` or `{direction}`. */
export function cleanLyricLine(value) {
    return cleanOneLine(typeof value === 'string' ? value.replace(/[[\]{}<>]/g, ' ') : '');
}

export function isMinor(brief) {
    return !!brief && Number.isInteger(brief.age) && brief.age < MINOR_AGE;
}

function pickEnum(value, list) {
    const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return list.includes(v) ? v : null;
}

const NAME_RE = /\p{L}/u;
const SAY_AS_RE = /^[\p{L}\p{M}\s'’.-]+$/u;

/**
 * Normalise and validate an owner's brief.
 * @returns {{ok:true, brief:object, minor:boolean} | {ok:false, errors:Record<string,string>}}
 *   errors is field -> code (required | too_long | invalid | too_many | minor_genre | minor_romantic | language_unavailable)
 */
export function validateBrief(input, { languages } = {}) {
    const errors = {};
    const src = input && typeof input === 'object' ? input : {};

    const name = cleanBriefText(src.name);
    if (!name || !NAME_RE.test(name)) errors.name = 'required';
    else if (codePoints(name) > LIMITS.nameMax) errors.name = 'too_long';

    const sayAs = cleanBriefText(src.sayAs);
    if (sayAs) {
        if (codePoints(sayAs) > LIMITS.sayAsMax) errors.sayAs = 'too_long';
        else if (!SAY_AS_RE.test(sayAs)) errors.sayAs = 'invalid';
    }

    const relationship = pickEnum(src.relationship, RELATIONSHIPS);
    if (!relationship) errors.relationship = 'required';

    let age = null;
    if (src.age !== null && src.age !== undefined && src.age !== '') {
        const n = typeof src.age === 'number' ? src.age : Number(String(src.age).trim());
        if (Number.isInteger(n) && n >= LIMITS.ageMin && n <= LIMITS.ageMax) age = n;
        else errors.age = 'invalid';
    }

    const rawFacts = Array.isArray(src.facts) ? src.facts : [];
    const facts = [];
    for (const f of rawFacts) {
        const fact = cleanBriefText(typeof f === 'string' ? f : '');
        if (!fact) continue;
        if (codePoints(fact) > LIMITS.factMax) {
            errors.facts = 'too_long';
            break;
        }
        facts.push(fact);
    }
    if (!errors.facts && facts.length > LIMITS.factsMax) errors.facts = 'too_many';

    const genre = pickEnum(src.genre, GENRES);
    if (!genre) errors.genre = 'required';
    const tone = pickEnum(src.tone, TONES);
    if (!tone) errors.tone = 'required';
    const voice = pickEnum(src.voice, VOICES);
    if (!voice) errors.voice = 'required';

    const language = pickEnum(src.language, LANGUAGES);
    if (!language) errors.language = 'required';
    else if (!(languages || enabledLanguages()).includes(language)) errors.language = 'language_unavailable';

    if (age !== null && age < MINOR_AGE) {
        if (genre && MINOR_BLOCKED_GENRES.includes(genre)) errors.genre = 'minor_genre';
        if (relationship && MINOR_BLOCKED_RELATIONSHIPS.includes(relationship)) errors.relationship = 'minor_romantic';
    }

    if (Object.keys(errors).length) return { ok: false, errors };
    const brief = { name, sayAs, relationship, age, facts, genre, tone, voice, language };
    return { ok: true, brief, minor: isMinor(brief) };
}

/** Whole-word, case-insensitive count of `needle` in `haystack` (Unicode aware). */
export function countWord(haystack, needle) {
    const n = cleanOneLine(String(needle ?? ''));
    if (!n) return 0;
    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
    return (String(haystack ?? '').match(re) || []).length;
}

/** What is sung for a display line: the real name swapped for its respelling. */
export function deriveSing(text, { nameInLyrics, sungName }) {
    const t = cleanLyricLine(text);
    const n = cleanOneLine(String(nameInLyrics ?? ''));
    const s = cleanOneLine(String(sungName ?? ''));
    if (!n || !s) return t;
    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${escaped}(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
    return t.replace(re, s);
}

const SUNG_NAME_RE = /^[\p{L}\p{M}'’-]+$/u;

function err(code, message, extra) {
    return { code, message, ...extra };
}

/**
 * Validate (and normalise) a lyrics document.
 * @returns {{ok:boolean, errors:Array<{code:string,message:string,section?:number,line?:number}>, doc:object|null}}
 *   `doc` is the cleaned document even when there are errors (null only when
 *   the input is not an object), so callers can show it next to the errors.
 */
export function validateLyricsDoc(input, brief) {
    if (!input || typeof input !== 'object' || !Array.isArray(input.sections)) {
        return { ok: false, errors: [err('structure', 'The lyrics must have sections of lines.')], doc: null };
    }
    const errors = [];

    const nameInLyrics = cleanOneLine(typeof input.nameInLyrics === 'string' ? input.nameInLyrics : '');
    if (!nameInLyrics || codePoints(nameInLyrics) > LIMITS.nameMax) {
        errors.push(err('name', 'nameInLyrics must be the name as written in the lyrics (1-40 characters).'));
    }
    const sungName = cleanOneLine(typeof input.sungName === 'string' ? input.sungName : '');
    if (!sungName || codePoints(sungName) > LIMITS.nameMax || !SUNG_NAME_RE.test(sungName)) {
        errors.push(err('sung_name', 'sungName must be one word, letters only, spelled how it should sound.'));
    }

    const language = brief?.language && LANGUAGES.includes(brief.language)
        ? brief.language
        : pickEnum(input.language, LANGUAGES) || 'en';

    const title = cleanLyricLine(input.title).slice(0, LIMITS.titleMax)
        || (nameInLyrics ? `Happy birthday, ${nameInLyrics}` : 'Happy birthday');

    if (input.sections.length < LIMITS.sectionsMin || input.sections.length > LIMITS.sectionsMax) {
        errors.push(err('sections', `Use ${LIMITS.sectionsMin}-${LIMITS.sectionsMax} sections.`));
    }

    const sections = [];
    let total = 0;
    let chorusCount = 0;
    input.sections.slice(0, LIMITS.sectionsMax + 4).forEach((rawSection, si) => {
        const kind = pickEnum(rawSection?.kind, SECTION_KINDS);
        if (!kind) errors.push(err('kind', `Section ${si + 1} has an unknown kind.`, { section: si }));
        const rawLines = Array.isArray(rawSection?.lines) ? rawSection.lines : [];
        if (rawLines.length < 1 || rawLines.length > LIMITS.sectionLinesMax) {
            errors.push(err('section_lines', `Section ${si + 1} needs 1-${LIMITS.sectionLinesMax} lines.`, { section: si }));
        }
        const lines = [];
        rawLines.slice(0, LIMITS.sectionLinesMax + 4).forEach((rawLine, li) => {
            const text = cleanLyricLine(typeof rawLine === 'string' ? rawLine : rawLine?.text);
            if (!text) {
                errors.push(err('empty_line', `Line ${li + 1} of section ${si + 1} is empty.`, { section: si, line: li }));
                return;
            }
            if (codePoints(text) > LIMITS.lineMax) {
                errors.push(err('line_too_long', `Line ${li + 1} of section ${si + 1} is over ${LIMITS.lineMax} characters.`, { section: si, line: li }));
            }
            let sing = cleanLyricLine(typeof rawLine === 'object' ? rawLine?.sing : '');
            if (!sing) sing = deriveSing(text, { nameInLyrics, sungName });
            if (codePoints(sing) > LIMITS.singMax) {
                errors.push(err('line_too_long', `Line ${li + 1} of section ${si + 1} is too long to sing.`, { section: si, line: li }));
            }
            lines.push({ text, sing });
        });
        total += lines.length;
        if (kind === 'chorus') {
            chorusCount += 1;
            if (nameInLyrics && countWord(lines.map((l) => l.text).join('\n'), nameInLyrics) < LIMITS.chorusNameMin) {
                errors.push(err('name_in_chorus', `Chorus ${chorusCount} must say the name at least ${LIMITS.chorusNameMin} times.`, { section: si }));
            }
        }
        sections.push({ kind: kind || 'verse', lines });
    });

    if (!chorusCount) errors.push(err('no_chorus', 'The song needs a chorus.'));
    if (total < LIMITS.linesMin || total > LIMITS.linesMax) {
        errors.push(err('line_count', `The song needs ${LIMITS.linesMin}-${LIMITS.linesMax} lines (it has ${total}).`));
    }

    const doc = { title, sungName, nameInLyrics, language, sections };
    return { ok: errors.length === 0, errors, doc };
}

/**
 * Turn an owner's edited lyrics into a document that is safe to store. Only
 * the title and the display text of each line come from the client: `sing`
 * is always derived here (a line that did not change keeps its previous
 * `sing`), and the name, respelling and language always come from the
 * previous document. Nothing is sung that was not displayed and moderated.
 */
export function normalizeLyricsEdit(edited, previous) {
    const prevLines = [];
    for (const s of previous?.sections || []) for (const l of s.lines || []) prevLines.push(l);
    const prevByText = new Map(prevLines.map((l) => [l.text, l.sing]));
    const names = { nameInLyrics: previous?.nameInLyrics, sungName: previous?.sungName };
    const rawSections = Array.isArray(edited?.sections) ? edited.sections.slice(0, LIMITS.sectionsMax + 4) : [];
    const sections = rawSections.map((s) => ({
        kind: s?.kind,
        lines: (Array.isArray(s?.lines) ? s.lines.slice(0, LIMITS.sectionLinesMax + 4) : []).map((l) => {
            const text = cleanLyricLine(typeof l === 'string' ? l : l?.text);
            return { text, sing: prevByText.get(text) || deriveSing(text, names) };
        }),
    }));
    return {
        title: edited?.title ?? previous?.title,
        sungName: previous?.sungName,
        nameInLyrics: previous?.nameInLyrics,
        language: previous?.language,
        sections,
    };
}

/** Flat list of `{section, line, kind, text, sing}` in song order. */
export function flattenLyrics(doc) {
    const out = [];
    (doc?.sections || []).forEach((s, si) => {
        (s.lines || []).forEach((l, li) => out.push({ section: si, line: li, kind: s.kind, text: l.text, sing: l.sing }));
    });
    return out;
}
