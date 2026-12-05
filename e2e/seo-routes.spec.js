/**
 * SEO of every route, read the way a crawler reads it.
 *
 * The route list comes from the source of truth the sitemap itself is built
 * from (getAllSeoRoutes / getDraftSeoRoutes), so a new hub is covered the day
 * it is approved, with no edit here. Pages are fetched as plain HTML (no
 * browser, no JavaScript) and judged by qa/helpers/seo.js:
 *   - live routes: one h1, title and description in range, no unfilled {n} or
 *     {year}, self canonical, the exact hreflang set, og/twitter image, the
 *     Hindi/Hinglish language contract, JSON-LD that parses, is on the
 *     allow-list for its kind and matches what a visitor can read;
 *   - drafts: render, but noindex+nofollow, no hreflang, no JSON-LD;
 *   - stubs and unknown slugs: 404 with noindex;
 *   - /wishes/hindi: a 308 to /hi, and nothing links to the old address.
 * A few browser tests then check <html lang> after hydration and after
 * client-side navigation (the server always renders lang="en").
 */
const { test, expect } = require('../qa/fixtures/test');
const { BASE_URL } = require('../qa/env');
const R = require('../src/lib/seoRoutes.js');
const { WISH_ENTRIES } = require('../src/content/wishes/index.js');
const { OCCASION_ENTRIES } = require('../src/content/occasions/index.js');
const { isStub, wishCount } = require('../src/content/schema.js');
const { LANGS, occasionPath, wishPath } = require('../src/lib/i18n/locales.js');
const seo = require('../qa/helpers/seo');

const ORIGIN = new URL(BASE_URL).origin;
const ROUTES = R.getAllSeoRoutes();
const DRAFTS = R.getDraftSeoRoutes();
const LIVE_PATHS = new Set(ROUTES.map((r) => r.path));
const DRAFT_PATHS = new Set(DRAFTS.map((d) => d.path));

/** Hubs that exist as a placeholder only (they 404): '/wishes/kannada'. */
const STUB_PATHS = new Set();
for (const lang of LANGS) {
  for (const e of WISH_ENTRIES[lang]) if (isStub(e)) STUB_PATHS.add(wishPath(lang, e.slug));
  for (const e of OCCASION_ENTRIES[lang]) if (isStub(e)) STUB_PATHS.add(occasionPath(lang, e.slug));
}

/** Pages fetched earlier in this worker (plain data, so it outlives each test's request context). */
const cache = new Map();

async function load(request, path) {
  if (cache.has(path)) return cache.get(path);
  const res = await seo.getWithRetry(request, path);
  const html = await res.text();
  const page = { status: res.status(), headers: res.headers(), html, info: seo.inspectHtml(html) };
  cache.set(path, page);
  return page;
}

/** The registry entry behind a wishes or occasions route, or undefined. */
function entryOf(route) {
  const registry = route.type === 'wishes' ? WISH_ENTRIES : route.type === 'occasions' ? OCCASION_ENTRIES : null;
  return registry ? registry[route.lang].find((e) => e.slug === route.slug) : undefined;
}

