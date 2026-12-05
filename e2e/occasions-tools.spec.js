/**
 * Occasions, the Hindi and Hinglish hand-off, and the two free tools, as a
 * visitor uses them, plus the card API fields they rely on.
 *
 *   - /occasions and the home page's "Celebrating something else?" list only
 *     live hubs, and the tracked clicks carry an occasion id and nothing else;
 *   - a Christmas hub makes a Christmas card (occasion, free Christmas look, the
 *     date worked out, no "turning" age) and the recipient gets a Christmas
 *     surprise, not a birthday one;
 *   - a Hindi hub's wish becomes a card in Hindi (source, cardLang, heading);
 *   - the age calculator and birthday countdown give the right answers on a
 *     fixed date, keep every date on the device and hand the card maker what
 *     they worked out;
 *   - POST /api/birthday stores occasion, cardLang and source only when valid,
 *     and a card's share preview says what the card really is.
 *
 * The tools run on a fixed clock (5 December 2026, 10:00 in India) so the
 * answers can be written down: 15 Jun 1997 is 29 years, 5 months, 20 days old.
 */
const { test, expect } = require('../qa/fixtures/test');
const { BASE_URL } = require('../qa/env');
const O = require('../src/lib/occasions.js');
const { OCCASION_ENTRIES } = require('../src/content/occasions/index.js');
const { isLive } = require('../src/content/schema.js');
const { occasionPath } = require('../src/lib/i18n/locales.js');
const seo = require('../qa/helpers/seo');
const { waitForHydration } = require('../qa/helpers/ui');

const ORIGIN = new URL(BASE_URL).origin;
const NOW = new Date('2026-12-05T10:00:00+05:30');
const grouped = (n) => n.toLocaleString('en-IN');

const LIVE_OCCASIONS = OCCASION_ENTRIES.en.filter(isLive).map((e) => e.slug);

function isoDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

/** The analytics events the page posts, as they are sent: [{ event, path, label, ... }]. */
function captureEvents(page) {
  const events = [];
  page.on('request', (req) => {
    if (req.method() !== 'POST' || !req.url().includes('/api/support/track')) return;
    try {
      events.push(JSON.parse(req.postData() || '{}'));
    } catch {
      // not JSON: ignore
    }
  });
  return events;
}

/** Pick values in a day/month/year fieldset (year first, so 29 February is offered). */
async function pickDate(group, { day, month, year }) {
  if (year !== undefined) await group.getByLabel('Year').selectOption(String(year));
  if (month !== undefined) await group.getByLabel('Month').selectOption(String(month));
  if (day !== undefined) await group.getByLabel('Day').selectOption(String(day));
}

// ---------------------------------------------------------------------------
// Occasions
// ---------------------------------------------------------------------------

