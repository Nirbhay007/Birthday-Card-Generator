const { test, expect } = require('../qa/fixtures/test');
// Every amount comes from the single price source.
const {
  FEATURE_MATRIX,
  PLANS,
  PREMIERE_ENABLED,
  SONG,
  TIERS,
  TIER_IDS,
  formatMoney,
  priceOf,
  songAddonNote,
  upgradeQuote,
} = require('../src/lib/pricing.js');

/**
 * The plan ladder on the marketing site (.revamp/pricing.md).
 * Honest pricing: no fake ratings, no "% OFF", no strike-through MRP.
 */

const LADDER_LABELS = [
  formatMoney(0, 'INR'), // ₹0
  priceOf('card_vip', 'IN').label, // ₹49
  priceOf('card_premiere', 'IN').label, // ₹99
  priceOf('group_card', 'IN').label, // ₹149
];

const HONESTY_PAGES = ['/', '/wishes/best-friend', '/ages/21', '/premium'];
const LEGAL_PAGES = ['/refund-policy', '/terms', '/privacy', '/contact'];

test.describe('pricing ladder', () => {
  test('pricing.js matches the pricing.md ladder @smoke', async () => {
    // pricing.md §2: VIP ₹49 / $1.99, Premiere ₹99 / $3.99, Group ₹149 / $4.99,
    // Love Letter Universe ₹99 / $3.99. A change here must be deliberate.
    expect(TIERS.card_vip.prices).toEqual({ IN: { minor: 4900, currency: 'INR' }, INTL: { minor: 199, currency: 'USD' } });
    expect(TIERS.card_premiere.prices).toEqual({ IN: { minor: 9900, currency: 'INR' }, INTL: { minor: 399, currency: 'USD' } });
    expect(TIERS.group_card.prices).toEqual({ IN: { minor: 14900, currency: 'INR' }, INTL: { minor: 499, currency: 'USD' } });
    expect(TIERS.universe.prices).toEqual({ IN: { minor: 9900, currency: 'INR' }, INTL: { minor: 399, currency: 'USD' } });
    expect(LADDER_LABELS).toEqual(['₹0', '₹49', '₹99', '₹149']);
  });

  test('Their song is a per-card add-on at ₹199 / $5.99 that grants no plan @smoke', async () => {
    expect(TIERS.song.prices).toEqual({ IN: { minor: 19900, currency: 'INR' }, INTL: { minor: 599, currency: 'USD' } });
    expect(TIERS.song.plan).toBeNull();
    expect(TIERS.song.grants).toBeNull();
    expect(TIERS.song.requiresPage).toBe(true);
    expect(TIER_IDS).toContain('song');
    expect(priceOf('song', 'IN').label).toBe('₹199');
    expect(priceOf('song', 'INTL').label).toBe('$5.99');
    // Not a plan: no pay-the-difference, whatever plan the card is on.
    for (const plan of ['free', 'vip', 'premiere', 'group']) {
      expect(upgradeQuote('song', plan, 'IN')).toMatchObject({ minor: 19900, included: false, isUpgrade: false });
    }
    expect(SONG).toMatchObject({ takes: 2, freeDrafts: 3, paidDrafts: 3, maxSlots: 5 });
  });

  test('plan copy: five lines per plan, openings and scenes named, "song" means Their song only @smoke', async () => {
    expect(PLANS.vip.outcomes).toEqual([
      'Opens as a pop-up card or a holo foil they tilt',
      'All 16 looks and 12 background songs, with party sounds',
      '12 photos as a dated memory lane, kept forever',
      'Your message handwritten in ink on parchment',
      'A keepsake image they can save, with no BirthdayGen promos',
    ]);
    expect(PLANS.premiere.outcomes).toEqual([
      'Opens at exactly 12:00 AM, your time, on their birthday',
      'Flies in as a paper plane from your city, or their photo turns to stardust',
      'Your voice when they open it, and a film from your photos',
      'A secret gift they scratch to reveal, and the sky the night they were born',
      'See when they open it, and their reaction if they record one',
    ]);
    expect(PLANS.group.outcomes).toContain('A live party room: friends open it together');
    expect(PLANS.group.outcomes.join(' ')).not.toContain('Hide any wish');
    for (const plan of ['vip', 'premiere', 'group']) {
      expect(PLANS[plan].outcomes, `${plan} shows five lines`).toHaveLength(5);
      // A bare "songs" in plan copy would blur the background music with the add-on.
      expect(PLANS[plan].outcomes.join(' ').replace(/background songs/g, '')).not.toMatch(/\bsongs?\b/i);
    }
  });

  test('feature matrix names openings and scenes; the song add-on stays outside it @smoke', async () => {
    const ids = FEATURE_MATRIX.map((row) => row.id);
    for (const id of ['openings', 'memoryLane', 'nightSky', 'reaction', 'party']) {
      expect(ids, `${id} row`).toContain(id);
    }
    const row = (id) => FEATURE_MATRIX.find((r) => r.id === id);
    expect(row('openings')).toMatchObject({ free: 'Gift box', premiere: 'All 5', group: 'All 5', isNew: true });
    expect(row('memoryLane')).toMatchObject({ free: false, vip: true, premiere: true });
    expect(row('nightSky')).toMatchObject({ vip: false, premiere: true });
    expect(row('reaction')).toMatchObject({ vip: false, premiere: true, group: true });
    expect(row('party')).toMatchObject({ premiere: false, group: true });
    expect(row('songs').label).toBe('Background songs');
    expect(ids).not.toContain('song');

    const inr = songAddonNote('IN');
    const intl = songAddonNote('INTL');
    expect(inr.title).toBe('Add-on: Their song');
    expect(inr.line).toContain('₹199');
    expect(intl.line).toContain('$5.99');
    expect(inr.line).toContain('AI');
  });

  test('the homepage server HTML shows every ladder price @smoke', async ({ request }) => {
    const res = await request.get('/');
    expect(res.status()).toBe(200);
    const html = await res.text();

    const start = html.indexOf('id="pricing"');
    expect(start, '#pricing is server-rendered').toBeGreaterThan(-1);
    const pricing = html.slice(start);
    for (const label of LADDER_LABELS) {
      if (!PREMIERE_ENABLED && label === priceOf('card_premiere', 'IN').label) continue;
      expect(pricing, `#pricing SSR contains ${label}`).toContain(label);
    }
  });

  for (const path of HONESTY_PAGES) {
    test(`${path} carries no fake rating, discount or strike-through MRP @smoke`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'domcontentloaded' });

      const text = await page.locator('body').innerText();
      expect(text).not.toContain('4.9/5');
      expect(text).not.toContain('75%');
      expect(text).not.toMatch(/\b\d{1,2}% OFF\b/i);
      expect(text).not.toMatch(/\bMRP\b/);
      expect(text).not.toMatch(/launch offer/i);

      const struck = await page.evaluate(() => {
        const found = [];
        for (const el of document.querySelectorAll('body *')) {
          const tag = el.tagName.toLowerCase();
          const deco = getComputedStyle(el).textDecorationLine || '';
          const own = Array.from(el.childNodes)
            .filter((n) => n.nodeType === Node.TEXT_NODE)
            .map((n) => n.textContent)
            .join('')
            .trim();
          if (['s', 'del', 'strike'].includes(tag) || (deco.includes('line-through') && own)) {
            found.push(`${tag}: ${(el.textContent || '').trim().slice(0, 40)}`);
          }
        }
        return found;
      });
      expect(struck, 'no struck-through prices').toEqual([]);
    });
  }

  test('plan cards follow the ladder order on phones and on desktop @smoke @mobile', async ({
    page,
    isMobile,
  }) => {
    test.skip(!PREMIERE_ENABLED, 'Premiere is switched off in pricing.js');
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const pricing = page.locator('#pricing');
    await pricing.scrollIntoViewIfNeeded();
    const boxes = {};
    for (const plan of ['premiere', 'vip', 'group', 'free']) {
      const card = pricing.locator(`article[data-plan="${plan}"]`);
      await expect(card, `${plan} plan card`).toHaveCount(1);
      boxes[plan] = await card.boundingBox();
      expect(boxes[plan], `${plan} plan card is laid out`).not.toBeNull();
    }

    if (isMobile) {
      // Stacked: the recommended plan first, "Or keep it free" last.
      const order = Object.entries(boxes)
        .sort((a, b) => a[1].y - b[1].y)
        .map(([plan]) => plan);
      expect(order).toEqual(['premiere', 'vip', 'group', 'free']);
    } else {
      // One row, cheapest to richest, Group as its own row below.
      const row = ['free', 'vip', 'premiere'];
      const order = [...row].sort((a, b) => boxes[a].x - boxes[b].x);
      expect(order).toEqual(row);
      for (const plan of row) {
        expect(Math.abs(boxes[plan].y - boxes.vip.y), `${plan} shares the first row`).toBeLessThan(4);
      }
      expect(boxes.group.y).toBeGreaterThan(boxes.vip.y + boxes.vip.height - 4);
    }
  });

  test('"Compare every feature" opens the matrix @smoke @mobile', async ({ page, isMobile }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    const details = page.locator('#pricing details').filter({ hasText: 'Compare every feature' });
    await expect(details).toHaveCount(1);
    await expect(details).not.toHaveAttribute('open', '');

    await details.getByText('Compare every feature').click();
    await expect(details).toHaveAttribute('open', '');

    if (isMobile) {
      // Below md the matrix is a stacked list per plan.
      await expect(details.getByRole('region', { name: 'VIP includes' })).toBeVisible();
    } else {
      await expect(details.getByRole('table', { name: /Compare what each plan includes/ })).toBeVisible();
    }
  });

  test('a pricing CTA records the plan intent and scrolls to #create @smoke @mobile', async ({
    page,
  }) => {
    test.skip(!PREMIERE_ENABLED, 'Premiere is switched off in pricing.js');
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => sessionStorage.clear());

    const cta = page.locator('#pricing').getByRole('link', { name: 'Start a Premiere card' });
    await cta.scrollIntoViewIfNeeded();
    await expect(page.locator('#create')).not.toBeInViewport();
    await cta.click();

    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('bgen-intent-plan')))
      .toBe('premiere');
    await expect(page.locator('#create')).toBeInViewport();
    // The hash link is handled in-page: no navigation, no name in the URL.
    expect(new URL(page.url()).pathname).toBe('/');

    // The free CTA clears an earlier paid intent.
    const free = page.locator('#pricing').getByRole('link', { name: 'Create a free card' });
    await free.scrollIntoViewIfNeeded();
    await free.click();
    await expect
      .poll(() => page.evaluate(() => sessionStorage.getItem('bgen-intent-plan')))
      .toBeNull();
  });

  test('legal pages are live and listed in the sitemap @smoke', async ({ request }) => {
    for (const path of LEGAL_PAGES) {
      const res = await request.get(path);
      expect(res.status(), `${path} status`).toBe(200);
      if (path === '/contact') {
        const contactHtml = await res.text();
        expect(contactHtml).toContain('nirbhaysinghbe1@gmail.com');
        expect(contactHtml).toContain('wa.me/917004191931');
      }
    }

    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    const xml = await sitemap.text();
    for (const path of LEGAL_PAGES) {
      expect(xml, `${path} in sitemap.xml`).toMatch(new RegExp(`<loc>[^<]*${path}</loc>`));
    }
  });
});