// The kind of image URL: /api/og, or one shape per per-hub image route (wishes, occasions, tools).
function shapeOf(target) {
  const { pathname } = new URL(target, 'http://placeholder.invalid');
  if (pathname === '/api/og') return pathname;
  return pathname.replace(/^(\/(?:hi|hinglish))?\/(wishes|occasions|tools)\/[^/]+\//, '$1/$2/*/');
}

const articleCount = (html) => (html.match(/<article\b[^>]*\bdata-wish=/g) || []).length;

test.describe('live routes: head, structure and JSON-LD', () => {
  test('the route list is the set this suite expects to cover', () => {
    expect(ROUTES.length).toBeGreaterThan(40);
    expect(ROUTES.map((r) => r.path)).toEqual(expect.arrayContaining(['/', '/wishes', '/ages', '/occasions', '/tools/age-calculator', '/tools/birthday-countdown', '/anniversary']));
    // Every kind of page is exercised, so no rule set silently goes untested.
    const kinds = new Set(ROUTES.map((r) => seo.routeKind(r)));
    for (const kind of ['home', 'hub', 'occasionsIndex', 'tool', 'listing', 'static']) expect(kinds.has(kind), `no ${kind} route`).toBe(true);
  });

  for (const route of ROUTES) {
    test(`${route.path} is a complete, indexable page`, async ({ request }) => {
      const { status, headers, html, info } = await load(request, route.path);
      expect(status).toBe(200);
      expect(headers['content-type']).toMatch(/text\/html/);
      expect(headers['x-robots-tag'] || '').not.toMatch(/noindex/i);

      const kind = seo.routeKind(route);
      const problems = [
        ...seo.auditIndexablePage(info, route, { origin: ORIGIN, html, draftPaths: DRAFT_PATHS }),
        ...seo.jsonLdProblems(info, kind, { origin: ORIGIN, path: route.path, lang: route.lang, updated: route.lastModified }),
        ...seo.wishLinksWithoutNofollow(html).map((href) => `wish link without rel="nofollow": ${href.slice(0, 90)}`),
      ];

      // A hub prints every wish it counts (the count is in its title and its JSON-LD).
      const entry = entryOf(route);
      if (entry && articleCount(html) !== wishCount(entry)) {
        problems.push(`page prints ${articleCount(html)} wishes, the content has ${wishCount(entry)}`);
      }
      expect(problems, `${route.path}\n${problems.join('\n')}`).toEqual([]);
    });
  }
});

test.describe('draft hubs: render, but stay out of the index', () => {
  test('there are drafts to check, and none is also live', () => {
    expect(DRAFTS.length).toBeGreaterThan(0);
    for (const d of DRAFTS) expect(LIVE_PATHS.has(d.path), `${d.path} is both live and a draft`).toBe(false);
  });

  for (const draft of DRAFTS) {
    test(`${draft.path} is noindex, nofollow and carries no structured data`, async ({ request }) => {
      const { status, headers, info } = await load(request, draft.path);
      expect(status).toBe(200);
      expect(headers['content-type']).toMatch(/text\/html/);
      const problems = seo.auditDraftPage(info, draft, { origin: ORIGIN });
      // JSON-LD on a page nobody may index would only advertise it.
      if (info.jsonLd.length) problems.push(`draft carries JSON-LD (${info.jsonLd.map((b) => b.types.join('+')).join(', ')})`);
      expect(problems, `${draft.path}\n${problems.join('\n')}`).toEqual([]);
    });
  }
});

test.describe('across every live page', () => {
  test.setTimeout(420_000);

  async function loadAll(request) {
    await seo.mapLimit(ROUTES, 3, (route) => load(request, route.path));
    return ROUTES.map((route) => ({ route, ...cache.get(route.path) }));
  }

  test('titles and descriptions are unique', async ({ request }) => {
    const pages = await loadAll(request);
    for (const field of ['title', 'description']) {
      const seen = new Map();
      for (const { route, info } of pages) {
        const value = (info[field] || '').trim();
        if (!seen.has(value)) seen.set(value, []);
        seen.get(value).push(route.path);
      }
      const duplicates = [...seen].filter(([, paths]) => paths.length > 1).map(([value, paths]) => `${paths.join(', ')}: "${value.slice(0, 70)}"`);
      expect(duplicates, `duplicate ${field}s`).toEqual([]);
    }
  });

  test('no page links to a draft, a placeholder or the old /wishes/hindi', async ({ request }) => {
    const pages = await loadAll(request);
    const forbidden = new Set([...DRAFT_PATHS, ...STUB_PATHS, '/wishes/hindi', '/wishes/hinglish']);
    const bad = [];
    for (const { route, html } of pages) {
      for (const link of seo.internalLinks(html, ORIGIN)) if (forbidden.has(link)) bad.push(`${route.path} -> ${link}`);
    }
    expect(bad).toEqual([]);
  });

  test('every internal link resolves to a page (no 404s, no redirects)', async ({ request }) => {
    const pages = await loadAll(request);
    const targets = new Map();
    for (const { route, html } of pages) {
      for (const link of seo.internalLinks(html, ORIGIN)) {
        if (!targets.has(link)) targets.set(link, route.path);
      }
    }
    // Pages already fetched (and audited) above need no second request.
    const toCheck = [...targets.keys()].filter((link) => !LIVE_PATHS.has(link));
    const answers = await seo.mapLimit(toCheck, 3, async (link) => {
      const res = await seo.getWithRetry(request, link);
      return `${link} (linked from ${targets.get(link)}) answered ${res.status()}`;
    });
    expect(answers.filter((line) => !/ answered 200$/.test(line))).toEqual([]);
  });

  test('each index page lists exactly the live pages of its kind', async ({ request }) => {
    const kinds = [
      ['/wishes', (r) => r.type === 'wishes' && r.lang === 'en'],
      ['/ages', (r) => r.type === 'age'],
      ['/occasions', (r) => r.type === 'occasions' && r.lang === 'en'],
    ];
    for (const [path, isMember] of kinds) {
      const { info } = await load(request, path);
      const urls = seo.itemListUrls(info);
      const expected = ROUTES.filter(isMember).map((r) => `${ORIGIN}${r.path}`);
      expect(new Set(urls).size, `${path} lists a page twice`).toBe(urls.length);
      for (const url of urls) expect(LIVE_PATHS.has(url.slice(ORIGIN.length)), `${path} lists ${url}, which is not a live page`).toBe(true);
      // A hub that goes live shows up in its index with no further edit, and a draft never does.
      expect([...urls].sort(), `${path} ItemList`).toEqual([...expected].sort());
    }
  });

  test('every breadcrumb page is a live page', async ({ request }) => {
    const pages = await loadAll(request);
    const bad = [];
    for (const { route, info } of pages) {
      const crumbs = info.jsonLd.find((b) => b.ok && b.data['@type'] === 'BreadcrumbList');
      if (!crumbs) continue;
      for (const item of crumbs.data.itemListElement || []) {
        const path = String(item.item).slice(ORIGIN.length).replace(/\/+$/, '') || '/';
        // Anchors like /#create are fine; every other step must be a real, indexable page.
        if (!LIVE_PATHS.has(path)) bad.push(`${route.path}: breadcrumb "${item.name}" -> ${item.item}`);
      }
    }
    expect(bad).toEqual([]);
  });

  test('share previews are real images', async ({ request }) => {
    const pages = await loadAll(request);
    // The same image generator serves many pages: one or two samples per URL shape.
    const byShape = new Map();
    for (const { route, info } of pages) {
      if (!info.ogImage) continue;
      const target = seo.pathOf(info.ogImage);
      const shape = shapeOf(target);
      if (!byShape.has(shape)) byShape.set(shape, []);
      byShape.get(shape).push({ route: route.path, target });
    }
    const samples = [];
    for (const items of byShape.values()) samples.push(items[0], ...(items.length > 2 ? [items[items.length - 1]] : []));
    expect(samples.length).toBeGreaterThan(4);
    const bad = [];
    await seo.mapLimit(samples, 3, async ({ route, target }) => {
      const res = await seo.getWithRetry(request, target, { maxRedirects: 5 });
      const type = res.headers()['content-type'] || '';
      const body = await res.body();
      if (res.status() !== 200 || !/^image\/(png|jpeg)/.test(type) || body.length < 5_000) {
        bad.push(`${route}: ${target} answered ${res.status()} ${type} (${body.length} bytes)`);
      }
    });
    expect(bad).toEqual([]);
  });
});

test.describe('pages that must not exist', () => {
  const missing = [
    ['a placeholder hub', '/wishes/kannada'],
    ['a placeholder hub, Hindi path', '/hi/wishes/kannada'],
    ['a placeholder hub, Hinglish path', '/hinglish/wishes/kannada'],
    ['anniversary lives at /anniversary only', '/occasions/anniversary'],
    ['an unknown wish slug', '/wishes/not-a-real-collection'],
    ['wish slugs are lower-case', '/wishes/Mom'],
    ['an unknown occasion', '/occasions/not-a-real-occasion'],
    ['an unknown Hindi wish hub', '/hi/wishes/not-a-real-collection'],
    ['an unknown Hinglish occasion', '/hinglish/occasions/not-a-real-occasion'],
    ['the Hindi section has no /hi/wishes index', '/hi/wishes'],
    ['an unknown Hindi page', '/hi/not-a-page'],
    ['there is no tools index', '/tools'],
    ['an unknown tool', '/tools/not-a-tool'],
    ['an age that has no page', '/ages/7'],
    ['an unknown card', '/b/this-card-does-not-exist'],
  ];
  for (const [why, path] of missing) {
    test(`${path} is a 404 that stays out of the index (${why})`, async ({ request }) => {
      const { status, info } = await load(request, path);
      expect(status).toBe(404);
      expect(seo.isNoindex(info), `robots meta is "${info.robots}"`).toBe(true);
      expect(info.canonicals, '404 page declares a canonical').toEqual([]);
      expect(info.alternates, '404 page declares hreflang').toEqual([]);
      expect(info.jsonLd, '404 page carries JSON-LD').toEqual([]);
    });
  }
});

test.describe('redirects', () => {
  test('/wishes/hindi is a permanent redirect to /hi', async ({ request }) => {
    const res = await request.get('/wishes/hindi', { maxRedirects: 0 });
    expect(res.status()).toBe(308);
    expect(new URL(res.headers().location, ORIGIN).pathname).toBe('/hi');
    // And the redirect target is a page that exists.
    expect((await load(request, '/hi')).status).toBe(200);
  });

  test('a trailing slash redirects to the canonical address', async ({ request }) => {
    for (const path of ['/wishes/mom', '/occasions', '/tools/age-calculator']) {
      const res = await request.get(`${path}/`, { maxRedirects: 0 });
      expect(res.status(), path).toBe(308);
      expect(new URL(res.headers().location, ORIGIN).pathname, path).toBe(path);
    }
  });

  test('a query string never changes the canonical', async ({ request }) => {
    const { info } = await load(request, '/wishes/mom');
    const res = await seo.getWithRetry(request, '/wishes/mom?wish=Happy%20birthday&from=wishes%2Fmom&utm_source=x');
    expect(res.status()).toBe(200);
    const withQuery = seo.inspectHtml(await res.text());
    expect(withQuery.canonicals).toEqual(info.canonicals);
  });
});

test.describe('personal cards are never indexed', () => {
  test('/b/[id] is noindex, has a self canonical and no JSON-LD', async ({ request, cards }) => {
    const card = await cards.create();
    const res = await seo.getWithRetry(request, `/b/${card.id}`);
    expect(res.status()).toBe(200);
    const html = await res.text();
    const info = seo.inspectHtml(html);
    expect(info.robots).toMatch(/noindex/i);
    expect(info.canonicals).toEqual([`${ORIGIN}/b/${card.id}`]);
    expect(info.jsonLd).toEqual([]);
    expect(html).not.toContain('application/ld+json');
    expect(info.alternates).toEqual([]);
    // The preview image is the generated one (the name is in its URL, not in structured data).
    expect(info.ogImage).toContain('/api/og?name=');
  });
});

test.describe('html lang in the browser', () => {
  const language = (page) => page.evaluate(() => document.documentElement.lang);

  for (const [path, expected] of [
    ['/hi', 'hi'],
    ['/hinglish', 'hi-Latn'],
    ['/hi/wishes/mom', 'hi'],
    ['/hinglish/wishes/mom', 'hi-Latn'],
    ['/hi/occasions/diwali', 'hi'],
    ['/hinglish/occasions/diwali', 'hi-Latn'],
    ['/wishes/mom', 'en'],
    ['/', 'en'],
  ]) {
    test(`${path} sets <html lang> to ${expected} and marks its content`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await expect.poll(() => language(page)).toBe(expected);
      if (expected !== 'en') {
        await expect(page.locator('main').first()).toHaveAttribute('lang', expected);
        // The site chrome stays English and says so.
        await expect(page.locator('div[lang="en"]').first()).toBeAttached();
      }
    });
  }

  test('leaving the Hindi section by a link puts lang back to en, coming back sets hi again', async ({ page }) => {
    await page.goto('/hi/wishes/mom', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => language(page)).toBe('hi');

    // A client-side navigation keeps the document, so a marker survives it.
    await page.evaluate(() => {
      window.__softNav = 'kept';
    });
    await page.getByRole('link', { name: 'BirthdayGen home' }).first().click();
    await page.waitForURL((url) => url.pathname === '/');
    expect(await page.evaluate(() => window.__softNav), 'the link did a full page load, not a client-side navigation').toBe('kept');
    await expect.poll(() => language(page)).toBe('en');

    await page.goBack();
    await page.waitForURL((url) => url.pathname === '/hi/wishes/mom');
    await expect.poll(() => language(page)).toBe('hi');
  });

  test('moving between the two language sections switches lang each time', async ({ page }) => {
    await page.goto('/hi', { waitUntil: 'domcontentloaded' });
    await expect.poll(() => language(page)).toBe('hi');
    await page.evaluate(() => {
      window.__softNav = 'kept';
    });
    const hasRouter = await page.evaluate(() => typeof window.next?.router?.push === 'function');
    test.skip(!hasRouter, 'window.next.router is not exposed in this build');
    // Client-side navigation through the router (the call a <Link> makes).
    await page.evaluate(() => window.next.router.push('/hinglish'));
    await page.waitForURL((url) => url.pathname === '/hinglish');
    await expect.poll(() => language(page)).toBe('hi-Latn');
    await page.evaluate(() => window.next.router.push('/wishes/mom'));
    await page.waitForURL((url) => url.pathname === '/wishes/mom');
    await expect.poll(() => language(page)).toBe('en');
    expect(await page.evaluate(() => window.__softNav)).toBe('kept');
  });
});