test.describe('occasions index and the home page list', () => {
  test('/occasions lists the live occasions and no draft @smoke', async ({ page, request }) => {
    test.skip(!LIVE_OCCASIONS.length, 'no live occasion hubs');
    await page.goto('/occasions', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1, name: 'Wishes for Festivals and Special Occasions' })).toBeVisible();
    await expect(page.locator('main').getByText(new RegExp(`^${LIVE_OCCASIONS.length} ${LIVE_OCCASIONS.length === 1 ? 'occasion' : 'occasions'}$`))).toBeVisible();

    const hrefs = await page.locator('main a[href]').evaluateAll((links) => links.map((a) => new URL(a.href).pathname));
    for (const slug of LIVE_OCCASIONS) expect(hrefs, `no link to ${occasionPath('en', slug)}`).toContain(occasionPath('en', slug));
    const draftOccasions = O.OCCASION_IDS.filter((id) => !LIVE_OCCASIONS.includes(id));
    for (const id of draftOccasions) expect(hrefs, `${id} is a draft and must not be linked`).not.toContain(occasionPath('en', id));

    // Each live card leads to a page that exists and may be indexed.
    for (const slug of LIVE_OCCASIONS) {
      const res = await seo.getWithRetry(request, occasionPath('en', slug));
      expect(res.status(), slug).toBe(200);
      expect(seo.isNoindex(seo.inspectHtml(await res.text())), `${slug} is noindex`).toBe(false);
    }
  });

  test('the site nav leads to /occasions and says so in an event', async ({ page }) => {
    const events = captureEvents(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const link = page.locator('header a[href="/occasions"]').first();
    await expect(link).toHaveText(/Occasions/);
    await link.click();
    await page.waitForURL((url) => url.pathname === '/occasions');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Occasions');
    await expect.poll(() => events.some((e) => e.event === 'occasion_switch_open' && e.label === 'nav')).toBe(true);
  });

  test('"Celebrating something else?" links only live hubs, and tracks the open and the pick @critical', async ({ page }) => {
    test.skip(!LIVE_OCCASIONS.length, 'no live occasion hubs');
    const events = captureEvents(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const block = page.locator('[data-occasion-switcher]');
    await expect(block).toBeAttached();
    const ids = await block.locator('a[data-occasion]').evaluateAll((links) => links.map((a) => a.dataset.occasion));
    expect([...new Set(ids)].sort(), 'the list names exactly the live occasions').toEqual([...LIVE_OCCASIONS].sort());
    const hrefs = await block.locator('a[data-occasion]').evaluateAll((links) => links.map((a) => [a.dataset.occasion, new URL(a.href).pathname]));
    for (const [id, href] of hrefs) expect(href, id).toBe(occasionPath('en', id));

    await block.getByText('Celebrating something else?').click();
    await expect.poll(() => events.filter((e) => e.event === 'occasion_switch_open').length).toBe(1);
    expect(events.find((e) => e.event === 'occasion_switch_open').label).toBe('home');

    const link = block.locator('details a[data-occasion]').first();
    const id = await link.getAttribute('data-occasion');
    await link.click();
    await page.waitForURL((url) => url.pathname === occasionPath('en', id));
    await expect.poll(() => events.filter((e) => e.event === 'occasion_pick').length).toBe(1);
    expect(events.find((e) => e.event === 'occasion_pick').label).toBe(id);
    // An event names an occasion and nothing about the visitor.
    for (const e of events.filter((x) => /^occasion_/.test(x.event))) {
      expect(Object.keys(e).sort()).toEqual(expect.arrayContaining(['event', 'label', 'path']));
      expect(Object.keys(e).filter((k) => !['event', 'label', 'path', 'sessionId'].includes(k))).toEqual([]);
    }
  });
});

