/**
 * Content validator: the quality gate for every hub (counts, voice, structure,
 * duplicates). Run it with `node scripts/seo/validate-content.mjs`; the content
 * quality spec runs the same function and fails on any error.
 *
 * Pure (relative imports only). `validateAll()` returns
 *   { errors: [issue], warnings: [issue], checked: n }
 * with issue = { severity, rule, key, message }; `key` is the entry key from
 * allContentEntries() ('wishes/en/sister'), pair rules carry `keys`.
 */
import { allContentEntries } from './index.js';
import { OCCASION_IDS } from '../lib/occasions.js';
import { GENERATOR_RELATIONSHIPS, GENERATOR_THEMES, occasionHubPrefill, wishHubPrefill } from '../lib/hubPrefill.js';
import {
    HUB_KINDS, ID_PREFIX, LIMITS, NICHE_SLUGS, REGISTERS, REVIEW_STATUSES, TOOL_SLUGS,
    entryWishes, fillTemplate, isStub, wishCount, wordCount,
} from './schema.js';

const BANNED = /\b(?:tapestr(?:y|ies)|testament|beacons?|embark(?:s|ed|ing)?)\b/i;
const PRICE = /(?:₹|\$|€|£|\brs\.?\s*\d|\binr\b|\busd\b|\d\s*(?:rupees?|dollars?)\b)/i;
const BRAND = /birthday\s?gen/i;
const EM_DASH = /—/;
const DEVANAGARI = /\p{Script=Devanagari}/gu;
const DEVANAGARI_ANY = /\p{Script=Devanagari}/u;
const LATIN = /\p{Script=Latin}/gu;
const LATIN_MARKS = /[À-ɏ̀-ͯ]/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NEAR_DUPLICATE = 0.5;
const GRAM_WISH = 5;
const GRAM_INTRO = 8;

const count = (text, re) => (String(text).match(re) || []).length;

function tokens(text) {
    return String(text || '').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || [];
}

function grams(toks, k) {
    if (toks.length <= k) return toks.length ? new Set([toks.join(' ')]) : new Set();
    const out = new Set();
    for (let i = 0; i + k <= toks.length; i += 1) out.add(toks.slice(i, i + k).join(' '));
    return out;
}

function eachString(value, path, visit) {
    if (typeof value === 'string') visit(value, path);
    else if (Array.isArray(value)) value.forEach((v, i) => eachString(v, `${path}[${i}]`, visit));
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) eachString(v, path ? `${path}.${k}` : k, visit);
}

/** Share of Devanagari among Devanagari + Latin letters, or null when there are none. */
function devanagariShare(text) {
    const dev = count(text, DEVANAGARI);
    const lat = count(text, LATIN);
    return dev + lat === 0 ? null : dev / (dev + lat);
}

const proseOf = (entry) => [entry.h1, entry.title, entry.description, ...(entry.intro || []), ...(entry.tips || []), ...(entry.faqs || []).flatMap((f) => [f.q, f.a]), ...(entry.guide ? [entry.guide.title, ...(entry.guide.paras || [])] : [])].filter((s) => typeof s === 'string').join(' ');

const isStr = (v) => typeof v === 'string' && v.trim() !== '' && v === v.trim();

/**
 * Per-entry rules. `ctx.registry` is { wishes: Set(slug) per lang, occasions: Set(slug) per lang }
 * for related-link checks; `ctx.today` (Date) bounds `updated`.
 */
