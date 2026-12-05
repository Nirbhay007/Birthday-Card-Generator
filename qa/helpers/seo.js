/**
 * SEO helpers for the route, sitemap, content and tool specs.
 *
 * Everything here is plain Node (no browser, no `@/` imports): a spec fetches a
 * page with the `request` fixture and hands the HTML to inspectHtml(), which
 * returns what a crawler would read (head tags, JSON-LD, headings, the visible
 * text). The audit functions return a list of problems instead of asserting,
 * so a spec reads `expect(problems).toEqual([])` and one failure shows every
 * defect of the page at once.
 *
 * The route list itself comes from src/lib/seoRoutes.js (the module behind the
 * sitemap), required straight from the repo: specs and the sitemap can never
 * disagree about what exists.
 */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(text) {
  return String(text ?? '').replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z]+));/g, (match, dec, hex, name) => {
    if (dec) return String.fromCodePoint(Number(dec));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return ENTITIES[name] ?? match;
  });
}

/** Attribute map of one tag's source: parseAttrs('<meta name="a" content="b"/>') → { name: 'a', content: 'b' }. */
function parseAttrs(tagSource) {
  const attrs = {};
  const body = String(tagSource).replace(/^<\s*[a-zA-Z0-9-]+/, '').replace(/\/?>$/, '');
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(body))) {
    const name = m[1].toLowerCase();
    if (name in attrs) continue;
    attrs[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

/** Every void tag of a name (meta, link) as { attrs }. */
function voidTags(html, name) {
  const re = new RegExp(`<${name}\\b[^>]*>`, 'gi');
  return (html.match(re) || []).map((raw) => ({ raw, attrs: parseAttrs(raw) }));
}

function stripTags(markup) {
  return decodeEntities(String(markup).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** The page's text as a visitor reads it: no scripts, styles or markup, entities decoded. */
function visibleText(html) {
  const body = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, '');
  return stripTags(body);
}

/** Lower-case text with every space removed: compares prose however the markup spaced it. */
function squash(text) {
  return String(text ?? '').replace(/\s+/g, '').toLowerCase();
}

/** Same-site paths linked from <a href> (query and hash dropped, trailing slash dropped): Set of '/wishes/mom'. */
function internalLinks(html, origin) {
  const out = new Set();
  for (const m of html.matchAll(/<a\b[^>]*>/gi)) {
    const href = parseAttrs(m[0]).href;
    if (!href || href.startsWith('#') || /^(?:mailto|tel|sms|whatsapp|javascript):/i.test(href)) continue;
    let url;
    try {
      url = new URL(href, `${origin}/`);
    } catch {
      continue;
    }
    if (url.origin !== new URL(origin).origin) continue;
    out.add(url.pathname.replace(/\/+$/, '') || '/');
  }
  return out;
}

/**
 * Links that carry a wish into the card maker (href has ?wish=) but do not say
 * rel="nofollow": those URLs are not pages to index. Returns the hrefs.
 */
function wishLinksWithoutNofollow(html) {
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*>/gi)) {
    const attrs = parseAttrs(m[0]);
    if (!attrs.href || !/[?&]wish=/.test(attrs.href)) continue;
    if (!/\bnofollow\b/i.test(attrs.rel || '')) out.push(attrs.href);
  }
  return out;
}

/** The JSON-LD blocks of a page: [{ ok, data, types, error, raw }]. Only real <script type="application/ld+json"> tags. */
function jsonLdBlocks(html) {
  const out = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (!/\btype\s*=\s*["']application\/ld\+json["']/i.test(m[1])) continue;
    const raw = m[2];
    try {
      const data = JSON.parse(raw);
      const list = Array.isArray(data) ? data : [data];
      out.push({ ok: true, data, types: list.map((d) => d?.['@type']).flat().filter(Boolean), raw });
    } catch (error) {
      out.push({ ok: false, data: null, types: [], error: String(error.message || error), raw });
    }
  }
  return out;
}

/** The first meta tag with name= or property= equal to key, or undefined. */
function metaContent(metas, key) {
  const found = metas.find((t) => t.attrs.name === key || t.attrs.property === key);
  return found ? found.attrs.content : undefined;
}

/**
 * What a crawler reads from one HTML document.
 * { htmlLang, title, description, robots, googlebot, canonicals: [href],
 *   alternates: [{ hreflang, href }], ogImage, twitterImage, ogLocale, ogUrl,
 *   h1: [text], jsonLd: [block], text, mainLang, hasLangScript, metas, links }
 */
function inspectHtml(html) {
  const metas = voidTags(html, 'meta');
  const links = voidTags(html, 'link');
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const htmlTag = /<html\b[^>]*>/i.exec(html);
  const mainTag = /<main\b[^>]*>/i.exec(html);
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => stripTags(m[1]));
  const lang = /document\.documentElement\.lang\s*=\s*"([^"]+)"/.exec(html);
  return {
    htmlLang: htmlTag ? parseAttrs(htmlTag[0]).lang : undefined,
    mainLang: mainTag ? parseAttrs(mainTag[0]).lang : undefined,
    // The inline script of LangShell, which fixes <html lang> before first paint.
    scriptLang: lang ? lang[1] : undefined,
    title: titleMatch ? stripTags(titleMatch[1]) : undefined,
    description: metaContent(metas, 'description'),
    robots: metaContent(metas, 'robots'),
    googlebot: metaContent(metas, 'googlebot'),
    canonicals: links.filter((l) => (l.attrs.rel || '').toLowerCase() === 'canonical').map((l) => l.attrs.href),
    alternates: links
      .filter((l) => (l.attrs.rel || '').toLowerCase() === 'alternate' && l.attrs.hreflang)
      .map((l) => ({ hreflang: l.attrs.hreflang, href: l.attrs.href })),
    ogImage: metaContent(metas, 'og:image'),
    twitterImage: metaContent(metas, 'twitter:image'),
    ogLocale: metaContent(metas, 'og:locale'),
    ogUrl: metaContent(metas, 'og:url'),
    ogTitle: metaContent(metas, 'og:title'),
    h1,
    jsonLd: jsonLdBlocks(html),
    text: visibleText(html),
    metas,
    links,
  };
}

