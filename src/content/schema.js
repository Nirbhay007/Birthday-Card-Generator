/**
 * The content contract: one file per hub per language.
 *
 *   src/content/wishes/{en|hi|hinglish}/<slug>.js      /wishes/<slug>, /hi/wishes/<slug>, ...
 *   src/content/occasions/{en|hi|hinglish}/<slug>.js   /occasions/<slug>, /hi/occasions/<slug>, ...
 *   src/content/landing/{hi|hinglish}.js               /hi and /hinglish
 *
 * Add a hub = add its file and one import line in the folder's index.js. A file
 * is `const hub = { ... }; export default hub;` plain data, nothing else, and is
 * replaced whole by whoever writes it. Pure (relative imports only): scripts, specs and
 * server components can all import it.
 *
 * Hub entry
 *   slug      'sister'            file name, URL slug, same in every language
 *   lang      'en' | 'hi' | 'hinglish'
 *   kind      'relationship' | 'language' | 'special' | 'occasion'
 *   review    { status: 'draft' | 'approved', by: '', on: 'YYYY-MM-DD' }
 *             a draft renders noindex, is unlinked and stays out of the sitemap
 *   updated   'YYYY-MM-DD'        sitemap lastmod and JSON-LD dateModified
 *   nav       short name for chips and menus ('Sister')
 *   h1        'Birthday Wishes for Sister'
 *   title     'Birthday Wishes for Sister: {n} Funny & Emotional ({year})'
 *             {n} = number of wishes, {year} = current year; both may appear in any prose
 *             field except wishes (h1, title, description, intro, tips, faqs, guide):
 *             renderers call fillEntry() so copy never goes stale on 1 January
 *   description  120-160 characters
 *   intro     ['60-140 words in all, specific to this person']
 *   generator { relationship, theme, occasion }   what "Make a free card" prefills (checked against hubPrefill.js)
 *   preview   { name, theme }     the live card preview
 *   sections  [{ id, title, register?, wishes: [{ id, text, tags }] }]
 *             register 'aap' | 'tum' | 'tu' on every hi/hinglish section
 *   guide     null, or for occasions { title, paras: [...] } of 150-250 words
 *   tips      3-5 strings
 *   faqs      [{ q, a }] 3-6, answers up to 70 words
 *   related   { wishes: [slug], occasions: [slug], tools: [slug] }  up to 8 in all
 *   short     optional one-line card blurb for index pages (falls back to description)
 *   stub      true while the file is a placeholder; replace the file and drop the flag
 *
 * Landing entry (/hi, /hinglish): lang, review, updated, nav, h1, title,
 * description, intro, tips, faqs, related, stub.
 *
 * Wish ids are unique across ALL content: English keeps `<slug>-<section>-<nn>`
 * (legacy ids such as 'bf-1' are kept), Hindi `hi-<slug>-<section>-<nn>`,
 * Hinglish `hl-<slug>-<section>-<nn>`.
 */

export const CONTENT_LANGS = ['en', 'hi', 'hinglish'];
export const HUB_KINDS = ['relationship', 'language', 'special', 'occasion'];
export const REVIEW_STATUSES = ['draft', 'approved'];
export const REGISTERS = ['aap', 'tum', 'tu'];
export const TOOL_SLUGS = ['age-calculator', 'birthday-countdown'];

/** Wish id prefix per language ('' = none required). */
export const ID_PREFIX = { en: '', hi: 'hi-', hinglish: 'hl-' };

/** Hubs with a narrow audience: 24+ wishes is enough. */
export const NICHE_SLUGS = new Set([
    'jiju', 'sister-in-law', 'brother-in-law', 'mother-in-law', 'father-in-law', 'daughter-in-law',
    'employee', 'myself', 'marathi', 'tamil', 'telugu', 'bengali', 'punjabi', 'kannada',
    'wedding', 'graduation', 'farewell', 'get-well', 'thank-you', 'congratulations', 'retirement',
]);

export const LIMITS = {
    wishes: { en: [40, 60], hi: [36, 48], hinglish: [36, 48], niche: [24, 60] },
    sections: { min: 4, wishesMin: 6, wishesMax: 10 },
    shortWords: 14,
    longWords: [60, 110],
    wishWordsMax: 120,
    title: [15, 60],
    description: [120, 160],
    introWords: [60, 140],
    guideWords: [150, 250],
    tips: [3, 5],
    faqs: [3, 6],
    faqAnswerWords: 70,
    related: 8,
    tags: 3,
};

export function isStub(entry) {
    return !!entry && entry.stub === true;
}

/** Has real content a page can render (a draft renders, noindex). */
export function isRenderable(entry) {
    return !!entry && !isStub(entry);
}

/** Indexable: reviewed and approved. Everything else is noindex, unlinked and not in the sitemap. */
export function isLive(entry) {
    return isRenderable(entry) && entry.review?.status === 'approved';
}

/** Every wish of an entry, flattened: [{ id, text, tags, section: { id, title, register } }]. */
export function entryWishes(entry) {
    const out = [];
    for (const section of entry?.sections || []) {
        for (const wish of section.wishes || []) {
            out.push({ id: wish.id, text: wish.text, tags: wish.tags || [], section: { id: section.id, title: section.title, register: section.register || null } });
        }
    }
    return out;
}

export function wishCount(entry) {
    let n = 0;
    for (const section of entry?.sections || []) n += (section.wishes || []).length;
    return n;
}

/** Fill {n} and {year} in a title or description template. Other braces are left alone. */
export function fillTemplate(text, { n, year } = {}) {
    let out = String(text ?? '');
    if (n !== undefined) out = out.split('{n}').join(String(n));
    if (year !== undefined) out = out.split('{year}').join(String(year));
    return out;
}

/** Words by whitespace (Devanagari and Latin alike). */
export function wordCount(text) {
    const t = String(text ?? '').trim();
    return t ? t.split(/\s+/).length : 0;
}

function fillValue(value, vars) {
    if (typeof value === 'string') return fillTemplate(value, vars);
    if (Array.isArray(value)) return value.map((v) => fillValue(v, vars));
    if (value && typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) out[k] = fillValue(v, vars);
        return out;
    }
    return value;
}

/**
 * The entry with {n} and {year} filled in every prose field (wishes are left
 * untouched). n defaults to the entry's wish count, year to the current year.
 */
export function fillEntry(entry, { n = wishCount(entry), year = new Date().getFullYear() } = {}) {
    const vars = { n, year };
    const out = { ...entry };
    for (const key of ['h1', 'title', 'description', 'short', 'intro', 'tips', 'faqs', 'guide']) {
        if (key in entry) out[key] = fillValue(entry[key], vars);
    }
    return out;
}