function checkEntry(item, ctx, issue) {
    const { entry, type, lang, slug } = item;
    const err = (rule, message) => issue('error', rule, item.key, message);
    const warn = (rule, message) => issue('warning', rule, item.key, message);

    if (isStub(entry)) {
        err('stub', 'placeholder file: replace it with the real content (see src/content/schema.js)');
        return;
    }
    // Voice rules apply to every string of the entry.
    eachString(entry, '', (text, path) => {
        if (EM_DASH.test(text)) err('em-dash', `${path}: no em dashes (use a comma, colon or full stop)`);
        const banned = text.match(BANNED);
        if (banned) err('banned-word', `${path}: avoid "${banned[0]}"`);
        if (lang === 'hinglish') {
            if (DEVANAGARI_ANY.test(text)) err('script', `${path}: Hinglish is written in Roman script only`);
            if (LATIN_MARKS.test(text.normalize('NFC'))) err('diacritics', `${path}: Hinglish uses plain typed spellings, no diacritics`);
        }
    });

    if (entry.lang !== lang) err('lang', `lang is "${entry.lang}" but the file lives under "${lang}"`);
    if (type !== 'landing') {
        if (!SLUG.test(String(entry.slug))) err('slug', 'slug must be lowercase kebab-case');
        if (entry.slug !== slug) err('slug', `slug "${entry.slug}" does not match the file name "${slug}"`);
        if (!HUB_KINDS.includes(entry.kind)) err('kind', `kind must be one of ${HUB_KINDS.join(', ')}`);
        if (type === 'occasions' && entry.kind !== 'occasion') err('kind', 'occasion hubs use kind "occasion"');
        if (type === 'wishes' && entry.kind === 'occasion') err('kind', 'wish hubs use relationship, language or special');
    }

    // Review and dates.
    const review = entry.review || {};
    if (!REVIEW_STATUSES.includes(review.status)) err('review', `review.status must be one of ${REVIEW_STATUSES.join(', ')}`);
    if (review.status === 'approved' && (!isStr(review.by) || !ISO_DATE.test(String(review.on)))) err('review', 'an approved hub needs review.by (who) and review.on (YYYY-MM-DD)');
    if (!ISO_DATE.test(String(entry.updated))) err('updated', 'updated must be YYYY-MM-DD');
    else if (new Date(`${entry.updated}T00:00:00Z`).getTime() > ctx.today.getTime() + 86_400_000) err('updated', 'updated is in the future');

    // Copy that search shows.
    if (!isStr(entry.nav)) err('nav', 'nav is empty');
    if (!isStr(entry.h1)) err('h1', 'h1 is empty');
    const filledTitle = fillTemplate(entry.title, { n: wishCount(entry), year: ctx.today.getUTCFullYear() });
    if (!isStr(entry.title)) err('title', 'title is empty');
    else if (filledTitle.length < LIMITS.title[0] || filledTitle.length > LIMITS.title[1]) err('title', `title is ${filledTitle.length} characters; keep it ${LIMITS.title[0]}-${LIMITS.title[1]} before the brand`);
    const dl = String(entry.description || '').length;
    if (dl < LIMITS.description[0] || dl > LIMITS.description[1]) err('description', `description is ${dl} characters; keep it ${LIMITS.description[0]}-${LIMITS.description[1]}`);

    const intro = Array.isArray(entry.intro) ? entry.intro : [];
    const introWords = intro.reduce((n, p) => n + wordCount(p), 0);
    if (!intro.length || !intro.every(isStr)) err('intro', 'intro must be an array of non-empty paragraphs');
    else if (introWords < LIMITS.introWords[0] || introWords > LIMITS.introWords[1]) err('intro', `intro is ${introWords} words; keep it ${LIMITS.introWords[0]}-${LIMITS.introWords[1]}`);

    const tips = Array.isArray(entry.tips) ? entry.tips : [];
    if (tips.length < LIMITS.tips[0] || tips.length > LIMITS.tips[1] || !tips.every(isStr)) err('tips', `tips: ${LIMITS.tips[0]}-${LIMITS.tips[1]} non-empty strings`);
    const faqs = Array.isArray(entry.faqs) ? entry.faqs : [];
    if (faqs.length < LIMITS.faqs[0] || faqs.length > LIMITS.faqs[1]) err('faqs', `faqs: ${LIMITS.faqs[0]}-${LIMITS.faqs[1]} questions`);
    faqs.forEach((f, i) => {
        if (!isStr(f?.q) || !isStr(f?.a)) err('faqs', `faq ${i + 1} needs q and a`);
        else if (wordCount(f.a) > LIMITS.faqAnswerWords) err('faqs', `faq ${i + 1} answer is ${wordCount(f.a)} words; keep it to ${LIMITS.faqAnswerWords}`);
    });

    // Occasions carry a guide; hubs do not.
    if (type === 'occasions') {
        const g = entry.guide;
        if (!g || !isStr(g.title) || !Array.isArray(g.paras) || !g.paras.every(isStr)) err('guide', 'occasion hubs need guide: { title, paras: [...] }');
        else {
            const w = g.paras.reduce((n, p) => n + wordCount(p), 0);
            if (w < LIMITS.guideWords[0] || w > LIMITS.guideWords[1]) err('guide', `guide is ${w} words; keep it ${LIMITS.guideWords[0]}-${LIMITS.guideWords[1]}`);
        }
    } else if (entry.guide != null) err('guide', 'only occasion hubs carry a guide: set guide: null');

    // Generator and preview.
    if (type !== 'landing') {
        const gen = entry.generator || {};
        if (gen.relationship !== null && !GENERATOR_RELATIONSHIPS.includes(gen.relationship)) err('generator', `generator.relationship "${gen.relationship}" is not a generator relationship (or null)`);
        if (!GENERATOR_THEMES.includes(gen.theme)) err('generator', `generator.theme "${gen.theme}" is not a card look`);
        if (gen.occasion !== null && !OCCASION_IDS.includes(gen.occasion)) err('generator', `generator.occasion "${gen.occasion}" is not an occasion`);
        const row = type === 'occasions' ? occasionHubPrefill(slug) : wishHubPrefill(slug);
        if (!row) err('generator', `no row for "${slug}" in src/lib/hubPrefill.js`);
        else if (type === 'wishes' && (gen.relationship !== row.relationship || gen.theme !== row.theme || gen.occasion !== null)) err('generator', `generator must match src/lib/hubPrefill.js (${row.relationship ?? 'null'}, ${row.theme})`);
        else if (type === 'occasions' && (gen.occasion !== slug || gen.theme !== row.theme)) err('generator', `generator must match src/lib/hubPrefill.js (${slug}, ${row.theme})`);
        const pv = entry.preview || {};
        if (!isStr(pv.name) || pv.name.length > 20) err('preview', 'preview.name: 1-20 characters');
        if (!GENERATOR_THEMES.includes(pv.theme)) err('preview', `preview.theme "${pv.theme}" is not a card look`);
    }

    // Related links.
    const related = entry.related || {};
    const total = ['wishes', 'occasions', 'tools'].reduce((n, k) => n + (Array.isArray(related[k]) ? related[k].length : 0), 0);
    if (total > LIMITS.related) err('related', `${total} related links; keep it to ${LIMITS.related}`);
    for (const k of ['wishes', 'occasions', 'tools']) {
        const list = related[k];
        if (list === undefined) continue;
        if (!Array.isArray(list)) { err('related', `related.${k} must be an array`); continue; }
        if (new Set(list).size !== list.length) err('related', `related.${k} has duplicates`);
        for (const s of list) {
            const known = k === 'tools' ? TOOL_SLUGS.includes(s) : ctx.registry[k][lang]?.has(s);
            if (!known) err('related', `related.${k} "${s}" does not exist${k === 'tools' ? '' : ` in ${lang}`}`);
            if (type === k && s === slug) err('related', 'a hub cannot relate to itself');
        }
    }

    if (type === 'landing') return;

    // Sections and wishes.
    const sections = Array.isArray(entry.sections) ? entry.sections : [];
    const niche = NICHE_SLUGS.has(slug);
    const [min, max] = niche ? LIMITS.wishes.niche : LIMITS.wishes[lang];
    const n = wishCount(entry);
    if (n < min || n > max) err('count', `${n} wishes; ${lang}${niche ? ' niche' : ''} hubs need ${min}-${max}`);
    if (sections.length < LIMITS.sections.min) err('sections', `${sections.length} sections; need at least ${LIMITS.sections.min}`);
    const sectionIds = new Set();
    sections.forEach((s, i) => {
        const label = `section ${i + 1} ("${s?.id}")`;
        if (!SLUG.test(String(s?.id))) err('sections', `${label}: id must be kebab-case`);
        else if (sectionIds.has(s.id)) err('sections', `${label}: duplicate section id`);
        sectionIds.add(s?.id);
        if (!isStr(s?.title)) err('sections', `${label}: title is empty`);
        const list = Array.isArray(s?.wishes) ? s.wishes : [];
        if (list.length < LIMITS.sections.wishesMin || list.length > LIMITS.sections.wishesMax) err('sections', `${label}: ${list.length} wishes; keep it ${LIMITS.sections.wishesMin}-${LIMITS.sections.wishesMax}`);
        if (lang !== 'en' && !REGISTERS.includes(s?.register)) err('register', `${label}: register must be one of ${REGISTERS.join(', ')} (hi and hinglish)`);
        if (lang === 'en' && s?.register) warn('register', `${label}: register is only used in hi and hinglish`);
        for (const w of list) {
            const words = wordCount(w?.text);
            if (s?.id === 'short' && words > LIMITS.shortWords) err('wish-length', `${w.id}: ${words} words in a short section; keep it to ${LIMITS.shortWords}`);
            if (s?.id === 'long' && (words < LIMITS.longWords[0] || words > LIMITS.longWords[1])) err('wish-length', `${w.id}: ${words} words in a long section; keep it ${LIMITS.longWords[0]}-${LIMITS.longWords[1]}`);
        }
    });

    const wishes = entryWishes(entry);
    const seen = new Set();
    for (const w of wishes) {
        if (!/^[a-z0-9][a-z0-9-]*$/.test(String(w.id))) { err('wish-id', `wish id "${w.id}" must be lowercase kebab-case`); continue; }
        if (seen.has(w.id)) err('wish-id', `duplicate wish id "${w.id}" in this hub`);
        seen.add(w.id);
        if (ID_PREFIX[lang] && !w.id.startsWith(ID_PREFIX[lang])) err('wish-id', `${lang} wish ids start with "${ID_PREFIX[lang]}": "${w.id}"`);
        if (!isStr(w.text)) { err('wish-text', `${w.id}: text is empty or has stray spaces`); continue; }
        if (wordCount(w.text) > LIMITS.wishWordsMax) err('wish-length', `${w.id}: ${wordCount(w.text)} words; keep a wish under ${LIMITS.wishWordsMax}`);
        if (!Array.isArray(w.tags) || w.tags.length > LIMITS.tags || !w.tags.every(isStr)) err('wish-tags', `${w.id}: tags must be up to ${LIMITS.tags} short strings`);
        if (PRICE.test(w.text)) err('wish-price', `${w.id}: wishes carry no prices`);
        if (BRAND.test(w.text)) err('wish-brand', `${w.id}: wishes carry no brand name`);
    }

    // Script rules.
    if (lang === 'hi') {
        const wishText = wishes.map((w) => w.text).join(' ');
        const share = devanagariShare(wishText);
        if (share !== null && share < 0.8) err('script', `wishes are ${Math.round(share * 100)}% Devanagari; Hindi needs at least 80%`);
        const prose = devanagariShare(proseOf(entry));
        if (prose !== null && prose < 0.8) err('script', `page text is ${Math.round(prose * 100)}% Devanagari; Hindi needs at least 80%`);
    }
}

