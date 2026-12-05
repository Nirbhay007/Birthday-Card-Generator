/**
 * Nicknames for the live party room. Pure, no imports (the join route, the
 * party sheet and the specs all use it).
 *
 * A party has no free text, so the nickname is the only thing one guest can
 * put in front of everyone else: it is held to 2-20 characters of letters,
 * digits, spaces and ' . - _, and run through a blocklist. The blocklist is a
 * first line of defence, not a promise: the card's creator can mute or remove
 * anyone from inside the room.
 *
 * Matching is done on a normalised copy and never changes what is displayed:
 *   Latin       lower-cased, accents folded, digits read as letters (5hit),
 *               repeated letters allowed (fuuuck), spaces and dots ignored for
 *               the distinctive words (f u c k).
 *   Devanagari  nukta dropped, chandrabindu read as anusvara, long and short
 *               i / u vowels treated alike, so one spelling covers the usual
 *               ways people type a word.
 * Short or common-looking words match whole words only (so Scunthorpe, a
 * surname such as Slutsky or the city of London stay legal); the distinctive
 * ones match anywhere inside the name.
 */

export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 20;

const ALLOWED = /^[\p{L}\p{M}\p{N} '’.\-_]+$/u;
// Controls, zero-width and bidi marks, line and paragraph separators.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const DOMAIN_LIKE = /\b[a-z0-9-]+\.(?:com|in|net|org|io|co|me|app|link|ly|xyz|info|biz|dev)\b/i;

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };

// ── Latin: English, then romanised Hindi / Hinglish ─────────────────────────

/** Whole word only. */
const LATIN_WORDS = [
    'ass', 'arse', 'dick', 'cock', 'cum', 'tit', 'tits', 'boobs', 'piss', 'sex', 'sexy', 'porn', 'nude', 'nudes', 'anal',
    'anus', 'rape', 'rapist', 'raped', 'pedo', 'paedo', 'nazi', 'hitler', 'wank', 'wanker', 'twat', 'cunt', 'cunts', 'slut',
    'whore', 'hoe', 'fag', 'fags', 'shit', 'shitty', 'bitch', 'bastard', 'retard', 'kike', 'chink', 'spic', 'gook', 'coon',
    'tranny', 'nigga', 'nigger', 'niggas',
    // Romanised Hindi / Hinglish
    'chod', 'chodu', 'chodna', 'chutiya', 'chutiye', 'chutia', 'lund', 'lauda', 'lavda', 'loda', 'lodu', 'launda',
    'randi', 'randwa', 'raand', 'harami', 'kamina', 'kamine', 'kameena', 'kutta', 'kutti', 'kutiya', 'gand', 'gaand',
    'gandu', 'gaandu', 'jhatu', 'jhant', 'tatti', 'bhadwa', 'bhadwe', 'bhadve', 'hijda', 'hijra', 'bsdk', 'bkl', 'mkc',
    'bhosda', 'bhosdi', 'bhosdika', 'bhosdike', 'madarchod', 'behenchod', 'bhenchod',
];

/** Anywhere inside the name: distinctive enough that a clean name never contains them. */
const LATIN_ANYWHERE = [
    'fuck', 'motherfuck', 'asshole', 'bullshit', 'shithead', 'faggot', 'nigger', 'nigga', 'whore', 'retarded',
    'madarchod', 'maderchod', 'behenchod', 'bhenchod', 'behnchod', 'bahenchod', 'bhosdike', 'bhosdi', 'bhosada', 'chutiya',
    'chutiye', 'haramzada', 'haramzade', 'haramzadi', 'gaandu', 'randwa', 'bhadwa', 'bhadwe',
];

/** "fuck" -> /f+u+c+k+/: any letter may repeat, but a doubled letter (ass, kutta) must show at least twice. */
function looseExact(word) {
    const parts = [];
    for (let i = 0; i < word.length; ) {
        let j = i;
        while (word[j + 1] === word[i]) j += 1;
        const run = j - i + 1;
        parts.push(run > 1 ? `${word[i]}{${run},}` : `${word[i]}+`);
        i = j + 1;
    }
    return parts.join('');
}

