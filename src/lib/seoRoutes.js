/**
 * Every indexable URL, and the hreflang set of each: the one list behind
 * sitemap.js, page metadata (alternatesFor) and the route specs.
 *
 * Indexable means: a static page below, an ages page, a tool, or a hub whose
 * review.status is 'approved'. Drafts render noindex, are unlinked and stay
 * out of getAllSeoRoutes() (getDraftSeoRoutes() lists them for tests). A new
 * static page (/songs, ...) is one row in STATIC_ROUTES.
 *
 * Pure (relative imports only): scripts and specs can import it.
 */
import { AGE_PAGES } from './ageWishesData.js';
import { SONGS_LIVE } from './features.js';
import { LANGS, LOCALES, OCCASIONS_INDEX_PATH, landingPath, occasionPath, parseSeoPath, wishPath } from './i18n/locales.js';
import { LANDING_ENTRIES } from '../content/landing/index.js';
import { OCCASION_ENTRIES } from '../content/occasions/index.js';
import { WISH_ENTRIES } from '../content/wishes/index.js';
import { TOOL_SLUGS, isLive, isRenderable } from '../content/schema.js';

// Static dates, on purpose: a build-time `new Date()` tells search engines every
// page changes on every deploy. Bump a date when its page really changes.
const CORE = '2026-12-01';
const GROWTH = '2026-12-06';
const TOOLS_ADDED = '2026-12-05';
const SONGS_ADDED = '2026-12-05';

const row = (path, lastModified, changeFrequency, priority, extra = {}) => ({ path, lastModified, changeFrequency, priority, ...extra });

/** Pages that are not content hubs. { path, lastModified, changeFrequency, priority, images? } */
export const STATIC_ROUTES = [
    row('/', CORE, 'daily', 1.0, { images: ['/api/og?name=Friend&theme=fun'] }),
    row('/wishes', CORE, 'daily', 0.9),
    row('/ages', CORE, 'weekly', 0.9),
    row(OCCASIONS_INDEX_PATH, TOOLS_ADDED, 'weekly', 0.85),
    ...TOOL_SLUGS.map((slug) => row(`/tools/${slug}`, TOOLS_ADDED, 'monthly', 0.8)),
    row('/premium', CORE, 'weekly', 0.85, { images: ['/api/og?name=Premium&theme=royal'] }),
    row('/pass', GROWTH, 'monthly', 0.7),
    row('/teams', GROWTH, 'monthly', 0.7),
    // /songs 404s while the song flag is off, so it is listed only while it is on.
    ...(SONGS_LIVE ? [row('/songs', SONGS_ADDED, 'monthly', 0.7)] : []),
    // Policy and help pages (Razorpay live mode and buyers need these).
    ...['/privacy', '/terms', '/refund-policy', '/contact'].map((path) => row(path, CORE, 'yearly', 0.3)),
];

/** The live (approved) hubs of one kind: [{ lang, slug, path, entry }]. */
function liveHubs(type) {
    const registry = type === 'wishes' ? WISH_ENTRIES : OCCASION_ENTRIES;
    const toPath = type === 'wishes' ? wishPath : occasionPath;
    const out = [];
    for (const lang of LANGS) {
        for (const entry of registry[lang]) {
            if (isLive(entry)) out.push({ lang, slug: entry.slug, path: toPath(lang, entry.slug), entry });
        }
    }
    return out;
}

/** Live members of the hreflang set containing a parsed path: [{ lang, path }]. */
function clusterMembers({ kind, slug }) {
    const out = [];
    for (const lang of LANGS) {
        if (kind === 'landing') {
            // /wishes always exists; /hi and /hinglish count once approved.
            if (lang === 'en' || isLive(LANDING_ENTRIES[lang])) out.push({ lang, path: landingPath(lang) });
            continue;
        }
        const registry = kind === 'wishes' ? WISH_ENTRIES : OCCASION_ENTRIES;
        const entry = registry[lang].find((e) => e.slug === slug);
        if (isLive(entry)) out.push({ lang, path: kind === 'wishes' ? wishPath(lang, slug) : occasionPath(lang, slug) });
    }
    return out;
}