/** Wish ids are unique across ALL content: they are list keys in the picker. */
function checkWishIds(items, issue) {
    const first = new Map();
    for (const item of items) {
        if (isStub(item.entry) || item.type === 'landing') continue;
        for (const w of entryWishes(item.entry)) {
            if (first.has(w.id) && first.get(w.id) !== item.key) issue('error', 'wish-id', item.key, `wish id "${w.id}" is also used in ${first.get(w.id)}`);
            else first.set(w.id, item.key);
        }
    }
}

/** Near-duplicate wishes inside one language: 5-word shingles, Jaccard >= 0.5 (identical text is 1.0). */
function checkNearDuplicates(items, issue) {
    for (const lang of ['en', 'hi', 'hinglish']) {
        const rows = [];
        for (const item of items) {
            if (item.lang !== lang || item.type === 'landing' || isStub(item.entry)) continue;
            for (const w of entryWishes(item.entry)) rows.push({ key: item.key, id: w.id, set: grams(tokens(w.text), GRAM_WISH) });
        }
        const index = new Map();
        rows.forEach((r, i) => {
            for (const g of r.set) {
                const list = index.get(g);
                if (list) list.push(i);
                else index.set(g, [i]);
            }
        });
        rows.forEach((a, i) => {
            const hits = new Map();
            for (const g of a.set) for (const j of index.get(g)) if (j > i) hits.set(j, (hits.get(j) || 0) + 1);
            for (const [j, inter] of hits) {
                const b = rows[j];
                const jaccard = inter / (a.set.size + b.set.size - inter);
                if (jaccard >= NEAR_DUPLICATE) issue('error', jaccard === 1 ? 'duplicate' : 'near-duplicate', a.key, `${a.id} and ${b.id} (${b.key}) are ${jaccard === 1 ? 'identical' : `${Math.round(jaccard * 100)}% the same`}`, { keys: [a.key, b.key] });
            }
        });
    }
}