const LATIN_WORD_RE = new RegExp(`^(?:${LATIN_WORDS.map(looseExact).join('|')})$`);
const LATIN_ANYWHERE_RE = new RegExp(`(?:${LATIN_ANYWHERE.map(looseExact).join('|')})`);

// ── Devanagari ───────────────────────────────────────────────────────────────

const char = (codePoint) => String.fromCodePoint(codePoint);
const DROP = new RegExp(`[${char(0x93c)}${char(0x200c)}${char(0x200d)}]`, 'g'); // nukta, joiners
const CHANDRABINDU = new RegExp(char(0x901), 'g');
const LONG_U = new RegExp(char(0x942), 'g');
const LONG_I = new RegExp(char(0x940), 'g');

function foldDevanagari(text) {
    // NFC splits the precomposed nukta letters (ड़ is ड + nukta), so dropping the nukta covers both spellings.
    return text
        .normalize('NFC')
        .replace(DROP, '')
        .replace(CHANDRABINDU, char(0x902))
        .replace(LONG_U, char(0x941))
        .replace(LONG_I, char(0x93f));
}

const DEVANAGARI_WORDS = [
    'गांड', 'गांडू', 'लंड', 'लौड़ा', 'लौडा', 'हरामी', 'रंडी', 'रांड', 'कमीना', 'कमीने', 'चोद', 'चोदू', 'चोदना', 'झाटू',
    'भड़वा', 'भड़वे', 'हिजड़ा', 'चूतिया', 'चूतिये', 'मादरचोद', 'बहनचोद',
].map(foldDevanagari);

const DEVANAGARI_ANYWHERE = [
    'चूतिया', 'चूतिये', 'चुतिया', 'मादरचोद', 'बहनचोद', 'भोसड़ी', 'भोसड़ा', 'हरामज़ादा', 'हरामजादा', 'हरामज़ादी', 'बकचोद', 'गांडू',
].map(foldDevanagari);

const DEVANAGARI_RANGE = /\p{Script=Devanagari}/u;

function latinBlocked(text) {
    const folded = text
        .normalize('NFD')
        // Accents on Latin letters only: Devanagari vowel signs are marks too.
        .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
        .toLowerCase()
        .replace(/[0-9]/g, (digit) => LEET[digit] || digit);
    const tokens = folded.split(/[^a-z]+/).filter(Boolean);
    if (tokens.some((token) => LATIN_WORD_RE.test(token) || LATIN_ANYWHERE_RE.test(token))) return true;
    const joined = tokens.join('');
    // "f u c k" and "f.u.c.k": spaced-out letters read as one word.
    return tokens.length > 1 && (LATIN_WORD_RE.test(joined) || LATIN_ANYWHERE_RE.test(joined));
}

function devanagariBlocked(text) {
    const folded = foldDevanagari(text);
    const tokens = folded.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
    if (tokens.some((token) => DEVANAGARI_WORDS.includes(token))) return true;
    return DEVANAGARI_ANYWHERE.some((word) => folded.includes(word));
}

/** True when the (display) text trips the blocklist. */
export function isBlockedNickname(text) {
    const value = String(text || '');
    return latinBlocked(value) || (DEVANAGARI_RANGE.test(value) && devanagariBlocked(value));
}

/**
 * input → { ok: true, nickname } or { ok: false, reason }, where reason is
 * 'length' | 'chars' | 'blocked'. The returned nickname is trimmed, has single
 * spaces and keeps its own spelling and capitalisation.
 */
export function cleanNickname(input) {
    if (typeof input !== 'string') return { ok: false, reason: 'length' };
    const nickname = input.normalize('NFKC').replace(/\s+/g, ' ').replace(INVISIBLE, '').trim();
    const length = [...nickname].length;
    if (length < NICKNAME_MIN || length > NICKNAME_MAX) return { ok: false, reason: 'length' };
    if (!ALLOWED.test(nickname) || !/\p{L}/u.test(nickname)) return { ok: false, reason: 'chars' };
    // Phone numbers and links are how a party name turns into spam.
    if ((nickname.match(/\p{N}/gu) || []).length >= 6 || DOMAIN_LIKE.test(nickname)) return { ok: false, reason: 'chars' };
    if (isBlockedNickname(nickname)) return { ok: false, reason: 'blocked' };
    return { ok: true, nickname };
}
