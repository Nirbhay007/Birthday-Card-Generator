/**
 * The content behind the SEO hubs: the quality gate, the registry and hygiene.
 *
 * Every hub is one data file (src/content/wishes|occasions|landing/...). The
 * validator (src/content/validate.js, also run by scripts/seo/validate-content.mjs)
 * is the gate for counts, voice, structure and duplicates. This spec:
 *   1. runs it over everything and fails on any error (with a short, explicit,
 *      self-expiring list of known gaps, below);
 *   2. checks the registry holds every hub the plan calls for, in every language;
 *   3. checks plain hygiene no validator rule covers (markup, entities, leftover
 *      TODOs, unique titles);
 *   4. proves each validator rule fires, on a clean hub with one fault injected,
 *      so the gate itself cannot quietly go blind.
 * No server, no browser: pure data.
 */
const { test, expect } = require('@playwright/test');
const { validateContent } = require('../src/content/validate.js');
const { allContentEntries } = require('../src/content/index.js');
const S = require('../src/content/schema.js');
const { WISH_ENTRIES } = require('../src/content/wishes/index.js');
const { OCCASION_ENTRIES } = require('../src/content/occasions/index.js');
const { LANDING_ENTRIES } = require('../src/content/landing/index.js');
const { OCCASION_IDS } = require('../src/lib/occasions.js');

/**
 * Hubs that are known not to meet the gate yet. Each is listed so that the
 * suite stays green while the rest is held to the standard, AND so that fixing
 * one forces its removal from this list (the "still fails" test below goes red
 * the moment a listed hub is clean). Do not add to this list to get a run green:
 * fix the content or raise it.
 *
 * The five regional-language hubs predate the v3 content standard: each is a
 * single section of 6 wishes with a short intro and no FAQs, yet they are
 * approved and in the sitemap (a thin page that search engines may index).
 */
const KNOWN_GAPS = {
  'wishes/en/marathi': 'live, thin: 1 section, 6 wishes, 38-word intro, no FAQs',
  'wishes/en/tamil': 'live, thin: 1 section, 6 wishes, no FAQs',
  'wishes/en/telugu': 'live, thin: 1 section, 6 wishes, no FAQs',
  'wishes/en/bengali': 'live, thin: 1 section, 6 wishes, no FAQs',
  'wishes/en/punjabi': 'live, thin: 1 section, 6 wishes, no FAQs',
};
/** A placeholder with no content (out of scope for this release: PLAN decision 8). It must stay a stub, so it 404s. */
const OUT_OF_SCOPE_STUBS = ['wishes/en/kannada'];

const items = allContentEntries();
const itemOf = (key) => items.find((i) => i.key === key);
const slugsOf = (registry, lang) => registry[lang].map((e) => e.slug);

test.describe('the validator, over all content', () => {
  const result = validateContent();

  test('it checked every entry in the registries', () => {
    const expected = ['en', 'hi', 'hinglish'].reduce((n, l) => n + WISH_ENTRIES[l].length + OCCASION_ENTRIES[l].length, 0) + Object.keys(LANDING_ENTRIES).length;
    expect(result.checked).toBe(expected);
    expect(items.length).toBe(expected);
  });

  test('no hub has an error, apart from the known gaps', () => {
    const unexpected = result.errors.filter((e) => !(e.key in KNOWN_GAPS) && !(OUT_OF_SCOPE_STUBS.includes(e.key) && e.rule === 'stub'));
    const lines = unexpected.map((e) => `${e.key} [${e.rule}] ${e.message}`);
    expect(lines, `${lines.length} content errors`).toEqual([]);
  });

  test('no hub has a warning', () => {
    expect(result.warnings.map((w) => `${w.key} [${w.rule}] ${w.message}`)).toEqual([]);
  });

  test('every known gap is real: a listed hub that now passes must be taken off the list', () => {
    for (const key of Object.keys(KNOWN_GAPS)) {
      expect(itemOf(key), `${key} is on the known-gap list but is not in the registry any more`).toBeTruthy();
      const own = result.errors.filter((e) => e.key === key);
      expect(own.length, `${key} is clean now: remove it from KNOWN_GAPS`).toBeGreaterThan(0);
    }
  });

  test('the placeholder stays a placeholder (it must not be half-filled and approved)', () => {
    for (const key of OUT_OF_SCOPE_STUBS) {
      const item = itemOf(key);
      test.skip(!item, `${key} is gone from the registry`);
      expect(S.isStub(item.entry), `${key} is no longer a stub: drop it from OUT_OF_SCOPE_STUBS and let the validator judge it`).toBe(true);
      expect(S.isLive(item.entry)).toBe(false);
    }
  });
});