const BRAND_SUFFIX = / \| BirthdayGen$/;

/** The title without the " | BirthdayGen" the layout template appends: the length Google weighs first. */
function bareTitle(title) {
  return String(title || '').replace(BRAND_SUFFIX, '');
}

/** True when the page tells search engines not to index it (the robots meta, or a googlebot meta when present). */
function isNoindex(info) {
  return /noindex/i.test(info.robots || '') || /noindex/i.test(info.googlebot || '');
}

/** Absolute URL of a site path under an origin ('/wishes/mom' → 'http://127.0.0.1:3100/wishes/mom'; '/' stays '/'). */
function absolute(origin, path) {
  return `${String(origin).replace(/\/+$/, '')}${path}`;
}

/** The path and query of an absolute URL, so an asset can be fetched from the server under test whatever host the page names. */
function pathOf(url) {
  const u = new URL(url, 'http://placeholder.invalid');
  return `${u.pathname}${u.search}`;
}

// ---------------------------------------------------------------------------
// Route kinds
// ---------------------------------------------------------------------------

/**
 * What a getAllSeoRoutes() entry is, for choosing the rules it must meet:
 *   home            /
 *   hub             a wish or occasion hub, the /hi and /hinglish landings, /anniversary
 *   occasionsIndex  /occasions
 *   tool            /tools/*
 *   listing         /wishes, /ages and the age pages (older pages with their own lists)
 *   static          everything else (premium, pass, teams, songs, legal)
 * hub, tool and occasionsIndex are the new pages: held to the strict title and
 * description ranges and an exact JSON-LD allow-list.
 */
function routeKind(route) {
  if (route.path === '/') return 'home';
  if (route.path === '/occasions') return 'occasionsIndex';
  if (route.path.startsWith('/tools/')) return 'tool';
  if (route.type === 'wishes' || route.type === 'occasions') return 'hub';
  if (route.type === 'landing') return route.lang === 'en' ? 'listing' : 'hub';
  if (route.type === 'age') return 'listing';
  return 'static';
}

// ---------------------------------------------------------------------------
// JSON-LD rules
// ---------------------------------------------------------------------------

/**
 * Top-level types each kind of page may carry. WebSite, Organization and the
 * product's WebApplication live on the homepage only; a hub carries its
 * breadcrumb, collection and FAQ and nothing else, never HowTo (Google
 * dropped the rich result) or Event (no dates to claim).
 */