test.describe('an occasion hub makes an occasion card', () => {
  test('Christmas: the card maker opens on Christmas, and the recipient gets a Christmas surprise @critical', async ({ page, cards }) => {
    const suffix = Date.now().toString(36);
    const recipient = `QA Noel ${suffix}`;
    const message = `QA Christmas message ${suffix}: the whole house is lit up for you.`;
    const next = O.nextOccurrence('christmas');

    await page.goto('/occasions/christmas', { waitUntil: 'domcontentloaded' });
    await page.getByRole('link', { name: 'Make a free Christmas card' }).first().click();
    await page.waitForURL((url) => url.pathname === '/' && url.hash === '#create');

    // The hub hands over the occasion, its date and its own look; no "turning" age is asked.
    await expect(page.locator('#occasion')).toHaveValue('christmas');
    await expect(page.locator('#birthdayDate')).toHaveValue(next.date);
    await expect(page.locator('#age')).toHaveCount(0);

    await page.locator('#recipientName').fill(recipient);
    await page.locator('#senderName').fill('QA Santa');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.locator('#message')).toBeVisible();
    await page.locator('#message').fill(message);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.waitForTimeout(950);
    await page.getByRole('button', { name: /Generate Free Birthday Page/ }).click();

    await page.waitForURL(/\/b\/[a-z0-9]+\?created=1/, { timeout: 45_000 });
    const id = new URL(page.url()).pathname.split('/').pop();
    cards.track(id);

    const card = await cards.get(id);
    expect(card.recipientName).toBe(recipient);
    expect(card.occasion).toBe('christmas');
    expect(card.theme).toBe('christmas');
    expect(card.cardLang).toBeNull();

    // As the recipient (no edit token in this browser): a Christmas surprise.
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto(`/b/${id}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: `Open birthday surprise for ${recipient}` })).toHaveCount(0);
    await page.getByRole('button', { name: `Open Christmas surprise for ${recipient}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Merry Christmas', exact: true })).toBeVisible();
    await expect(page.getByText(message)).toBeVisible();
    // No candles on a Christmas card: one tap to light the tree instead.
    await expect(page.getByRole('button', { name: /blow out/i })).toHaveCount(0);
    await page.getByRole('button', { name: /Tap to light the tree/ }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Merry Christmas!' })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Hindi and Hinglish
// ---------------------------------------------------------------------------

test.describe('a Hindi or Hinglish wish becomes a card', () => {
  async function makeCardFromWish(page, cards, { path, source, recipient }) {
    await page.goto(path, { waitUntil: 'domcontentloaded' });
    const wish = (await page.locator('article[data-wish] [data-wish-text]').first().innerText()).replace(/\s+/g, ' ').trim();
    await page.locator('a[data-wish-use]').first().click();
    await page.waitForURL((url) => url.pathname === '/' && url.searchParams.get('from') === source);
    expect(page.url(), 'the source travels in the address, URL-encoded').toContain(`from=${encodeURIComponent(source)}`);

    // The hub's relationship is picked for them.
    await expect(
      page.getByRole('radiogroup', { name: 'Relationship' }).getByRole('radio', { name: 'Sister', exact: true }),
    ).toHaveAttribute('aria-checked', 'true');

    await page.locator('#recipientName').fill(recipient);
    await page.locator('#birthdayDate').fill(isoDate(5));
    await page.locator('#senderName').fill('QA Bhai');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.locator('#message')).toBeVisible();
    const message = await page.locator('#message').inputValue();
    expect(message.replace(/\s+/g, ' ').trim()).toBe(wish);
    await page.getByRole('button', { name: /^Continue/ }).click();
    await page.waitForTimeout(950);
    await page.getByRole('button', { name: /Generate Free Birthday Page/ }).click();

    await page.waitForURL(/\/b\/[a-z0-9]+\?created=1/, { timeout: 45_000 });
    const id = new URL(page.url()).pathname.split('/').pop();
    cards.track(id);
    return { id, message, card: await cards.get(id) };
  }

  async function openAsRecipient(page, id, recipient, heading) {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.goto(`/b/${id}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: `Open birthday surprise for ${recipient}` }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible();
  }

  test('/hi/wishes/sister: a Hindi message and a Hindi greeting @critical', async ({ page, cards }) => {
    const recipient = `QA Behna ${Date.now().toString(36)}`;
    const { id, message, card } = await makeCardFromWish(page, cards, { path: '/hi/wishes/sister', source: 'hi/wishes/sister', recipient });
    expect(message).toMatch(/\p{Script=Devanagari}/u);
    expect(card.message).toBe(message);
    expect(card.source).toBe('hi/wishes/sister');
    expect(card.cardLang).toBe('hi');
    expect(card.occasion).toBeNull();
    expect(card.relationship).toBe('Sister');
    await openAsRecipient(page, id, recipient, 'जन्मदिन मुबारक');
    await expect(page.getByText(message)).toBeVisible();
  });

  test('/hinglish/wishes/sister: a Hinglish message, the greeting stays English @critical', async ({ page, cards }) => {
    const recipient = `QA Didi ${Date.now().toString(36)}`;
    const { id, message, card } = await makeCardFromWish(page, cards, { path: '/hinglish/wishes/sister', source: 'hinglish/wishes/sister', recipient });
    expect(message).not.toMatch(/\p{Script=Devanagari}/u);
    expect(card.message).toBe(message);
    expect(card.source).toBe('hinglish/wishes/sister');
    // Only Hindi has its own greeting; Hinglish keeps the English heading.
    expect(card.cardLang).toBeNull();
    await openAsRecipient(page, id, recipient, 'Happy Birthday');
  });
});

// ---------------------------------------------------------------------------
// Age calculator
// ---------------------------------------------------------------------------

test.describe('age calculator', () => {
  async function open(page) {
    await page.clock.setFixedTime(NOW);
    await page.goto('/tools/age-calculator', { waitUntil: 'domcontentloaded' });
    return {
      birth: page.getByRole('group', { name: 'Date of birth' }),
      result: page.getByRole('region', { name: 'Result' }),
    };
  }
  const answer = (result, label) => result.locator('dt').filter({ hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::dd[1]');

  test('15 June 1997 on 5 December 2026: age, totals, weekday, next birthday, sign, 10,000th day @critical @mobile', async ({ page }) => {
    const { birth, result } = await open(page);
    await expect(result).toContainText('Choose a day, month and year of birth');
    await pickDate(birth, { year: 1997, month: 6, day: 15 });

    await expect(result.getByText('Your age today', { exact: true })).toBeVisible();
    await expect(result.getByText('29 years, 5 months, 20 days', { exact: true })).toBeVisible();
    await expect(answer(result, 'Days lived')).toHaveText(grouped(10765));
    await expect(answer(result, 'Weeks lived')).toHaveText(grouped(1537));
    await expect(answer(result, 'Months lived')).toHaveText(grouped(353));
    await expect(answer(result, 'Hours lived')).toHaveText(grouped(258360));
    await expect(answer(result, 'Born on a')).toHaveText('Sunday');
    await expect(answer(result, 'Next birthday')).toContainText('Tuesday 15 June 2027');
    await expect(answer(result, 'Next birthday')).toContainText('in 192 days, turning 30');
    await expect(answer(result, 'Sun sign, for fun')).toContainText('Gemini');
    await expect(answer(result, '10,000th day')).toContainText('Thursday 31 October 2024');
    await expect(answer(result, '10,000th day')).toContainText('Already behind you');
  });

  test('the card link carries the age and the date to the card maker; the age link goes to /ages/30 @critical', async ({ page }) => {
    const { birth, result } = await open(page);
    await pickDate(birth, { year: 1997, month: 6, day: 15 });

    const ages = result.getByRole('link', { name: 'Wishes for the 30th birthday' });
    await expect(ages).toHaveAttribute('href', '/ages/30');

    await result.getByRole('link', { name: /Turning 30 on Tuesday\? Make their card/ }).click();
    await page.waitForURL((url) => url.pathname === '/' && url.hash === '#create');
    await expect(page.locator('#age')).toHaveValue('30');
    await expect(page.locator('#birthdayDate')).toHaveValue('2027-06-15');
    // The hand-off is in sessionStorage, never in the address.
    expect(page.url()).not.toMatch(/1997|2027|age=/);
  });

  test('29 February 2000: counted on 28 February in a common year, with the note', async ({ page }) => {
    const { birth, result } = await open(page);
    await pickDate(birth, { year: 2000, month: 2, day: 29 });
    await expect(result.getByText('26 years, 9 months, 7 days', { exact: true })).toBeVisible();
    await expect(result).toContainText('Born on 29 February: in a year without one, the birthday is counted on 28 February.');
    await expect(answer(result, 'Born on a')).toHaveText('Tuesday');
    await expect(answer(result, 'Next birthday')).toContainText('Sunday 28 February 2027');
    await expect(answer(result, 'Next birthday')).toContainText('turning 27');
  });

  test('a baby born today is "Born today"', async ({ page }) => {
    const { birth, result } = await open(page);
    await pickDate(birth, { year: 2026, month: 12, day: 5 });
    await expect(result.getByText('Born today', { exact: true })).toBeVisible();
  });

  test('a day that does not exist is not offered: February has 29 days in 2000 and 28 in 2001', async ({ page }) => {
    const { birth } = await open(page);
    await pickDate(birth, { year: 2000, month: 2, day: 29 });
    await expect(birth.getByLabel('Day')).toHaveValue('29');
    await expect(birth.getByLabel('Day').locator('option')).toHaveCount(30); // "Day" + 1..29
    // A year without a 29 February moves the chosen day to the last day of the month.
    await birth.getByLabel('Year').selectOption('2001');
    await expect(birth.getByLabel('Day')).toHaveValue('28');
    await expect(birth.getByLabel('Day').locator('option')).toHaveCount(29);
  });

  test('"Age as on a different date": 15 Aug 2001 on 1 Jul 2020 is 18 years, 10 months, 16 days', async ({ page }) => {
    const { birth, result } = await open(page);
    await pickDate(birth, { year: 2001, month: 8, day: 15 });
    await expect(result.getByText('Your age today', { exact: true })).toBeVisible();

    await page.getByLabel('Age as on a different date').check();
    const on = page.getByRole('group', { name: 'Count the age on' });
    await expect(on).toBeVisible();
    await pickDate(on, { year: 2020, month: 7, day: 1 });
    await expect(result.getByText('Age on 1 July 2020', { exact: true })).toBeVisible();
    await expect(result.getByText('18 years, 10 months, 16 days', { exact: true })).toBeVisible();

    // A date before the birth is explained, not calculated.
    await pickDate(on, { year: 2001, month: 1, day: 1 });
    await expect(result).toContainText('The date to count the age on is before the date of birth.');
    await expect(result.getByText(/years?, .* months?/)).toHaveCount(0);
  });

  test('a date of birth in the future is explained, and nothing is recorded @critical', async ({ page }) => {
    const events = captureEvents(page);
    const { birth, result } = await open(page);
    await pickDate(birth, { year: 2026, month: 12, day: 31 });
    await expect(result).toContainText('That date of birth is in the future. Check the year.');
    await expect(result.getByText('Your age today', { exact: true })).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(events.filter((e) => e.event === 'tool_result')).toEqual([]);
  });

  test('nothing the visitor enters is stored, put in the address or sent @critical', async ({ page }) => {
    const events = captureEvents(page);
    const { birth, result } = await open(page);
    const start = page.url();
    await pickDate(birth, { year: 1997, month: 6, day: 15 });
    await expect(result.getByText('29 years, 5 months, 20 days', { exact: true })).toBeVisible();
    await expect.poll(() => events.filter((e) => e.event === 'tool_result').length).toBe(1);

    // A second answer in the same visit is not a second event.
    await pickDate(birth, { year: 1990, month: 1, day: 2 });
    await expect(result.getByText('36 years, 11 months, 3 days', { exact: true })).toBeVisible();
    await page.waitForTimeout(600);
    const results = events.filter((e) => e.event === 'tool_result');
    expect(results).toHaveLength(1);
    expect(results[0].label).toBe('age');
    expect(results[0].path).toBe('/tools/age-calculator');

    // No event carries a date, an age or a name: the event, where, which tool, and the tab's random id.
    for (const e of events) {
      expect(Object.keys(e).filter((k) => !['event', 'path', 'label', 'sessionId'].includes(k)), JSON.stringify(e)).toEqual([]);
      expect(JSON.stringify({ ...e, sessionId: '' })).not.toMatch(/1997|1990|\b29\b|\b36\b/);
    }
    expect(page.url()).toBe(start);
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
    expect(stored).not.toMatch(/1997|1990/);
  });
});

// ---------------------------------------------------------------------------
// Birthday countdown
// ---------------------------------------------------------------------------

test.describe('birthday countdown', () => {
  async function open(page, hash = '') {
    await page.clock.setFixedTime(NOW);
    await page.goto(`/tools/birthday-countdown${hash}`, { waitUntil: 'domcontentloaded' });
    return {
      when: page.getByRole('group', { name: 'Their birthday' }),
      result: page.getByRole('region', { name: 'Countdown', exact: true }),
    };
  }
  // A count block: the number above its label.
  const block = (result, label) => result.locator('p').filter({ hasText: new RegExp(`^${label}$`) }).locator('xpath=preceding-sibling::p[1]');

  test('25 December, born 1990, Riya: 19 days 14 hours to go, turning 36 @critical @mobile', async ({ page }) => {
    const { when, result } = await open(page);
    await expect(result).toContainText('Choose the day and month of the birthday to start the countdown.');
    await pickDate(when, { year: 1990, month: 12, day: 25 });
    await page.locator('#countdown-name').fill('Riya');

    // What a screen reader hears, and what is on screen.
    await expect(result.getByRole('status').first()).toHaveText(/19 days until riya.s birthday, on Friday 25 December 2026\./i);
    await expect(result.getByText('Friday 25 December 2026, turning 36', { exact: true })).toBeVisible();
    await expect(block(result, 'Days')).toHaveText('19');
    await expect(block(result, 'Hours')).toHaveText('14');
    await expect(block(result, 'Minutes')).toHaveText('0');
    // Reduced motion (set for this suite): it updates once a minute and shows no seconds.
    await expect(result.getByText('Seconds', { exact: true })).toHaveCount(0);
    await expect(result.getByText('Make the card today.')).toBeVisible();
  });

  test('without a birth year it names the date and not an age; today and 29 February are handled', async ({ page }) => {
    const { when, result } = await open(page);
    await pickDate(when, { month: 3, day: 12 });
    await expect(result.getByText('Friday 12 March 2027', { exact: true })).toBeVisible();
    await expect(result.getByRole('status').first()).toHaveText(/96 days until the birthday, on Friday 12 March 2027\./);

    await pickDate(when, { month: 12, day: 5 });
    await expect(result.getByText('Today is the day.', { exact: true })).toBeVisible();
    await expect(result.getByRole('status').first()).toHaveText('The birthday is today.');

    await pickDate(when, { month: 2, day: 29 });
    await expect(result.getByText('Sunday 28 February 2027', { exact: true })).toBeVisible();
    await expect(result).toContainText('29 February birthdays are counted on 28 February in a year without one.');
  });

  test('a birth year in the future is explained', async ({ page }) => {
    const { when, result } = await open(page);
    await pickDate(when, { year: 2026, month: 12, day: 25 });
    await expect(result.getByRole('alert')).toHaveText('That birth year is in the future. Check the year, or skip it.');
  });

  test('the share link holds only the day and month: copied, not the name or the year @critical', async ({ page }) => {
    await page.addInitScript(() => {
      // Desktop Chrome has navigator.share; take the copy-link path every phone-less browser takes.
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    });
    const events = captureEvents(page);
    const { when, result } = await open(page);
    await pickDate(when, { year: 1990, month: 12, day: 25 });
    await page.locator('#countdown-name').fill('Riya');
    await result.getByRole('button', { name: 'Share the countdown link' }).click();
    await expect(result.getByRole('button', { name: 'Link copied' })).toBeVisible();
    await expect(result).toContainText('The link holds only the day and month.');

    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(`${ORIGIN}/tools/birthday-countdown#d=1225`);
    expect(copied).not.toMatch(/Riya|1990/);
    await expect.poll(() => events.filter((e) => e.event === 'tool_share').length).toBe(1);
    expect(events.find((e) => e.event === 'tool_share').label).toBe('countdown:link');
  });

  test('on a phone the share sheet gets the same link', async ({ page }) => {
    await page.addInitScript(() => {
      window.__shared = null;
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: (data) => {
          window.__shared = data;
          return Promise.resolve();
        },
      });
    });
    const { when, result } = await open(page);
    await pickDate(when, { year: 1990, month: 12, day: 25 });
    await result.getByRole('button', { name: 'Share the countdown link' }).click();
    await expect.poll(() => page.evaluate(() => window.__shared)).toEqual({ title: 'Birthday countdown', url: `${ORIGIN}/tools/birthday-countdown#d=1225` });
  });

  test('opening a shared link (#d=0312) fills the day and month, and a broken one fills nothing', async ({ page }) => {
    const { when } = await open(page, '#d=0312');
    await expect(when.getByLabel('Day')).toHaveValue('12');
    await expect(when.getByLabel('Month')).toHaveValue('3');
    await expect(when.getByLabel('Year')).toHaveValue('');

    for (const bad of ['#d=0231', '#d=1301', '#d=1200', '#d=12', '#d=abcd', '#x=0312']) {
      const fresh = await page.context().newPage();
      await fresh.clock.setFixedTime(NOW);
      await fresh.goto(`/tools/birthday-countdown${bad}`, { waitUntil: 'domcontentloaded' });
      await waitForHydration(fresh);
      await fresh.waitForTimeout(400); // the saved form and the link are read in an effect right after hydration
      const group = fresh.getByRole('group', { name: 'Their birthday' });
      await expect(group.getByLabel('Day'), bad).toHaveValue('');
      await expect(group.getByLabel('Month'), bad).toHaveValue('');
      await fresh.close();
    }
  });

  test('the name stays in this tab only: sessionStorage, never the address, storage or an event @critical', async ({ page }) => {
    const events = captureEvents(page);
    const { when, result } = await open(page);
    const start = page.url();
    await pickDate(when, { year: 1990, month: 12, day: 25 });
    await page.locator('#countdown-name').fill('Riya');
    await expect(result.getByText('Friday 25 December 2026, turning 36', { exact: true })).toBeVisible();

    const saved = await page.evaluate(() => ({ session: sessionStorage.getItem('bgen-countdown-form'), local: JSON.stringify({ ...localStorage }) }));
    expect(JSON.parse(saved.session)).toMatchObject({ name: 'Riya', day: '25', month: '12' });
    expect(saved.local).not.toMatch(/Riya/);
    expect(page.url()).toBe(start);

    // A reload in the same tab brings it back.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('#countdown-name')).toHaveValue('Riya');
    await expect(page.getByRole('group', { name: 'Their birthday' }).getByLabel('Day')).toHaveValue('25');

    await expect.poll(() => events.filter((e) => e.event === 'tool_result').length).toBeGreaterThan(0);
    for (const e of events) {
      expect(Object.keys(e).filter((k) => !['event', 'path', 'label', 'sessionId'].includes(k)), JSON.stringify(e)).toEqual([]);
      expect(JSON.stringify({ ...e, sessionId: '' })).not.toMatch(/Riya|1990/);
    }
    expect(events.find((e) => e.event === 'tool_result').label).toBe('countdown');
  });

  test('the card link carries the date, the age, the name and who they are to the card maker @critical', async ({ page }) => {
    const events = captureEvents(page);
    const { when, result } = await open(page);
    await pickDate(when, { year: 1990, month: 12, day: 25 });
    await page.locator('#countdown-name').fill('Riya');
    await page.locator('#countdown-rel').selectOption('Sister');

    await result.getByRole('link', { name: 'Make their 36th birthday card' }).click();
    await page.waitForURL((url) => url.pathname === '/' && url.hash === '#create');
    await expect(page.locator('#recipientName')).toHaveValue('Riya');
    await expect(page.locator('#birthdayDate')).toHaveValue('2026-12-25');
    await expect(page.locator('#age')).toHaveValue('36');
    await expect(
      page.getByRole('radiogroup', { name: 'Relationship' }).getByRole('radio', { name: 'Sister', exact: true }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(page.url()).not.toMatch(/Riya|1990|2026-12-25/);

    const click = events.find((e) => e.event === 'cta_click' && e.label === 'tool_create');
    expect(click, 'the click is tracked as tool_create').toBeTruthy();
    expect(JSON.stringify(click)).not.toMatch(/Riya|1990|36/);
  });
});

// ---------------------------------------------------------------------------
// The card API fields the pages above rely on
// ---------------------------------------------------------------------------

test.describe('POST /api/birthday: occasion, cardLang and source', () => {
  test('occasion is stored only when it is a real occasion other than birthday', async ({ cards }) => {
    const christmas = await cards.create({ occasion: 'christmas', theme: 'christmas' });
    const diwali = await cards.create({ occasion: 'diwali' });
    const birthday = await cards.create({ occasion: 'birthday' });
    const unknown = await cards.create({ occasion: 'not-an-occasion' });
    const shouting = await cards.create({ occasion: 'Christmas' });
    const none = await cards.create();
    const number = await cards.create({ occasion: 42 });

    expect((await cards.get(christmas.id)).occasion).toBe('christmas');
    expect((await cards.get(christmas.id)).theme).toBe('christmas');
    expect((await cards.get(diwali.id)).occasion).toBe('diwali');
    for (const card of [birthday, unknown, shouting, none, number]) expect((await cards.get(card.id)).occasion, JSON.stringify(card.payload.occasion)).toBeNull();
  });

  test('cardLang is stored for "hi" only', async ({ cards }) => {
    const hi = await cards.create({ cardLang: 'hi' });
    const english = await cards.create({ cardLang: 'en' });
    const hinglish = await cards.create({ cardLang: 'hinglish' });
    const upper = await cards.create({ cardLang: 'HI' });
    const none = await cards.create();
    expect((await cards.get(hi.id)).cardLang).toBe('hi');
    for (const card of [english, hinglish, upper, none]) expect((await cards.get(card.id)).cardLang, String(card.payload.cardLang)).toBeNull();
  });

  test('a source from our own pages is stored, lower-cased; the campaign forms keep their shape', async ({ cards }) => {
    const cases = [
      ['hi/wishes/sister', 'hi/wishes/sister'],
      ['hinglish/occasions/raksha-bandhan', 'hinglish/occasions/raksha-bandhan'],
      ['Occasions/Diwali', 'occasions/diwali'],
      ['tools/age-calculator', 'tools/age-calculator'],
      ['ages/30', 'ages/30'],
      ['utm:newsletter', 'utm:newsletter'],
    ];
    for (const [sent, stored] of cases) {
      const card = await cards.create({ source: sent });
      expect((await cards.get(card.id)).source, sent).toBe(stored);
    }
  });

  test('anything else is dropped, so one bad value never spreads into the analytics', async ({ cards }) => {
    const tooLong = `wishes/${'a'.repeat(41)}`;
    // Eight cases: a card is created for each, and one address may create ten in an hour.
    const bad = [
      'wishes/',
      'foo/wishes/mom',
      'hi/hi/wishes/mom',
      'hi/tools/age/calculator',
      'wishes/has_underscore',
      tooLong,
      'https://evil.example/wishes/mom',
      '//wishes/mom',
    ];
    for (const sent of bad) {
      const card = await cards.create({ source: sent });
      expect((await cards.get(card.id)).source, sent).toBeNull();
    }
  });

  test('the longest valid source (59 characters) is stored whole', async ({ cards }) => {
    const longest = `hinglish/occasions/${'a'.repeat(40)}`;
    expect(longest).toHaveLength(59);
    const card = await cards.create({ source: longest });
    expect((await cards.get(card.id)).source).toBe(longest);
  });
});

test.describe('the share preview says what the card is', () => {
  async function head(request, id) {
    const res = await seo.getWithRetry(request, `/b/${id}`);
    expect(res.status()).toBe(200);
    return seo.inspectHtml(await res.text());
  }
  const enc = encodeURIComponent;

  test('a birthday card keeps the preview it always had', async ({ cards, request }) => {
    const card = await cards.create({ senderName: 'QA Bot', age: 29 });
    const name = card.payload.recipientName;
    const info = await head(request, card.id);
    expect(info.ogImage).toBe(`${ORIGIN}/api/og?name=${enc(name)}&age=29&theme=elegant&sender=${enc('QA Bot')}`);
    expect(info.twitterImage).toBe(info.ogImage);
    expect(info.ogTitle).toContain(`Happy Birthday ${name}!`);
    expect(info.description).toContain('blow out the candles');
  });

  test('a Christmas card prints its own line, no age, and never mentions candles', async ({ cards, request }) => {
    const card = await cards.create({ occasion: 'christmas', theme: 'christmas', senderName: 'QA Bot', age: 29 });
    const name = card.payload.recipientName;
    const info = await head(request, card.id);
    expect(info.ogImage).toBe(`${ORIGIN}/api/og?name=${enc(name)}&theme=christmas&sender=${enc('QA Bot')}&occasion=christmas`);
    expect(info.ogImage).not.toContain('age=');
    expect(info.ogTitle).toContain(`Merry Christmas ${name}!`);
    expect(info.ogTitle).not.toMatch(/birthday/i);
    expect(info.description).toContain('A special surprise for');
    expect(info.description).not.toMatch(/candles|birthday/i);

    // The image the preview points at is real and is a PNG.
    const image = await request.get(seo.pathOf(info.ogImage));
    expect(image.status()).toBe(200);
    expect(image.headers()['content-type']).toMatch(/image\/png/);
  });

  test("a festival's own look is free on its card; on a birthday card, or another occasion's, it previews as the free look", async ({ cards, request }) => {
    const diwali = await cards.create({ occasion: 'diwali', theme: 'diwali', senderName: 'QA Bot' });
    const birthdayInDiwali = await cards.create({ theme: 'diwali', senderName: 'QA Bot', age: 29 });
    const christmasInDiwali = await cards.create({ occasion: 'christmas', theme: 'diwali', senderName: 'QA Bot' });
    const royalChristmas = await cards.create({ occasion: 'christmas', theme: 'royal', senderName: 'QA Bot' });

    const theme = async (card) => new URL((await head(request, card.id)).ogImage).searchParams.get('theme');
    expect(await theme(diwali)).toBe('diwali');
    expect(await theme(birthdayInDiwali)).toBe('fun');
    expect(await theme(christmasInDiwali)).toBe('fun');
    expect(await theme(royalChristmas)).toBe('fun');
  });
});