/** No 8-word run may appear in two intros of the same language. */
function checkIntroOverlap(items, issue) {
    for (const lang of ['en', 'hi', 'hinglish']) {
        const owner = new Map();
        const reported = new Set();
        for (const item of items) {
            if (item.lang !== lang || isStub(item.entry)) continue;
            const toks = tokens((item.entry.intro || []).join(' '));
            for (let i = 0; i + GRAM_INTRO <= toks.length; i += 1) {
                const gram = toks.slice(i, i + GRAM_INTRO).join(' ');
                const other = owner.get(gram);
                if (other === undefined) owner.set(gram, item.key);
                else if (other !== item.key && !reported.has(`${other}|${item.key}`)) {
                    reported.add(`${other}|${item.key}`);
                    issue('error', 'intro-overlap', item.key, `intro shares an 8-word run with ${other}: "${gram}"`, { keys: [item.key, other] });
                }
            }
        }
    }
}

/**
 * Validate content. `items` defaults to everything (allContentEntries()); pass a
 * subset to validate fewer entries (cross-entry rules then see only that subset).
 * → { errors, warnings, checked }
 */
export function validateContent({ items = allContentEntries(), today = new Date() } = {}) {
    const issues = [];
    const issue = (severity, rule, key, message, extra) => issues.push({ severity, rule, key, message, ...extra });
    const slugs = (type) => Object.fromEntries(['en', 'hi', 'hinglish'].map((lang) => [lang, new Set(items.filter((i) => i.type === type && i.lang === lang).map((i) => i.slug))]));
    const ctx = { today, registry: { wishes: slugs('wishes'), occasions: slugs('occasions') } };

    for (const item of items) checkEntry(item, ctx, issue);
    checkWishIds(items, issue);
    checkNearDuplicates(items, issue);
    checkIntroOverlap(items, issue);

    return {
        errors: issues.filter((i) => i.severity === 'error'),
        warnings: issues.filter((i) => i.severity === 'warning'),
        checked: items.length,
    };
}