/**
 * Canonical and hreflang for a content page, from its pathname:
 *   alternatesFor('/hi/wishes/sister') → { canonical, languages: { hi, en, 'hi-Latn', 'x-default' } }
 * The set holds only live pages, includes the page itself and is the same from
 * every member (so it is reciprocal). `languages` is undefined for a draft, a
 * page with no live sibling, or a path that is not content. x-default is the
 * English page, else Hindi. Paths are relative; { absolute: true } gives full URLs.
 */
export function alternatesFor(pathname, { absolute = false, origin = '' } = {}) {
    const path = String(pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    const fmt = (p) => (absolute ? `${origin}${p}` : p);
    const parsed = parseSeoPath(path);
    if (!parsed) return { canonical: fmt(path), languages: undefined };
    const members = clusterMembers(parsed);
    if (members.length < 2 || !members.some((m) => m.path === path)) return { canonical: fmt(path), languages: undefined };
    const languages = {};
    for (const m of members) languages[LOCALES[m.lang].hreflang] = fmt(m.path);
    const primary = members.find((m) => m.lang === 'en') || members.find((m) => m.lang === 'hi') || members[0];
    languages['x-default'] = fmt(primary.path);
    return { canonical: fmt(path), languages };
}

/**
 * Every indexable route: [{ path, type, lang, slug?, lastModified, changeFrequency, priority, images?, languages? }]
 * type: 'static' | 'landing' | 'wishes' | 'occasions' | 'age'. `languages` is the
 * relative hreflang map from alternatesFor() when the page has live siblings.
 */
export function getAllSeoRoutes() {
    const routes = STATIC_ROUTES.map((r) => ({ ...r, type: r.path === '/wishes' ? 'landing' : 'static', lang: 'en' }));

    for (const lang of ['hi', 'hinglish']) {
        const entry = LANDING_ENTRIES[lang];
        if (isLive(entry)) routes.push({ path: landingPath(lang), type: 'landing', lang, lastModified: entry.updated, changeFrequency: 'weekly', priority: 0.7 });
    }
    for (const hub of liveHubs('wishes')) {
        routes.push({ path: hub.path, type: 'wishes', lang: hub.lang, slug: hub.slug, lastModified: hub.entry.updated, changeFrequency: 'weekly', priority: hub.lang === 'en' ? 0.85 : 0.7 });
    }
    for (const hub of liveHubs('occasions')) {
        routes.push({ path: hub.path, type: 'occasions', lang: hub.lang, slug: hub.slug, lastModified: hub.entry.updated, changeFrequency: 'weekly', priority: hub.lang !== 'en' ? 0.7 : hub.slug === 'anniversary' ? 0.9 : 0.85 });
    }
    for (const a of AGE_PAGES) {
        routes.push({ path: `/ages/${a.age}`, type: 'age', lang: 'en', slug: String(a.age), lastModified: CORE, changeFrequency: 'weekly', priority: 0.85 });
    }
    return routes.map((r) => {
        const { languages } = alternatesFor(r.path);
        return languages ? { ...r, languages } : r;
    });
}

/** Hubs that render but are not approved yet (noindex, unlinked, not in the sitemap): [{ path, type, lang, slug }]. */
export function getDraftSeoRoutes() {
    const out = [];
    for (const lang of LANGS) {
        for (const entry of WISH_ENTRIES[lang]) if (isRenderable(entry) && !isLive(entry)) out.push({ path: wishPath(lang, entry.slug), type: 'wishes', lang, slug: entry.slug });
        for (const entry of OCCASION_ENTRIES[lang]) if (isRenderable(entry) && !isLive(entry)) out.push({ path: occasionPath(lang, entry.slug), type: 'occasions', lang, slug: entry.slug });
    }
    for (const lang of ['hi', 'hinglish']) {
        const entry = LANDING_ENTRIES[lang];
        if (isRenderable(entry) && !isLive(entry)) out.push({ path: landingPath(lang), type: 'landing', lang, slug: null });
    }
    return out;
}
