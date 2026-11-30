const { test, expect } = require('../qa/fixtures/test');
const { PHOTO_URL } = require('../qa/helpers/api');
const { BASE_URL } = require('../qa/env');

/**
 * Phone UX guarantees for the revamp (Pixel 7 in the mobile-chrome project).
 * Phone-only behaviour is tagged @mobile-only so the desktop project skips it.
 */

function isoDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

/** Fails with the offending elements when anything is wider than the viewport. */
async function expectNoHorizontalOverflow(page, label) {
  const result = await page.evaluate(() => {
    const vw = window.innerWidth;
    const offenders = [];
    if (document.documentElement.scrollWidth > vw) {
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) {
          // Skip descendants of an element that clips horizontally.
          let clipped = false;
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const ox = getComputedStyle(p).overflowX;
            if (ox === 'hidden' || ox === 'clip' || ox === 'auto' || ox === 'scroll') {
              clipped = true;
              break;
            }
          }
          if (!clipped) {
            offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} [${Math.round(r.left)}..${Math.round(r.right)}]`);
          }
        }
        if (offenders.length >= 5) break;
      }
    }
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: vw, offenders };
  });
  expect(result.scrollWidth, `${label}: ${result.offenders.join(' | ')}`).toBeLessThanOrEqual(result.innerWidth);
}

/**
 * The focused field is really visible: the element hit-tested at its centre
 * and near its top/bottom edges is the field itself (or inside it), never a
 * sticky action bar, step strip or nav laid over it.
 */
async function focusedFieldCoverage(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return null;
    if (el.type === 'file' || el.type === 'hidden') return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const x = r.left + Math.min(r.width / 2, 40);
    const points = [r.top + r.height / 2, r.top + Math.min(6, r.height / 2), r.bottom - Math.min(6, r.height / 2)];
    const covered = [];
    for (const y of points) {
      if (y < 0 || y > window.innerHeight) {
        covered.push(`off-screen at y=${Math.round(y)}`);
        continue;
      }
      const hit = document.elementFromPoint(x, y);
      const label = el.labels && el.labels[0];
      if (!hit || !(hit === el || el.contains(hit) || (label && label.contains(hit)))) {
        const bar = hit && hit.closest('[data-sticky-action-bar], nav, header, [class*="sticky"], [class*="fixed"]');
        covered.push(`${hit ? hit.tagName.toLowerCase() : 'nothing'}${bar ? ' in ' + (bar.getAttribute('data-sticky-action-bar') !== null ? 'sticky action bar' : bar.tagName.toLowerCase()) : ''} at y=${Math.round(y)}`);
      }
    }
    return { id: el.id || el.name || el.getAttribute('aria-label') || el.tagName, covered };
  });
}

/**
 * Assert the focused field is uncovered. Polls briefly: while a React view
 * transition (the lazy generator mounting, a step change) is running, hit
 * testing lands on <html> for a few frames. A sticky bar that really covers
 * the field never clears, so it still fails.
 */
async function expectFocusedFieldUncovered(page, label) {
  let last = null;
  await expect
    .poll(async () => {
      last = await focusedFieldCoverage(page);
      return last ? last.covered : [];
    }, { timeout: 3_000, message: `focused field ${label || ''} is covered` })
    .toEqual([]);
  return last;
}

/** Tab through a step and check every focused field until `stopAt` gets focus. */
async function tabThroughStep(page, stopAt, maxTabs = 40) {
  const checked = [];
  for (let i = 0; i < maxTabs; i++) {
    await page.keyboard.press('Tab');
    const done = await stopAt.evaluate((node) => node === document.activeElement).catch(() => false);
    if (done) break;
    const coverage = await focusedFieldCoverage(page);
    if (!coverage) continue;
    checked.push(coverage.id);
    await expectFocusedFieldUncovered(page, coverage.id);
  }
  return checked;
}

async function startFresh(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
}

test.describe('mobile UX', () => {
  test('hero name goes to the generator without ever entering a URL @mobile', async ({ page }) => {
    const seen = [];
    page.on('request', (req) => seen.push(req.url()));
    page.on('framenavigated', (frame) => seen.push(frame.url()));

    await startFresh(page);

    // Above the fold on first paint.
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    const heroName = page.locator('#hero-name');
    await expect(heroName).toBeVisible();
    await expect(heroName).toBeInViewport({ ratio: 1 });

    await heroName.fill('Priya');
    await heroName.press('Enter');

    await expect(page.locator('#recipientName')).toHaveValue('Priya', { timeout: 20_000 });
    await expect(page.locator('#create')).toBeInViewport();

    // Give analytics beacons a moment, then check every URL this page touched.
    await page.waitForTimeout(800);
    expect(page.url()).not.toContain('Priya');
    expect(seen.filter((url) => /priya/i.test(url))).toEqual([]);
  });

  test('the homepage does not shift and paints its h1 as the LCP element @mobile-only', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => {
      window.__qaCls = 0;
      window.__qaLcp = null;
      try {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (!entry.hadRecentInput) window.__qaCls += entry.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const last = entries[entries.length - 1];
          window.__qaLcp = last && last.element ? { tag: last.element.tagName, id: last.element.id } : null;
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch { }
    });

    await page.goto('/', { waitUntil: 'load' });
    // The generator island loads lazily after first paint; give it time to
    // land (its skeleton reserves the space).
    await page.waitForTimeout(2_500);

    const { cls, lcp } = await page.evaluate(() => ({ cls: window.__qaCls, lcp: window.__qaLcp }));
    expect(cls, 'cumulative layout shift on / at 375px').toBeLessThan(0.05);
    expect(lcp, 'largest contentful paint element').toMatchObject({ tag: 'H1' });
  });

  test('the sticky create bar shows after the hero and hides inside #create @mobile-only', async ({ page }) => {
    await startFresh(page);

    const bar = page.getByRole('link', { name: /Plans from/ });
    // Hidden (aria-hidden + inert) at the top of the page.
    await expect(bar).toHaveCount(0);

    // Below the generator (the pricing room), the bar is offered.
    await page.locator('#pricing').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await expect(bar).toBeVisible();
    await expect(bar).toBeInViewport();

    // Inside the generator it gets out of the way.
    await page.locator('#create').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await expect(bar).toHaveCount(0);

    // And back at the hero it is hidden again.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(bar).toHaveCount(0);
  });

  test('nothing is wider than a 360px phone @mobile-only', async ({ page, cards }) => {
    const card = await cards.create({ photos: [PHOTO_URL, PHOTO_URL] });
    await page.setViewportSize({ width: 360, height: 740 });

    for (const path of ['/', '/premium', '/wishes/best-friend', '/ages/21', '/anniversary', '/refund-policy', `/b/${card.id}`]) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(300);
      await expectNoHorizontalOverflow(page, path);
    }

    // The opened card too (gallery, candles, footer).
    await page
      .getByRole('button', { name: `Open birthday surprise for ${card.payload.recipientName}` })
      .click();
    await expect(page.getByRole('heading', { name: 'Happy Birthday', exact: true })).toBeVisible();
    await page.waitForTimeout(300);
    await expectNoHorizontalOverflow(page, `/b/${card.id} (opened)`);
  });

  test('the sticky action bar never covers the focused field @mobile-only', async ({ page }) => {
    await startFresh(page);
    await page.locator('#create').evaluate((el) => el.scrollIntoView({ block: 'start' }));

    // Step 1: name, relationship, date, age, sender.
    await page.locator('#recipientName').focus();
    await expectFocusedFieldUncovered(page, 'recipientName');
    await page.locator('#recipientName').fill('QA Phone');
    const continue1 = page.getByRole('button', { name: /^Continue/ });
    const step1 = await tabThroughStep(page, continue1);
    expect(step1).toEqual(expect.arrayContaining(['birthdayDate', 'age', 'senderName']));
    await page.locator('#birthdayDate').fill(isoDate(6));
    await continue1.click();

    // Step 2: the message and its tools.
    await expect(page.locator('#message')).toBeVisible();
    await page.locator('#message').focus();
    await expectFocusedFieldUncovered(page, 'message');
    const continue2 = page.getByRole('button', { name: /^Continue/ });
    await tabThroughStep(page, continue2, 60);
    await continue2.click();

    // Step 3: open the Premiere extras; the secret-gift field sits low on the page.
    await expect(page.getByText(/Add favorite photos/i)).toBeVisible();
    await page.getByRole('button', { name: /Make it a midnight surprise/ }).click();
    const gift = page.locator('input[name="secretGift"]');
    await expect(gift).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await gift.focus();
    const coverage = await expectFocusedFieldUncovered(page, 'secretGift');
    expect(coverage, 'the secret gift field took focus').not.toBeNull();
  });

  test('the post-create sheet closes with Escape and with its Close button @mobile', async ({
    page,
    cards,
  }) => {
    const card = await cards.create();
    await page.addInitScript(
      ({ id, token }) => {
        localStorage.setItem(`bgen_owner_${id}`, '1');
        localStorage.setItem(`bgen_edit_token_${id}`, token);
      },
      { id: card.id, token: card.editToken }
    );

    await page.goto(`/b/${card.id}?created=1`, { waitUntil: 'domcontentloaded' });
    const dialog = page.getByRole('dialog', { name: /Surprise is Ready/i });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // Dismissing never navigates away from the card.
    expect(new URL(page.url()).pathname).toBe(`/b/${card.id}`);

    await page.goto(`/b/${card.id}?created=1`, { waitUntil: 'domcontentloaded' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
  });

  test('the card gate is server-rendered and stays silent until the tap @mobile', async ({
    page,
    browser,
    request,
    cards,
  }) => {
    const card = await cards.create({ music: 'classic', photos: [PHOTO_URL] });
    const name = card.payload.recipientName;

    // 1. The server HTML already holds the gift gate (first paint, no JS).
    const html = await (await request.get(`/b/${card.id}`)).text();
    expect(html).toContain('bgc-gate');
    expect(html).toContain(`aria-label="A birthday surprise for ${name}"`);

    const noJs = await browser.newContext({ baseURL: BASE_URL, javaScriptEnabled: false });
    try {
      const staticPage = await noJs.newPage();
      await staticPage.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
      await expect(staticPage.getByRole('region', { name: `A birthday surprise for ${name}` })).toBeVisible();
      await expect(staticPage.getByRole('heading', { name })).toBeVisible();
    } finally {
      await noJs.close();
    }

    // 2. A recipient: no audio is requested before the gift is tapped, and
    //    the card is never re-fetched from the API.
    const audio = [];
    const cardApi = [];
    page.on('request', (req) => {
      const url = req.url();
      if (
        req.resourceType() === 'media' ||
        /\.(mp3|m4a|aac|ogg|oga|wav|webm)(\?|$)/i.test(url) ||
        /[?&]key=(voice|music)\//.test(decodeURIComponent(url))
      ) {
        audio.push(url);
      }
      if (new RegExp(`/api/birthday/${card.id}(\\?|$)`).test(url)) cardApi.push(`${req.method()} ${url}`);
    });

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    const gift = page.getByRole('button', { name: `Open birthday surprise for ${name}` });
    await expect(gift).toBeVisible();
    await page.waitForTimeout(1500);
    expect(audio, 'no audio before the gift tap').toEqual([]);

    await gift.click();
    await expect(page.getByRole('heading', { name: 'Happy Birthday', exact: true })).toBeVisible();

    // The whole recipient visit (open, candles, love) makes no card fetch.
    await page
      .getByRole('button', { name: 'Enable microphone to blow out virtual birthday candles' })
      .click();
    await page
      .getByRole('button', { name: /Or tap here to blow them out/ })
      .dispatchEvent('click', {}, { timeout: 5_000 })
      .catch(() => {});
    await expect(page.getByText(/Yay! Wish made!/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Send love to this birthday page' }).click();
    await page.waitForTimeout(800);
    expect(cardApi, 'recipient views never fetch /api/birthday/<id>').toEqual([]);
  });
});

