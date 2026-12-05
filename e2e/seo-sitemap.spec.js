/**
 * What crawlers and AI assistants are told about the site: /sitemap.xml,
 * /robots.txt, /llms.txt and /llms-full.txt.
 *
 * All four are generated from the same sources as the pages themselves
 * (getAllSeoRoutes, pricing.js, the content registries), so these tests hold
 * each file to its source and to what the server really serves:
 *   - the sitemap is well-formed XML and lists exactly the live routes, each
 *     with its lastmod and hreflang set, and every URL is a 200 page whose own
 *     canonical is that URL;
 *   - robots.txt lets everything in the sitemap, the noindex drafts and the
 *     personal cards be crawled (noindex only works on a crawlable page), keeps
 *     /api/ closed except the share-preview images, and names the sitemap;
 *   - the llms files quote today's prices, link only to live pages and list
 *     every live hub; the old static copies in public/ are gone.
 */
const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { BASE_URL } = require('../qa/env');
const R = require('../src/lib/seoRoutes.js');
const { WISH_ENTRIES } = require('../src/content/wishes/index.js');
const { OCCASION_ENTRIES } = require('../src/content/occasions/index.js');
const { isLive, isStub } = require('../src/content/schema.js');
const { LANGS, occasionPath, wishPath } = require('../src/lib/i18n/locales.js');
const seo = require('../qa/helpers/seo');

const ORIGIN = new URL(BASE_URL).origin;
const ROUTES = R.getAllSeoRoutes();
const DRAFTS = R.getDraftSeoRoutes();
const LIVE_PATHS = new Set(ROUTES.map((r) => r.path));
const DRAFT_PATHS = new Set(DRAFTS.map((d) => d.path));
const STUB_PATHS = new Set();
for (const lang of LANGS) {
  for (const e of WISH_ENTRIES[lang]) if (isStub(e)) STUB_PATHS.add(wishPath(lang, e.slug));
  for (const e of OCCASION_ENTRIES[lang]) if (isStub(e)) STUB_PATHS.add(occasionPath(lang, e.slug));
}

const text = {};
/** GET a path once per worker: { status, headers, body }. */
async function fetchText(request, route) {
  if (!text[route]) {
    const res = await seo.getWithRetry(request, route);
    text[route] = { status: res.status(), headers: res.headers(), body: await res.text() };
  }
  return text[route];
}

const sitemap = async (request) => {
  const res = await fetchText(request, '/sitemap.xml');
  return { ...res, entries: seo.parseSitemap(res.body) };
};

/** '/wishes/mom' from 'http://host/wishes/mom' (a trailing slash dropped, the home page stays '/'). */
const pathFrom = (url) => {
  const u = new URL(url);
  return u.pathname.replace(/\/+$/, '') || '/';
};