test.describe('the registry holds every hub the plan calls for', () => {
  const EN_WISHES_BEFORE_V3 = [
    'best-friend', 'funny', 'romantic', 'family', 'milestones', 'short-sweet', 'mom', 'dad', 'sister', 'brother', 'husband', 'wife',
    'boyfriend', 'girlfriend', 'son', 'daughter', 'grandma', 'grandpa', 'coworker', 'teacher', 'belated', 'marathi', 'tamil', 'telugu',
    'bengali', 'punjabi', 'uncle', 'aunt', 'cousin', 'nephew', 'niece', 'boss', 'friend', 'crush', 'captions', 'whatsapp-status', 'quotes',
  ];
  const EN_WISHES_NEW = ['bhabhi', 'jiju', 'sister-in-law', 'brother-in-law', 'mother-in-law', 'father-in-law', 'daughter-in-law', 'employee', 'kids', 'myself', 'with-name', 'kannada'];
  const SEASONAL = ['christmas', 'new-year', 'valentines-day', 'eid', 'holi', 'mothers-day', 'fathers-day', 'friendship-day', 'raksha-bandhan', 'teachers-day', 'diwali'];
  const EVERGREEN = ['wedding', 'graduation', 'farewell', 'get-well', 'thank-you', 'congratulations', 'retirement'];
  const HINDI_WISHES = ['mom', 'dad', 'sister', 'brother', 'wife', 'husband', 'best-friend', 'son', 'daughter', 'bhabhi', 'shayari', 'with-name'];
  const HINDI_OCCASIONS = ['new-year', 'holi', 'raksha-bandhan', 'diwali', 'anniversary'];

  test('English wish collections: the existing 37 and the 12 new ones', () => {
    expect(EN_WISHES_BEFORE_V3).toHaveLength(37);
    expect(slugsOf(WISH_ENTRIES, 'en').sort()).toEqual([...EN_WISHES_BEFORE_V3, ...EN_WISHES_NEW].sort());
  });

  test('English occasions: 11 seasonal, 7 evergreen and anniversary', () => {
    expect(slugsOf(OCCASION_ENTRIES, 'en').sort()).toEqual([...SEASONAL, ...EVERGREEN, 'anniversary'].sort());
  });

  test('Hindi and Hinglish carry the same twelve wish collections and five occasions', () => {
    for (const lang of ['hi', 'hinglish']) {
      expect(slugsOf(WISH_ENTRIES, lang).sort(), `${lang} wishes`).toEqual([...HINDI_WISHES].sort());
      expect(slugsOf(OCCASION_ENTRIES, lang).sort(), `${lang} occasions`).toEqual([...HINDI_OCCASIONS].sort());
    }
  });

  test('both language landings exist', () => {
    expect(Object.keys(LANDING_ENTRIES).sort()).toEqual(['hi', 'hinglish']);
    for (const lang of ['hi', 'hinglish']) expect(S.isRenderable(LANDING_ENTRIES[lang]), `${lang} landing`).toBe(true);
  });

  test('every card occasion has an English hub, and every hub is a card occasion', () => {
    expect([...OCCASION_IDS].sort()).toEqual(slugsOf(OCCASION_ENTRIES, 'en').sort());
  });

  test('every Hindi and Hinglish hub that has an English page names the same slug', () => {
    const enWishes = new Set(slugsOf(WISH_ENTRIES, 'en'));
    const enOccasions = new Set(slugsOf(OCCASION_ENTRIES, 'en'));
    for (const lang of ['hi', 'hinglish']) {
      for (const slug of slugsOf(WISH_ENTRIES, lang)) if (slug !== 'shayari') expect(enWishes.has(slug), `${lang} wishes/${slug} has no English page to pair with`).toBe(true);
      for (const slug of slugsOf(OCCASION_ENTRIES, lang)) expect(enOccasions.has(slug), `${lang} occasions/${slug} has no English page to pair with`).toBe(true);
    }
  });

  test('every entry is filed under its own slug and language', () => {
    for (const item of items) {
      if (item.type === 'landing') {
        expect(item.entry.lang, item.key).toBe(item.lang);
        continue;
      }
      expect(item.entry.slug, item.key).toBe(item.slug);
      expect(item.entry.lang, item.key).toBe(item.lang);
      expect(item.file, item.key).toBe(`src/content/${item.type}/${item.lang}/${item.slug}.js`);
    }
  });

  test('a Hindi or Hinglish hub that is approved names who approved it and when', () => {
    for (const item of items) {
      if (item.lang === 'en' || !S.isLive(item.entry)) continue;
      expect(item.entry.review.by, `${item.key} approved by`).toMatch(/\S/);
      expect(item.entry.review.on, `${item.key} approved on`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
});

test.describe('content hygiene', () => {
  const real = items.filter((i) => !S.isStub(i.entry));

  /** Every string in a value: [path, text]. */
  function strings(value, path = '') {
    if (typeof value === 'string') return [[path, value]];
    if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`));
    if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
    return [];
  }

  const RULES = [
    ['HTML markup', /<\/?[a-z][^>]*>/i],
    ['an HTML entity', /&(?:[a-z]+|#\d+);/i],
    ['a leftover note', /\b(?:TODO|FIXME|XXX|lorem ipsum)\b/i],
    ['a stringified value', /\b(?:undefined|null|NaN)\b|\[object Object\]/],
    ['a double space', / {2,}/],
    ['a zero-width or BOM character', /[​﻿]/],
  ];

  for (const [label, re] of RULES) {
    test(`no string in any hub contains ${label}`, () => {
      const hits = [];
      for (const item of real) for (const [path, text] of strings(item.entry)) if (re.test(text)) hits.push(`${item.key} ${path}: ${JSON.stringify(text.slice(0, 70))}`);
      expect(hits.slice(0, 12)).toEqual([]);
    });
  }

  test('no string starts or ends with a space', () => {
    const hits = [];
    for (const item of real) for (const [path, text] of strings(item.entry)) if (text !== text.trim()) hits.push(`${item.key} ${path}`);
    expect(hits.slice(0, 12)).toEqual([]);
  });

  test('{n} and {year} are filled in every prose field and never appear in a wish', () => {
    const hits = [];
    for (const item of real) {
      if (item.type === 'landing') continue;
      for (const wish of S.entryWishes(item.entry)) if (/[{}]/.test(wish.text)) hits.push(`${item.key} ${wish.id} has a brace`);
      const filled = S.fillEntry(item.entry, { n: S.wishCount(item.entry), year: 2027 });
      for (const [path, text] of strings({ ...filled, sections: undefined })) if (/[{}]/.test(text)) hits.push(`${item.key} ${path}: ${text.slice(0, 60)}`);
      const title = S.fillTemplate(item.entry.title, { n: S.wishCount(item.entry), year: 2027 });
      if (/\{|\}/.test(title)) hits.push(`${item.key} title still has a placeholder: ${title}`);
    }
    expect(hits.slice(0, 12)).toEqual([]);
  });

  test('titles, headings and descriptions are unique within a language and kind of page', () => {
    const seen = new Map();
    const dupes = [];
    for (const item of real) {
      for (const field of ['title', 'h1', 'description']) {
        const filled = S.fillTemplate(item.entry[field], { n: S.wishCount(item.entry), year: 2027 });
        const key = `${item.type}/${item.lang}/${field}/${filled}`;
        if (seen.has(key)) dupes.push(`${item.key} and ${seen.get(key)} share a ${field}: "${filled.slice(0, 60)}"`);
        else seen.set(key, item.key);
      }
    }
    expect(dupes).toEqual([]);
  });

  test('wish text is never empty and tags are short', () => {
    const bad = [];
    for (const item of real) {
      if (item.type === 'landing') continue;
      for (const wish of S.entryWishes(item.entry)) {
        if (!wish.text || wish.text.trim().length < 12) bad.push(`${item.key} ${wish.id} is too short`);
        for (const tag of wish.tags) if (tag.length > 24) bad.push(`${item.key} ${wish.id} tag "${tag}" is long`);
      }
    }
    expect(bad.slice(0, 12)).toEqual([]);
  });
});

test.describe('each validator rule fires on the fault it exists for', () => {
  // A clean English hub, a Hindi one, a Hinglish one, an occasion and a landing, each alone and with no links
  // to other hubs, so the only errors are the ones a test injects.
  const pick = (type, lang, slug) => itemOf(slug ? `${type}/${lang}/${slug}` : `${type}/${lang}`);
  const NO_LINKS = { wishes: [], occasions: [], tools: [] };

  function clone(type, lang, slug) {
    const source = pick(type, lang, slug);
    const entry = structuredClone(source.entry);
    if (entry.related) entry.related = { ...NO_LINKS };
    return { ...source, entry };
  }
  const run = (...list) => validateContent({ items: list });
  const rules = (...list) => run(...list).errors.map((e) => e.rule);
  const firstWish = (entry) => entry.sections[0].wishes[0];

  test('the clean hubs used below have no errors, so a failure means the injected fault', () => {
    for (const [type, lang, slug] of [['wishes', 'en', 'best-friend'], ['wishes', 'hi', 'mom'], ['wishes', 'hinglish', 'mom'], ['occasions', 'en', 'diwali'], ['landing', 'hi', undefined]]) {
      const item = clone(type, lang, slug);
      test.skip(!item.entry, 'missing');
      const { errors } = run(item);
      expect(errors.map((e) => `${e.rule}: ${e.message}`), `${item.key} on its own`).toEqual([]);
    }
  });

  const FAULTS = [
    ['em-dash', 'wishes/en/best-friend', (e) => { e.intro[0] += ' This is a long pause — and then a point.'; }],
    ['banned-word', 'wishes/en/best-friend', (e) => { e.tips[0] = 'A friendship is a testament to time spent.'; }],
    ['sections', 'wishes/en/best-friend', (e) => { e.sections = e.sections.slice(0, 2); }],
    ['count', 'wishes/en/best-friend', (e) => { e.sections = e.sections.slice(0, 4).map((s) => ({ ...s, wishes: s.wishes.slice(0, 6) })); }],
    ['wish-price', 'wishes/en/best-friend', (e) => { firstWish(e).text += ' Upgrade for ₹49 today.'; }],
    ['wish-price', 'wishes/en/best-friend', (e) => { firstWish(e).text += ' It costs 5 dollars.'; }],
    ['wish-brand', 'wishes/en/best-friend', (e) => { firstWish(e).text += ' Made with BirthdayGen.'; }],
    ['wish-id', 'wishes/en/best-friend', (e) => { e.sections[0].wishes[1].id = e.sections[0].wishes[0].id; }],
    ['wish-id', 'wishes/en/best-friend', (e) => { firstWish(e).id = 'Not Kebab Case'; }],
    ['wish-text', 'wishes/en/best-friend', (e) => { firstWish(e).text = ' leading space'; }],
    ['wish-tags', 'wishes/en/best-friend', (e) => { firstWish(e).tags = ['a', 'b', 'c', 'd']; }],
    ['wish-length', 'wishes/en/best-friend', (e) => { const s = e.sections.find((x) => x.id === 'short'); s.wishes[0].text = Array(30).fill('word').join(' '); }],
    ['description', 'wishes/en/best-friend', (e) => { e.description = 'Too short.'; }],
    ['title', 'wishes/en/best-friend', (e) => { e.title = 'Short'; }],
    ['intro', 'wishes/en/best-friend', (e) => { e.intro = ['Only a few words here.']; }],
    ['tips', 'wishes/en/best-friend', (e) => { e.tips = e.tips.slice(0, 2); }],
    ['faqs', 'wishes/en/best-friend', (e) => { e.faqs = e.faqs.slice(0, 2); }],
    ['faqs', 'wishes/en/best-friend', (e) => { e.faqs[0].a = Array(90).fill('word').join(' '); }],
    ['related', 'wishes/en/best-friend', (e) => { e.related = { ...NO_LINKS, wishes: ['not-a-hub'] }; }],
    ['related', 'wishes/en/best-friend', (e) => { e.related = { ...NO_LINKS, tools: ['not-a-tool'] }; }],
    ['related', 'wishes/en/best-friend', (e) => { e.related = { wishes: [], occasions: [], tools: ['age-calculator', 'age-calculator'] }; }],
    ['review', 'wishes/en/best-friend', (e) => { e.review = { status: 'approved', by: '', on: '' }; }],
    ['review', 'wishes/en/best-friend', (e) => { e.review = { status: 'maybe', by: 'x', on: '2026-01-01' }; }],
    ['updated', 'wishes/en/best-friend', (e) => { e.updated = '2999-01-01'; }],
    ['updated', 'wishes/en/best-friend', (e) => { e.updated = 'yesterday'; }],
    ['slug', 'wishes/en/best-friend', (e) => { e.slug = 'Best Friend'; }],
    ['lang', 'wishes/en/best-friend', (e) => { e.lang = 'hi'; }],
    ['kind', 'wishes/en/best-friend', (e) => { e.kind = 'occasion'; }],
    ['guide', 'wishes/en/best-friend', (e) => { e.guide = { title: 'A guide', paras: ['No guide belongs on a wish hub.'] }; }],
    ['generator', 'wishes/en/best-friend', (e) => { e.generator = { ...e.generator, relationship: 'Not A Relationship' }; }],
    ['generator', 'wishes/en/best-friend', (e) => { e.generator = { ...e.generator, theme: 'not-a-look' }; }],
    ['preview', 'wishes/en/best-friend', (e) => { e.preview = { name: 'A name that is far too long to preview', theme: 'fun' }; }],
    ['nav', 'wishes/en/best-friend', (e) => { e.nav = ''; }],
    ['h1', 'wishes/en/best-friend', (e) => { e.h1 = ' '; }],
    ['guide', 'occasions/en/diwali', (e) => { e.guide = null; }],
    ['guide', 'occasions/en/diwali', (e) => { e.guide.paras = ['Far too short.']; }],
    ['script', 'wishes/hi/mom', (e) => { for (const s of e.sections) for (const w of s.wishes) w.text = 'Happy birthday maa, you are the best in the whole world.'; }],
    ['script', 'wishes/hinglish/mom', (e) => { firstWish(e).text = 'जन्मदिन मुबारक maa'; }],
    ['diacritics', 'wishes/hinglish/mom', (e) => { firstWish(e).text += ' Tum bahut khoob ho, éminent.'; }],
    ['register', 'wishes/hi/mom', (e) => { delete e.sections[0].register; }],
    ['register', 'wishes/hinglish/mom', (e) => { e.sections[0].register = 'sir'; }],
    ['wish-id', 'wishes/hi/mom', (e) => { firstWish(e).id = 'mom-short-01'; }],
    ['wish-id', 'wishes/hinglish/mom', (e) => { firstWish(e).id = 'hi-mom-short-01'; }],
    ['title', 'landing/hi', (e) => { e.title = 'x'; }],
    ['faqs', 'landing/hi', (e) => { e.faqs = []; }],
    ['intro', 'landing/hi', (e) => { e.intro = []; }],
  ];

  FAULTS.forEach(([rule, key, mutate], index) => {
    test(`${rule} (case ${index + 1}, ${key})`, () => {
      const [type, lang, slug] = key.split('/');
      const item = clone(type, lang, slug);
      const before = run(item).errors;
      expect(before, 'the base hub must be clean first').toEqual([]);
      mutate(item.entry);
      const found = run(item).errors;
      expect(found.map((e) => e.rule), `expected a "${rule}" error`).toContain(rule);
      for (const e of found.filter((x) => x.rule === rule)) {
        expect(e.severity).toBe('error');
        expect(e.key).toBe(item.key);
        expect(e.message.length).toBeGreaterThan(10);
      }
    });
  });

  test('a placeholder is an error of its own and is not judged further', () => {
    const item = clone('wishes', 'en', 'best-friend');
    item.entry = { slug: 'best-friend', lang: 'en', stub: true };
    const { errors } = run(item);
    expect(errors.map((e) => e.rule)).toEqual(['stub']);
  });

  test('register on an English hub is a warning, not an error', () => {
    const item = clone('wishes', 'en', 'best-friend');
    item.entry.sections[0].register = 'aap';
    const { errors, warnings } = run(item);
    expect(errors).toEqual([]);
    expect(warnings.map((w) => w.rule)).toEqual(['register']);
    expect(warnings[0].severity).toBe('warning');
  });

  test('the title is judged after {n} and {year} are filled in', () => {
    const item = clone('wishes', 'en', 'best-friend');
    const limit = S.LIMITS.title[1];
    item.entry.title = 'x'.repeat(limit + 1);
    expect(rules(item)).toContain('title');
    item.entry.title = 'x'.repeat(limit);
    expect(rules(item)).not.toContain('title');
    // The template is longer than the limit; what search shows (digits in place of the placeholders) is not.
    item.entry.title = `${'x'.repeat(limit - 10)} {n} {year}`;
    expect(item.entry.title.length).toBeGreaterThan(limit);
    expect(rules(item)).not.toContain('title');
  });

  test('a wish copied into a second hub is reported as an exact duplicate', () => {
    const a = clone('wishes', 'en', 'best-friend');
    const b = clone('wishes', 'en', 'funny');
    // Give the copy its own ids, so only the text collides.
    for (const s of b.entry.sections) for (const w of s.wishes) w.id = `copy-${w.id}`;
    firstWish(b.entry).text = firstWish(a.entry).text;
    const found = run(a, b).errors.filter((e) => e.rule === 'duplicate');
    expect(found.length).toBeGreaterThan(0);
    expect(found[0].keys.sort()).toEqual([a.key, b.key].sort());
  });

  test('a wish pasted twice with one word added is a near-duplicate', () => {
    const a = clone('wishes', 'en', 'best-friend');
    const b = clone('wishes', 'en', 'funny');
    for (const s of b.entry.sections) for (const w of s.wishes) w.id = `copy-${w.id}`;
    const long = a.entry.sections.flatMap((s) => s.wishes).find((w) => w.text.split(/\s+/).length >= 12);
    firstWish(b.entry).text = `${long.text} Truly.`;
    expect(run(a, b).errors.map((e) => e.rule)).toContain('near-duplicate');
  });

  test('the same wish id in two hubs is an error', () => {
    const a = clone('wishes', 'en', 'best-friend');
    const b = clone('wishes', 'en', 'funny');
    // The ids of b stay as they are in its own file; make one collide with a.
    firstWish(b.entry).id = firstWish(a.entry).id;
    const found = run(a, b).errors.filter((e) => e.rule === 'wish-id' && /also used in/.test(e.message));
    expect(found.length).toBeGreaterThan(0);
  });

  test('two intros that share an eight-word run are reported', () => {
    const a = clone('wishes', 'en', 'best-friend');
    const b = clone('wishes', 'en', 'funny');
    const run8 = a.entry.intro[0].split(/\s+/).slice(0, 8).join(' ');
    b.entry.intro[0] = `${run8} ${b.entry.intro[0]}`;
    expect(run(a, b).errors.map((e) => e.rule)).toContain('intro-overlap');
  });

  test('duplicates are only compared within one language', () => {
    const a = clone('wishes', 'hi', 'mom');
    const b = clone('wishes', 'hinglish', 'mom');
    const text = firstWish(a.entry).text;
    firstWish(b.entry).text = text;
    expect(run(a, b).errors.map((e) => e.rule)).not.toContain('duplicate');
  });
});
