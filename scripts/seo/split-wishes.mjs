#!/usr/bin/env node
/**
 * One-shot migration: the legacy wish library (one big WISH_CATEGORIES array)
 * becomes one content file per hub under src/content/wishes/en/. Wish ids are
 * kept (a repeated one gets its hub slug in front); every hub is marked
 * 'approved' because it was already live. The old 'hindi' hub is not carried
 * over: /wishes/hindi redirects to /hi, which has its own Hindi content.
 *
 *   git show 95ee2b3:src/lib/wishesData.js > /tmp/wishes-legacy.js
 *   node scripts/seo/split-wishes.mjs --source /tmp/wishes-legacy.js
 *
 * src/lib/wishesData.js is now a facade over the content files, so --source is
 * required. Existing files are never overwritten (hubs get rewritten by hand);
 * pass --force to regenerate one on purpose.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'src', 'content', 'wishes', 'en');

const args = process.argv.slice(2);
const force = args.includes('--force');
const sourceFlag = args.indexOf('--source');
const sourcePath = sourceFlag >= 0 ? resolve(args[sourceFlag + 1] || '') : null;
if (!sourcePath || !existsSync(sourcePath)) {
    console.error('Usage: node scripts/seo/split-wishes.mjs --source <legacy wishesData.js> [--force]');
    process.exit(1);
}

// Hub facts that lived in page code (src/app/wishes/[slug]/page.js); the generator
// values come from src/lib/hubPrefill.js, the one table CreateForm also reads.
const KIND = {
    relationship: ['best-friend', 'mom', 'dad', 'sister', 'brother', 'husband', 'wife', 'boyfriend', 'girlfriend', 'son', 'daughter', 'grandma', 'grandpa', 'coworker', 'teacher', 'uncle', 'aunt', 'cousin', 'nephew', 'niece', 'boss', 'friend', 'crush'],
    language: ['marathi', 'tamil', 'telugu', 'bengali', 'punjabi'],
};
const PREVIEW_NAMES = {
    'best-friend': 'Bestie', friend: 'Rohan', romantic: 'My Love', crush: 'Meera', husband: 'Arjun', wife: 'Priya', boyfriend: 'Kabir', girlfriend: 'Riya',
    mom: 'Mom', dad: 'Dad', sister: 'Sis', brother: 'Bro', son: 'Aarav', daughter: 'Anaya', grandma: 'Grandma', grandpa: 'Grandpa', uncle: 'Uncle',
    aunt: 'Aunty', cousin: 'Ishaan', nephew: 'Vihaan', niece: 'Myra', coworker: 'Neha', boss: 'Vikram', teacher: 'Ma’am',
};
const CALM = new Set(['dad', 'grandma', 'grandpa', 'teacher', 'boss', 'coworker', 'family', 'quotes', 'uncle', 'aunt']);
const UPDATED = '2026-12-01';
const REVIEWED_ON = '2026-12-05';

const kindOf = (slug) => (KIND.relationship.includes(slug) ? 'relationship' : KIND.language.includes(slug) ? 'language' : 'special');
const yearToken = (text) => (typeof text === 'string' ? text.replace(/\b2026\b/g, '{year}') : text);

// Legacy ids were only unique inside a hub ('te-1' is in both teacher and telugu).
// Content ids are unique everywhere, so a repeated id gets its hub slug in front.
const usedIds = new Set();
function uniqueId(slug, id) {
    const next = usedIds.has(id) ? `${slug}-${id}` : id;
    usedIds.add(next);
    return next;
}

function toEntry(cat) {
    const generator = wishHubPrefill(cat.slug);
    const previewTheme = CALM.has(cat.slug) ? 'elegant' : 'fun';
    const entry = {
        slug: cat.slug,
        lang: 'en',
        kind: kindOf(cat.slug),
        review: { status: 'approved', by: 'live before v3', on: REVIEWED_ON },
        updated: UPDATED,
        nav: cat.navTitle,
        h1: yearToken(cat.title),
        title: yearToken(cat.metaTitle),
        description: yearToken(cat.metaDescription),
        short: yearToken(cat.shortDescription),
        intro: [yearToken(cat.intro)],
        generator: { relationship: generator?.relationship ?? null, theme: generator?.theme ?? previewTheme, occasion: null },
        preview: { name: PREVIEW_NAMES[cat.slug] || 'Ananya', theme: previewTheme },
        sections: [{ id: 'all', title: 'Birthday wishes', wishes: cat.wishes.map((w) => ({ id: uniqueId(cat.slug, w.id), text: w.text, tags: w.tags })) }],
        guide: null,
        tips: cat.tips.map(yearToken),
        faqs: cat.faqs.map((f) => ({ q: yearToken(f.question), a: yearToken(f.answer) })),
        related: { wishes: [], occasions: [], tools: [] },
    };
    return entry;
}

const IDENT = /^[A-Za-z_$][\w$]*$/;
function str(value) {
    return `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
}
function emit(value, indent = 0) {
    const pad = '    '.repeat(indent);
    const inner = '    '.repeat(indent + 1);
    if (value === null) return 'null';
    if (typeof value === 'string') return str(value);
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        if (value.every((v) => typeof v === 'string' && v.length < 24)) return `[${value.map(str).join(', ')}]`;
        return `[\n${value.map((v) => `${inner}${emit(v, indent + 1)},`).join('\n')}\n${pad}]`;
    }
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const flat = entries.every(([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v));
    const body = entries.map(([k, v]) => `${IDENT.test(k) ? k : str(k)}: ${emit(v, indent + 1)}`);
    if (flat && body.join(', ').length < 96) return `{ ${body.join(', ')} }`;
    return `{\n${body.map((b) => `${inner}${b},`).join('\n')}\n${pad}}`;
}

// The legacy file has no imports, so Node can load it as it is.
const legacy = await import(pathToFileURL(sourcePath).href);
const { wishHubPrefill } = await import(pathToFileURL(join(ROOT, 'src', 'lib', 'hubPrefill.js')).href);
mkdirSync(OUT, { recursive: true });

let written = 0;
let kept = 0;
for (const cat of legacy.WISH_CATEGORIES) {
    if (cat.slug === 'hindi') continue;
    const file = join(OUT, `${cat.slug}.js`);
    if (existsSync(file) && !force) {
        kept += 1;
        continue;
    }
    writeFileSync(file, `const hub = ${emit(toEntry(cat))};\n\nexport default hub;\n`);
    written += 1;
}
console.log(`split-wishes: ${written} written, ${kept} left alone`);