test.describe('sitemap.xml', () => {
  test('is served as XML and is well-formed', async ({ request }) => {
    const { status, headers, body, entries } = await sitemap(request);
    expect(status).toBe(200);
    expect(headers['content-type']).toMatch(/xml/);
    expect(body.startsWith('<?xml')).toBe(true);
    expect(body).toMatch(/<urlset\b[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/);

    // A bare "&" (an unescaped query string in a <loc> or <image:loc>) makes the whole
    // file invalid XML, and Search Console then rejects the sitemap.
    const bare = [...body.matchAll(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi)].map((m) => body.slice(Math.max(0, m.index - 60), m.index + 30).replace(/\s+/g, ' '));
    expect(bare, 'unescaped "&" in the sitemap').toEqual([]);

    expect((body.match(/<url>/g) || []).length).toBe((body.match(/<\/url>/g) || []).length);
    expect((body.match(/<url>/g) || []).length).toBe((body.match(/<loc>/g) || []).length);
    expect(entries.length).toBeGreaterThan(40);
    expect(entries.length).toBeLessThanOrEqual(50_000);
    if (entries.some((e) => e.alternates.length)) expect(body).toMatch(/xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
    if (entries.some((e) => e.images.length)) expect(body).toMatch(/xmlns:image="http:\/\/www\.google\.com\/schemas\/sitemap-image\/1\.1"/);
  });

  test('lists exactly the live routes, once each', async ({ request }) => {
    const { entries } = await sitemap(request);
    const locs = entries.map((e) => e.loc);
    expect(new Set(locs).size, 'a URL is listed twice').toBe(locs.length);
    const expected = ROUTES.map((r) => (r.path === '/' ? `${ORIGIN}/` : `${ORIGIN}${r.path}`));
    expect([...locs].sort()).toEqual([...expected].sort());
  });

  test('every URL is clean: the site origin, a lower-case path, no query, no slash', async ({ request }) => {
    const { entries } = await sitemap(request);
    const bad = [];
    for (const { loc } of entries) {
      if (!loc.startsWith(`${ORIGIN}/`) && loc !== ORIGIN) bad.push(`${loc} is not on ${ORIGIN}`);
      const rest = loc.slice(ORIGIN.length);
      if (!/^\/[a-z0-9\-/]*$/.test(rest)) bad.push(`${loc} has an unclean path`);
      if (rest.length > 1 && rest.endsWith('/')) bad.push(`${loc} ends in a slash`);
      if (/[?#]/.test(loc)) bad.push(`${loc} has a query or hash`);
      if (/\/(?:api|b|demo|dev-kit|unsubscribe)(?:\/|$)/.test(rest)) bad.push(`${loc} is not a page to index`);
    }
    expect(bad).toEqual([]);
  });

  test('keeps drafts and placeholders out', async ({ request }) => {
    const { entries } = await sitemap(request);
    const listed = new Set(entries.map((e) => pathFrom(e.loc)));
    expect(DRAFT_PATHS.size).toBeGreaterThan(0);
    for (const draft of DRAFT_PATHS) expect(listed.has(draft), `${draft} is a draft`).toBe(false);
    for (const stub of STUB_PATHS) expect(listed.has(stub), `${stub} is a placeholder`).toBe(false);
    expect(listed.has('/wishes/hindi')).toBe(false);
  });

  test('every URL carries its content date, a change frequency and a priority', async ({ request }) => {
    const { entries } = await sitemap(request);
    const byPath = new Map(ROUTES.map((r) => [r.path, r]));
    const frequencies = new Set(['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never']);
    const latest = Date.now() + 36 * 3600 * 1000; // a page dated tomorrow in another timezone is fine
    const bad = [];
    for (const e of entries) {
      const route = byPath.get(pathFrom(e.loc));
      if (!route) continue;
      if (e.lastmod !== route.lastModified) bad.push(`${e.loc}: lastmod ${e.lastmod}, source says ${route.lastModified}`);
      if (!/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:\d{2}))?$/.test(e.lastmod || '')) bad.push(`${e.loc}: lastmod "${e.lastmod}" is not a W3C date`);
      else if (new Date(e.lastmod).getTime() > latest) bad.push(`${e.loc}: lastmod ${e.lastmod} is in the future`);
      if (!frequencies.has(e.changefreq)) bad.push(`${e.loc}: changefreq "${e.changefreq}"`);
      if (e.changefreq !== route.changeFrequency) bad.push(`${e.loc}: changefreq ${e.changefreq}, source says ${route.changeFrequency}`);
      const priority = Number(e.priority);
      if (!(priority >= 0 && priority <= 1)) bad.push(`${e.loc}: priority "${e.priority}"`);
      if (priority !== route.priority) bad.push(`${e.loc}: priority ${e.priority}, source says ${route.priority}`);
    }
    expect(bad).toEqual([]);
    // The home page leads, the legal pages trail.
    const priorityOf = (p) => Number(entries.find((e) => pathFrom(e.loc) === p)?.priority);
    const all = entries.map((e) => Number(e.priority));
    expect(priorityOf('/')).toBe(Math.max(...all));
    for (const legal of ['/privacy', '/terms', '/refund-policy', '/contact']) expect(priorityOf(legal), legal).toBe(Math.min(...all));
  });

  test('each URL with live siblings lists the same hreflang set as its page, and only listed pages', async ({ request }) => {
    const { entries } = await sitemap(request);
    const listed = new Set(entries.map((e) => e.loc));
    const bad = [];
    for (const e of entries) {
      const route = ROUTES.find((r) => r.path === pathFrom(e.loc));
      if (!route) continue;
      const expected = route.languages ? Object.entries(route.languages).map(([hreflang, p]) => `${hreflang} ${ORIGIN}${p}`).sort() : [];
      const actual = e.alternates.map((a) => `${a.hreflang} ${a.href}`).sort();
      if (JSON.stringify(actual) !== JSON.stringify(expected)) bad.push(`${e.loc}\n  expected: ${expected.join(' | ') || '(none)'}\n  actual:   ${actual.join(' | ') || '(none)'}`);
      for (const a of e.alternates) if (!listed.has(a.href)) bad.push(`${e.loc}: alternate ${a.href} is not in the sitemap`);
      if (e.alternates.length && !e.alternates.some((a) => a.href === e.loc)) bad.push(`${e.loc}: its own address is missing from its hreflang set`);
    }
    expect(bad).toEqual([]);
  });

  test('every URL answers 200, may be indexed, and names itself as its canonical', async ({ request }) => {
    test.setTimeout(420_000);
    const { entries } = await sitemap(request);
    const bad = [];
    await seo.mapLimit(entries, 3, async ({ loc }) => {
      const route = pathFrom(loc);
      const res = await fetchText(request, route);
      if (res.status !== 200) {
        bad.push(`${loc} answered ${res.status}`);
        return;
      }
      const info = seo.inspectHtml(res.body);
      if (seo.isNoindex(info)) bad.push(`${loc} is in the sitemap but noindex`);
      if (info.canonicals.length !== 1 || (info.canonicals[0] !== loc && info.canonicals[0] !== `${loc.replace(/\/$/, '')}`)) {
        bad.push(`${loc} has canonical ${JSON.stringify(info.canonicals)}`);
      }
      if ((res.headers['x-robots-tag'] || '').match(/noindex/i)) bad.push(`${loc} sends X-Robots-Tag noindex`);
    });
    expect(bad).toEqual([]);
  });

  test('the images it lists are real images', async ({ request }) => {
    const { entries } = await sitemap(request);
    const images = [...new Set(entries.flatMap((e) => e.images))];
    expect(images.length).toBeGreaterThan(0);
    const bad = [];
    for (const image of images) {
      if (!image.startsWith(`${ORIGIN}/`)) bad.push(`${image} is not on ${ORIGIN}`);
      const res = await seo.getWithRetry(request, seo.pathOf(image), { maxRedirects: 5 });
      const type = res.headers()['content-type'] || '';
      if (res.status() !== 200 || !/^image\//.test(type)) bad.push(`${image} answered ${res.status()} ${type}`);
    }
    expect(bad).toEqual([]);
  });
});

test.describe('robots.txt', () => {
  const robots = async (request) => {
    const res = await fetchText(request, '/robots.txt');
    return { ...res, ...seo.parseRobots(res.body) };
  };
  const star = (groups) => groups.find((g) => g.agents.includes('*'));

  test('is plain text and names the sitemap and the host', async ({ request }) => {
    const { status, headers, body, sitemaps } = await robots(request);
    expect(status).toBe(200);
    expect(headers['content-type']).toMatch(/text\/plain/);
    expect(sitemaps).toEqual([`${ORIGIN}/sitemap.xml`]);
    expect(body).toMatch(new RegExp(`^Host: ${ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'));
  });

  test('everyone may crawl the site, but not /api/ (except the share-preview images)', async ({ request }) => {
    const { groups } = await robots(request);
    const everyone = star(groups);
    expect(everyone, 'no User-Agent: * group').toBeTruthy();
    expect(seo.robotsAllows(everyone, '/')).toBe(true);
    expect(seo.robotsAllows(everyone, '/api/birthday')).toBe(false);
    expect(seo.robotsAllows(everyone, '/api/premium/order')).toBe(false);
    expect(seo.robotsAllows(everyone, '/api/support/track')).toBe(false);
    // WhatsApp and search engines fetch these to show a preview.
    expect(seo.robotsAllows(everyone, '/api/og')).toBe(true);
    expect(seo.robotsAllows(everyone, '/api/og?name=Riya&theme=fun')).toBe(true);
  });

  test('no group blocks a page that is in the sitemap, a draft or a personal card', async ({ request }) => {
    const { groups } = await robots(request);
    // noindex only works when the page can be crawled to read it.
    const reachable = [...ROUTES.map((r) => r.path), ...DRAFT_PATHS, '/b/abc123', '/b/abc123?preview=1', '/wishes/hindi'];
    const bad = [];
    for (const group of groups) {
      for (const p of reachable) if (!seo.robotsAllows(group, p)) bad.push(`${group.agents.slice(0, 2).join(', ')}... blocks ${p}`);
      if (!seo.robotsAllows(group, '/llms.txt') || !seo.robotsAllows(group, '/llms-full.txt')) bad.push(`${group.agents[0]} blocks the llms files`);
    }
    expect(bad).toEqual([]);
  });

  test('the AI crawlers are named, allowed the content and llms files, and kept out of /api/', async ({ request }) => {
    const { groups } = await robots(request);
    const named = (agent) => groups.find((g) => g.agents.map((a) => a.toLowerCase()).includes(agent.toLowerCase()));
    for (const agent of ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'Applebot-Extended', 'CCBot']) {
      const group = named(agent);
      expect(group, `${agent} has no group`).toBeTruthy();
      for (const p of ['/llms.txt', '/llms-full.txt', '/wishes', '/ages', '/anniversary', '/occasions', '/tools/age-calculator', '/hi', '/hinglish', '/premium', '/pass', '/teams', '/api/og']) {
        expect(seo.robotsAllows(group, p), `${agent} on ${p}`).toBe(true);
      }
      expect(seo.robotsAllows(group, '/api/birthday'), `${agent} on /api/birthday`).toBe(false);
    }
  });

  test('no group shuts out the whole site', async ({ request }) => {
    const { groups } = await robots(request);
    for (const group of groups) {
      expect(group.disallow, group.agents.join(', ')).not.toContain('/');
      expect(seo.robotsAllows(group, '/'), group.agents.join(', ')).toBe(true);
    }
  });
});

test.describe('llms.txt and llms-full.txt', () => {
  const FILES = [
    { name: 'llms.txt', path: '/llms.txt' },
    { name: 'llms-full.txt', path: '/llms-full.txt' },
  ];
  const URL_PATTERN = /https?:\/\/[^\s)>\]"'`<]+/g;
  /** Absolute URLs in a text, without the punctuation that ends a sentence. */
  const urlsIn = (body) => [...new Set([...body.matchAll(URL_PATTERN)].map((m) => m[0].replace(/[.,;:!?]+$/, '')))];

  test('the old static copies are not in public/ (the routes are the only source)', () => {
    for (const { name } of FILES) {
      expect(fs.existsSync(path.join(__dirname, '..', 'public', name)), `public/${name} would shadow the generated route`).toBe(false);
    }
  });

  for (const file of FILES) {
    test(`${file.path} is served as UTF-8 text and is cacheable`, async ({ request }) => {
      const { status, headers, body } = await fetchText(request, file.path);
      expect(status).toBe(200);
      expect(headers['content-type']).toBe('text/plain; charset=utf-8');
      expect(headers['cache-control']).toMatch(/s-maxage=\d+/);
      expect(body.startsWith('# ')).toBe(true);
      expect(body.length).toBeGreaterThan(file.name === 'llms.txt' ? 3_000 : 10_000);
      expect(body).not.toMatch(/\bundefined\b|\[object Object\]|\bNaN\b|\{[a-z]+\}/);
      expect(body).not.toContain('<script');
    });

    test(`${file.path} quotes the prices the site charges today`, async ({ request }) => {
      const P = require('../src/lib/pricing.js');
      const { body } = await fetchText(request, file.path);
      const tiers = ['card_vip', ...(P.PREMIERE_ENABLED ? ['card_premiere'] : []), 'group_card', 'universe', 'pass', ...(P.SONGS_LIVE ? ['song'] : [])];
      for (const tier of tiers) {
        for (const region of ['IN', 'INTL']) {
          const label = P.priceOf(tier, region).label;
          expect(body, `${tier} ${region} price ${label}`).toContain(label);
        }
      }
      // Every amount in the file is one of the site's own: a plan price, an upgrade
      // difference or the group split. Anything else is a stale number.
      const known = new Set(['₹0', '$0']);
      for (const tier of P.TIER_IDS) for (const region of ['IN', 'INTL']) known.add(P.priceOf(tier, region).label);
      for (const to of ['card_premiere', 'group_card']) {
        for (const from of ['vip', 'premiere']) for (const region of ['IN', 'INTL']) known.add(P.upgradeQuote(to, from, region).label);
      }
      for (const region of ['IN', 'INTL']) known.add(P.groupSplit(6, region).each);
      const found = [...new Set(body.match(/[₹$]\d[\d,]*(?:\.\d+)?/g) || [])];
      expect(found.filter((amount) => !known.has(amount)), 'amounts that match no current price').toEqual([]);
      expect(body).toContain(String(P.PASS_CARD_LIMIT));
    });

    test(`${file.path} links only to live pages on this site`, async ({ request }) => {
      const { body } = await fetchText(request, file.path);
      const allowed = new Set([...LIVE_PATHS, '/llms.txt', '/llms-full.txt']);
      const bad = [];
      for (const url of urlsIn(body)) {
        if (url === 'https://x.com/nirbhay007singh') continue; // the creator's profile
        if (!url.startsWith(`${ORIGIN}/`) && url !== ORIGIN) {
          bad.push(`${url} is not on ${ORIGIN}`);
          continue;
        }
        const p = pathFrom(url);
        if (!allowed.has(p)) bad.push(`${url} is not a live page${DRAFT_PATHS.has(p) ? ' (it is a draft)' : STUB_PATHS.has(p) ? ' (it is a placeholder)' : ''}`);
      }
      expect(bad).toEqual([]);
    });
  }

  test('llms.txt points at the full file, the tools and the pages worth knowing', async ({ request }) => {
    const { body } = await fetchText(request, '/llms.txt');
    const linked = new Set(urlsIn(body).map(pathFrom));
    const need = ['/', '/llms-full.txt', '/wishes', '/ages', '/tools/age-calculator', '/tools/birthday-countdown', '/pass', '/premium', '/teams', '/privacy', '/terms', '/refund-policy', '/contact'];
    for (const p of need) expect(linked.has(p), `llms.txt does not link ${p}`).toBe(true);
    // Live English occasion hubs and live language landings are listed, and the index with them.
    const live = OCCASION_ENTRIES.en.filter(isLive);
    if (live.length) expect(linked.has('/occasions')).toBe(true);
    for (const e of live) expect(linked.has(occasionPath('en', e.slug)), `llms.txt does not link ${occasionPath('en', e.slug)}`).toBe(true);
    for (const r of ROUTES.filter((x) => x.type === 'landing' && x.lang !== 'en')) expect(linked.has(r.path), `llms.txt does not link ${r.path}`).toBe(true);
    // And it says so honestly when there is no Hindi or Hinglish page yet.
    if (!ROUTES.some((r) => r.type === 'landing' && r.lang !== 'en')) expect(body).toMatch(/not published yet/i);
  });

  test('llms-full.txt lists every live wish collection, occasion, age and tool', async ({ request }) => {
    const { body } = await fetchText(request, '/llms-full.txt');
    const linked = new Set(urlsIn(body).map(pathFrom));
    const missing = ROUTES
      .filter((r) => (r.type === 'wishes' && r.lang === 'en') || (r.type === 'occasions' && r.lang === 'en') || r.type === 'age' || r.path.startsWith('/tools/') || r.type === 'landing')
      .map((r) => r.path)
      .filter((p) => !linked.has(p));
    expect(missing, 'live pages the full file leaves out').toEqual([]);
    for (const p of ['/wishes', '/ages', '/llms.txt', '/premium', '/teams', '/privacy', '/contact']) expect(linked.has(p), `llms-full.txt does not link ${p}`).toBe(true);
  });

  test('both files tell the same story about the plans', async ({ request }) => {
    const short = (await fetchText(request, '/llms.txt')).body;
    const full = (await fetchText(request, '/llms-full.txt')).body;
    const plans = (body) => (body.match(/^\| (?:Free|VIP|Premiere|Group card|Love Letter Universe) \|[^|]+\|[^|]+\|/gm) || []).join('\n');
    expect(plans(short)).not.toBe('');
    expect(plans(full)).toBe(plans(short));
    // Switches are honest: the song, reactions and party room appear only when they are on.
    const F = require('../src/lib/features.js');
    expect(/Their song/.test(short), 'song in llms.txt').toBe(F.SONGS_LIVE);
    expect(/Their song/.test(full), 'song in llms-full.txt').toBe(F.SONGS_LIVE);
  });
});