const JSON_LD_ALLOWED = {
  hub: ['BreadcrumbList', 'CollectionPage', 'FAQPage'],
  occasionsIndex: ['BreadcrumbList', 'CollectionPage', 'ItemList'],
  tool: ['BreadcrumbList', 'WebApplication', 'FAQPage'],
  listing: ['BreadcrumbList', 'CollectionPage', 'ItemList', 'FAQPage'],
};

const JSON_LD_BANNED_EVERYWHERE = ['HowTo', 'Event', 'AggregateRating', 'Review', 'Rating'];
const SITE_WIDE_TYPES = ['WebSite', 'Organization'];
const HOME_REQUIRED = ['WebSite', 'Organization', 'WebApplication'];

const LANG_OF = { en: 'en', hi: 'hi', hinglish: 'hi-Latn' };

const typeOf = (d) => (Array.isArray(d['@type']) ? d['@type'][0] : d['@type']);

/**
 * Problems in a page's JSON-LD.
 *   kind     routeKind() of the page
 *   options  { origin, path, lang, updated }
 */
function jsonLdProblems(info, kind, options = {}) {
  const problems = [];
  const { origin, path, lang, updated } = options;
  const good = info.jsonLd.filter((b) => b.ok);
  for (const b of info.jsonLd) if (!b.ok) problems.push(`JSON-LD does not parse: ${b.error}`);
  const types = good.map((b) => typeOf(b.data));

  for (const b of good) {
    if (b.data['@context'] !== 'https://schema.org') problems.push(`${typeOf(b.data)}: @context is not https://schema.org`);
    for (const t of b.types) if (JSON_LD_BANNED_EVERYWHERE.includes(t)) problems.push(`JSON-LD type ${t} must not be used`);
  }
  if (new Set(types).size !== types.length) problems.push(`JSON-LD has a repeated type: ${types.join(', ')}`);

  if (kind === 'home') {
    for (const t of HOME_REQUIRED) if (!types.includes(t)) problems.push(`the homepage JSON-LD is missing ${t}`);
  } else {
    for (const t of types) if (SITE_WIDE_TYPES.includes(t)) problems.push(`${t} belongs on the homepage only, found on ${path || 'a page'}`);
  }

  const allowed = JSON_LD_ALLOWED[kind];
  if (allowed) {
    for (const t of types) if (!allowed.includes(t)) problems.push(`JSON-LD type ${t} is not allowed on a ${kind} page (allowed: ${allowed.join(', ')})`);
    if (!types.includes('BreadcrumbList')) problems.push('JSON-LD has no BreadcrumbList');
    if (kind === 'hub' && !types.includes('CollectionPage')) problems.push('JSON-LD has no CollectionPage');
    if (kind === 'tool' && !types.includes('WebApplication')) problems.push('JSON-LD has no WebApplication');
  }

  // Breadcrumb: absolute URLs, starts at the home page, ends at this page.
  const crumbs = good.find((b) => typeOf(b.data) === 'BreadcrumbList');
  if (crumbs) {
    const items = crumbs.data.itemListElement || [];
    if (items.length < 2) problems.push('BreadcrumbList has fewer than 2 items');
    items.forEach((item, i) => {
      if (item.position !== i + 1) problems.push(`BreadcrumbList item ${i + 1} has position ${item.position}`);
      if (!item.name || typeof item.name !== 'string') problems.push(`BreadcrumbList item ${i + 1} has no name`);
      if (!/^https?:\/\//.test(String(item.item))) problems.push(`BreadcrumbList item ${i + 1} URL is not absolute: ${item.item}`);
    });
    if (origin && items[0] && items[0].item !== `${origin}/`) problems.push(`BreadcrumbList starts at ${items[0].item}, not the home page`);
    if (origin && path && items.length && items[items.length - 1].item !== absolute(origin, path)) {
      problems.push(`BreadcrumbList ends at ${items[items.length - 1].item}, not ${absolute(origin, path)}`);
    }
    const names = items.map((i) => i.name);
    if (new Set(names).size !== names.length) problems.push(`BreadcrumbList repeats a name: ${names.join(' > ')}`);
  }

  // Collection page: the page's own URL, a real date, and for hubs the language.
  const collection = good.find((b) => typeOf(b.data) === 'CollectionPage');
  if (collection) {
    const c = collection.data;
    if (origin && path && c.url !== absolute(origin, path)) problems.push(`CollectionPage url ${c.url} is not the page URL`);
    if (kind === 'hub' && lang && c.inLanguage !== LANG_OF[lang]) problems.push(`CollectionPage inLanguage is ${c.inLanguage}, expected ${LANG_OF[lang]}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(c.dateModified))) problems.push(`CollectionPage dateModified is ${c.dateModified}`);
    else if (kind === 'hub' && updated && c.dateModified !== updated) problems.push(`CollectionPage dateModified ${c.dateModified} differs from the content's updated ${updated}`);
    if (!c.name || !c.description) problems.push('CollectionPage has no name or description');
  }

  // FAQ: every question and answer is on the page for a visitor to read.
  const faq = good.find((b) => typeOf(b.data) === 'FAQPage');
  if (faq) {
    const entities = faq.data.mainEntity || [];
    if (!entities.length) problems.push('FAQPage has no questions');
    const visible = squash(info.text);
    for (const q of entities) {
      const name = q?.name;
      const answer = q?.acceptedAnswer?.text;
      if (q?.['@type'] !== 'Question' || q?.acceptedAnswer?.['@type'] !== 'Answer') problems.push(`FAQPage entry is not a Question with an Answer: ${name}`);
      if (!name || !answer) {
        problems.push('FAQPage question or answer is empty');
        continue;
      }
      if (!visible.includes(squash(name))) problems.push(`FAQ question is not visible on the page: "${name}"`);
      if (!visible.includes(squash(answer))) problems.push(`FAQ answer is not visible on the page: "${String(answer).slice(0, 60)}..."`);
    }
  } else if (kind === 'hub' || kind === 'tool') {
    problems.push('page has no FAQPage JSON-LD');
  }

  // Tool: free, no rating, this page.
  const app = good.find((b) => typeOf(b.data) === 'WebApplication');
  if (app && kind === 'tool') {
    const a = app.data;
    if (String(a.offers?.price) !== '0') problems.push(`WebApplication offer price is ${a.offers?.price}, tools are free`);
    if (a.aggregateRating || a.review) problems.push('WebApplication carries a rating or review');
    if (origin && path && a.url !== absolute(origin, path)) problems.push(`WebApplication url ${a.url} is not the page URL`);
  }

  // An index page's item list names its pages by absolute URL.
  const list = good.find((b) => typeOf(b.data) === 'ItemList');
  if (list && (kind === 'occasionsIndex' || (kind === 'listing' && ['/wishes', '/ages'].includes(path)))) {
    for (const [i, el] of (list.data.itemListElement || []).entries()) {
      if (!el.url || !/^https?:\/\//.test(el.url)) problems.push(`ItemList item ${i + 1} has no absolute url`);
    }
  }
  return problems;
}

/** The absolute URLs an index page's ItemList points at (empty when it has none). */
function itemListUrls(info) {
  const list = info.jsonLd.find((b) => b.ok && typeOf(b.data) === 'ItemList');
  return list ? (list.data.itemListElement || []).map((el) => el.url).filter(Boolean) : [];
}

// ---------------------------------------------------------------------------
// Page-level audit
// ---------------------------------------------------------------------------

const STRICT_KINDS = new Set(['hub', 'tool', 'occasionsIndex']);

/** Accepted spellings of a page's own URL: the home page is both "origin" and "origin/". */
function selfUrls(origin, path) {
  return path === '/' ? [origin, `${origin}/`] : [absolute(origin, path)];
}

/**
 * Head and structure problems of one indexable page.
 *   route    one entry of getAllSeoRoutes(): { path, lang, type, languages? }
 *   options  { origin, draftPaths?: Set }  draftPaths: hub paths that must not be linked
 * Checks: one h1, title and description lengths (strict for the new pages), no
 * leftover {n}/{year}, indexable robots, one self canonical, hreflang exactly
 * the route's set (and none when the page has no live sibling), og/twitter
 * image present, the html lang contract of Hindi and Hinglish pages, and no
 * link to a draft hub.
 */
function auditIndexablePage(info, route, { origin, html, draftPaths }) {
  const problems = [];
  const kind = routeKind(route);
  const strict = STRICT_KINDS.has(kind);
  const selves = selfUrls(origin, route.path);

  if (info.h1.length !== 1) problems.push(`expected exactly one h1, found ${info.h1.length}: ${JSON.stringify(info.h1)}`);
  else if (info.h1[0].length < 3) problems.push(`h1 is too short: "${info.h1[0]}"`);

  const title = bareTitle(info.title);
  const [tMin, tMax] = strict ? [15, 70] : [5, 70];
  if (!info.title) problems.push('no <title>');
  else if (title.length < tMin || title.length > tMax) problems.push(`title is ${title.length} characters (${tMin}-${tMax} before the brand): "${title}"`);
  const description = info.description || '';
  const [dMin, dMax] = strict ? [70, 170] : [50, 320];
  if (description.length < dMin || description.length > dMax) problems.push(`description is ${description.length} characters (${dMin}-${dMax})`);
  for (const [label, text] of [['title', info.title], ['description', info.description], ['h1', info.h1[0]]]) {
    if (/\{(?:n|year|name)\}|\bundefined\b|\[object|\bNaN\b/.test(text || '')) problems.push(`${label} has an unfilled placeholder: "${text}"`);
  }

  if (isNoindex(info)) problems.push(`indexable page is noindex (robots="${info.robots}", googlebot="${info.googlebot}")`);

  if (info.canonicals.length !== 1) problems.push(`expected one canonical, found ${info.canonicals.length}`);
  else if (!selves.includes(info.canonicals[0])) problems.push(`canonical is ${info.canonicals[0]}, expected ${selves[0]}`);
  if (info.canonicals[0] && /[?#]/.test(info.canonicals[0])) problems.push(`canonical carries a query or hash: ${info.canonicals[0]}`);

  if (kind === 'home') {
    for (const a of info.alternates) if (!selves.includes(a.href)) problems.push(`homepage hreflang ${a.hreflang} points at ${a.href}`);
  } else {
    const expected = route.languages
      ? Object.entries(route.languages).map(([hreflang, path]) => `${hreflang} ${absolute(origin, path)}`).sort()
      : [];
    const actual = info.alternates.map((a) => `${a.hreflang} ${a.href}`).sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      problems.push(`hreflang set differs.\n  expected: ${expected.join(' | ') || '(none)'}\n  actual:   ${actual.join(' | ') || '(none)'}`);
    }
    if (route.languages && !info.alternates.some((a) => a.href === selves[0])) problems.push('hreflang set does not include the page itself');
  }

  if (!info.ogImage) problems.push('no og:image');
  if (!info.twitterImage) problems.push('no twitter:image');
  if (info.ogUrl && !selves.includes(info.ogUrl)) problems.push(`og:url is ${info.ogUrl}, expected ${selves[0]}`);

  const expectedLang = route.lang === 'hinglish' ? 'hi-Latn' : route.lang === 'hi' ? 'hi' : null;
  if (expectedLang) {
    // Server markup: <main lang> in the page's language and the inline script
    // that sets <html lang> before first paint (the root layout renders "en").
    if (info.mainLang !== expectedLang) problems.push(`<main lang> is "${info.mainLang}", expected "${expectedLang}"`);
    if (info.scriptLang !== expectedLang) problems.push(`inline html-lang script sets "${info.scriptLang}", expected "${expectedLang}"`);
  } else if (info.htmlLang !== 'en') {
    problems.push(`<html lang> is "${info.htmlLang}", expected "en"`);
  }

  if (html && draftPaths && draftPaths.size) {
    for (const link of internalLinks(html, origin)) {
      if (draftPaths.has(link)) problems.push(`links to the draft hub ${link}`);
    }
  }
  return problems;
}

/** Problems of a draft hub (renders, noindex, unlinked): noindex+nofollow, no alternates, one h1, own canonical at most. */
function auditDraftPage(info, route, { origin }) {
  const problems = [];
  if (!/noindex/i.test(info.robots || '')) problems.push(`draft robots meta is "${info.robots}", expected noindex`);
  if (!/nofollow/i.test(info.robots || '')) problems.push(`draft robots meta is "${info.robots}", expected nofollow`);
  if (info.googlebot !== undefined && !/noindex/i.test(info.googlebot)) problems.push(`draft googlebot meta is "${info.googlebot}", expected noindex`);
  if (info.canonicals.length > 1) problems.push(`draft has ${info.canonicals.length} canonicals`);
  else if (info.canonicals.length === 1 && !selfUrls(origin, route.path).includes(info.canonicals[0])) problems.push(`draft canonical is ${info.canonicals[0]}`);
  if (info.alternates.length) problems.push(`draft declares hreflang alternates: ${info.alternates.map((a) => a.hreflang).join(', ')}`);
  if (info.h1.length !== 1) problems.push(`draft should still have one h1, found ${info.h1.length}`);
  const expectedLang = route.lang === 'hinglish' ? 'hi-Latn' : route.lang === 'hi' ? 'hi' : null;
  if (expectedLang) {
    if (info.mainLang !== expectedLang) problems.push(`<main lang> is "${info.mainLang}", expected "${expectedLang}"`);
    if (info.scriptLang !== expectedLang) problems.push(`inline html-lang script sets "${info.scriptLang}", expected "${expectedLang}"`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// Sitemap and robots
// ---------------------------------------------------------------------------

/** [{ loc, lastmod, changefreq, priority, alternates: [{ hreflang, href }], images: [loc] }] from sitemap.xml. */
function parseSitemap(xml) {
  const entries = [];
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const body = m[1];
    const tag = (name) => {
      const t = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(body);
      return t ? decodeEntities(t[1].trim()) : undefined;
    };
    entries.push({
      loc: tag('loc'),
      lastmod: tag('lastmod'),
      changefreq: tag('changefreq'),
      priority: tag('priority'),
      alternates: [...body.matchAll(/<xhtml:link\b[^>]*>/g)].map((a) => parseAttrs(a[0])).filter((a) => a.rel === 'alternate').map((a) => ({ hreflang: a.hreflang, href: a.href })),
      images: [...body.matchAll(/<image:loc>([\s\S]*?)<\/image:loc>/g)].map((i) => decodeEntities(i[1].trim())),
    });
  }
  return entries;
}

/** Groups of robots.txt: [{ agents: [ua], allow: [path], disallow: [path] }] plus { sitemaps: [url] }. */
function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value);
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (key === 'sitemap') sitemaps.push(value);
    else if (current && key === 'allow') current.allow.push(value);
    else if (current && key === 'disallow') current.disallow.push(value);
  }
  return { groups, sitemaps };
}

/** Whether a robots group lets a path be crawled (longest matching rule wins; allow wins a tie; no match = allowed). */
function robotsAllows(group, path) {
  let best = { len: -1, allow: true };
  for (const [rules, allow] of [[group.allow, true], [group.disallow, false]]) {
    for (const rule of rules) {
      if (rule === '') continue;
      if (path.startsWith(rule) && (rule.length > best.len || (rule.length === best.len && allow))) best = { len: rule.length, allow };
    }
  }
  return best.allow;
}

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

/** Run an async mapper over a list with at most `limit` in flight; results keep the input order. */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * GET a path with a few retries on 5xx or a dropped connection: a Next dev
 * server compiling a route for the first time can answer slowly or reset a
 * connection under parallel load; a real defect fails every attempt.
 */
async function getWithRetry(request, path, options = {}, attempts = 3) {
  let last;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await request.get(path, { timeout: 120_000, maxRedirects: 0, ...options });
      if (res.status() < 500) return res;
      last = new Error(`${path} answered ${res.status()}`);
    } catch (error) {
      last = error;
    }
  }
  throw last;
}

module.exports = {
  absolute,
  auditDraftPage,
  auditIndexablePage,
  bareTitle,
  decodeEntities,
  getWithRetry,
  inspectHtml,
  internalLinks,
  isNoindex,
  itemListUrls,
  jsonLdBlocks,
  jsonLdProblems,
  JSON_LD_ALLOWED,
  LANG_OF,
  mapLimit,
  parseAttrs,
  parseRobots,
  parseSitemap,
  pathOf,
  robotsAllows,
  routeKind,
  squash,
  stripTags,
  visibleText,
  wishLinksWithoutNofollow,
};
