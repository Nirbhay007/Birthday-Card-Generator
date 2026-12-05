const { test, expect } = require('../qa/fixtures/test');
// Every amount comes from the single price source.
const { PREMIERE_ENABLED, TIERS, formatMoney, priceOf } = require('../src/lib/pricing.js');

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
