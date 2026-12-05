const fs = require('node:fs');
const { test: base, expect } = require('../qa/fixtures/test');
const {
  seedPass,
  seedPassRedemptions,
  deletePasses,
  redeemPassApi,
  testGrant,
} = require('../qa/helpers/api');
const { waitForHydration } = require('../qa/helpers/ui');
const { BASE_URL, RAZORPAY_ENABLED, uniqueSuffix } = require('../qa/env');
// Every amount and limit comes from the single price source.
const { PASS_CARD_LIMIT, PASS_DAYS, TIERS, priceOf } = require('../src/lib/pricing.js');
const { chromeIntentUrl, detectInAppBrowser } = require('../src/lib/inAppBrowser.js');
const { buildBirthdayCalendar, nextBirthday, upcomingBirthdays } = require('../src/lib/passCalendar.js');

/**
 * Birthday Pass (phase 2 money path): the tier, its key, redeeming it on a
 * card, the /pass page (buyer and holder views, calendar file), the upgrade
 * sheet's "Use my Birthday Pass", and the in-app browser rescue.
 *
 * Email is forced off in QA (qa/env.js) and the keyless test-mode branch
 * stands in for Razorpay, so nothing here moves money or sends mail. Passes
 * are seeded straight into the QA database (qa/helpers/api.js seedPass) and
 * removed after each test.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const INSTAGRAM_ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 13; SM-S908B Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 310.0.0.37.109 Android';

const test = base.extend({
  // Seeded passes and every id they touched, removed after the test even when it fails.
  passes: async ({ db }, use) => {
    const orderIds = [];
    const cardIds = [];
    // Playwright's fixture callback, not a React hook.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use({
      async seed(overrides) {
        const pass = await seedPass(db, overrides);
        orderIds.push(pass.orderId);
        return pass;
      },
      trackOrder(orderId) {
        if (orderId) orderIds.push(orderId);
        return orderId;
      },
      trackCard(cardId) {
        if (cardId) cardIds.push(cardId);
        return cardId;
      },
    });
    await deletePasses(db, orderIds, cardIds);
  },
});

function isoDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

/** Keyed QA runs still need the keyless test-mode branch for UI purchases. */
async function mockUnconfiguredCheckout(page) {
  if (!RAZORPAY_ENABLED) return;
  await page.route('**/api/premium/order', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ success: false, testMode: true, error: 'Live payments are not connected yet.' }),
    })
  );
}

/** Make this browser the card's owner (it holds the edit token) and, optionally, a pass holder. */
async function ownerInit(page, card, passKey) {
  await page.addInitScript(
    ({ id, token, key }) => {
      localStorage.setItem(`bgen_owner_${id}`, '1');
      localStorage.setItem(`bgen_edit_token_${id}`, token);
      if (key) localStorage.setItem('bgen-pass-v1', key);
    },
    { id: card.id, token: card.editToken, key: passKey || null }
  );
}

test.describe('birthday pass: the numbers, the browser check and the calendar file', () => {
  test('pricing, in-app detection and the .ics agree with their sources @smoke', async () => {
    const inr = priceOf('pass', 'IN');
    const usd = priceOf('pass', 'INTL');
    expect(inr.minor).toBe(TIERS.pass.prices.IN.minor);
    expect(inr.label.startsWith('₹')).toBe(true);
    expect(usd.currency).toBe('USD');
    expect(usd.label.startsWith('$')).toBe(true);
    expect(PASS_CARD_LIMIT).toBe(5);
    expect(PASS_DAYS).toBe(365);
    // Not a card plan: it grants nothing by itself.
    expect(TIERS.pass.plan).toBeNull();
    expect(TIERS.pass.grants).toBeNull();

    const insta = detectInAppBrowser(INSTAGRAM_ANDROID_UA);
    expect(insta).toMatchObject({ app: 'instagram', platform: 'android' });
    expect(
      detectInAppBrowser('Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36')
    ).toBeNull();
    expect(
      detectInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1')
    ).toBeNull();
    const intent = chromeIntentUrl('https://example.com/pass?key=x#top');
    expect(intent).toContain('package=com.android.chrome');
    expect(intent).toContain('S.browser_fallback_url=');
    expect(chromeIntentUrl('javascript:alert(1)')).toBeNull();

    const now = new Date(2026, 11, 5, 12, 0);
    expect(nextBirthday('1995-12-05', now)).toEqual({ date: '2026-12-05', daysAway: 0 });
    expect(nextBirthday('2000-02-29', now).date).toBe('2027-02-28');
    const cards = [
      { id: 'a'.repeat(25), recipientName: 'Riya, "R"; ok', birthdayDate: '2001-12-25' },
      { id: 'b'.repeat(25), recipientName: 'No date', birthdayDate: null },
    ];
    expect(upcomingBirthdays(cards, now).undated).toHaveLength(1);
    const ics = buildBirthdayCalendar(cards, { origin: 'https://example.com', now });
    expect((ics.match(/BEGIN:VEVENT/g) || []).length).toBe(1);
    expect(ics).toContain('UID:bday-' + 'a'.repeat(25) + '@birthdaygen');
    expect(ics).toContain('SUMMARY:Riya\\, "R"\\; ok');
    // A reminder 3 days before, at 9:00: a real alarm in the buyer's own calendar.
    expect(ics).toContain('TRIGGER:-P2DT15H');
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(buildBirthdayCalendar([cards[1]], { now })).toBe('');
  });
});

test.describe('birthday pass: key, status and redeem API', () => {
  test('status answers {valid:false} for anything that is not a live pass, never cached @critical', async ({ request, ip, passes }) => {
    const headers = { 'x-forwarded-for': ip };
    for (const key of ['', 'nope', 'pass_short', `pass_${'0'.repeat(48)}`]) {
      const res = await request.get(`/api/pass/status?key=${encodeURIComponent(key)}`, { headers });
      expect(res.status()).toBe(200);
      expect(res.headers()['cache-control']).toContain('no-store');
      expect((await res.json()).valid).toBe(false);
    }

    const live = await passes.seed();
    const ok = await request.get(`/api/pass/status?key=${live.key}`, { headers });
    const body = await ok.json();
    expect(body).toMatchObject({ valid: true, expired: false, used: 0, limit: PASS_CARD_LIMIT, remaining: PASS_CARD_LIMIT });
    expect(body.cards).toEqual([]);
    // paid today + 365 days (give or take the clock difference)
    expect(Math.abs(new Date(body.expiresAt).getTime() - (Date.now() + PASS_DAYS * DAY_MS))).toBeLessThan(5 * 60_000);

    const refunded = await passes.seed({ status: 'refunded' });
    expect((await (await request.get(`/api/pass/status?key=${refunded.key}`, { headers })).json()).valid).toBe(false);
    const unpaid = await passes.seed({ status: 'created', paidAt: null });
    expect((await (await request.get(`/api/pass/status?key=${unpaid.key}`, { headers })).json()).valid).toBe(false);

    const old = await passes.seed({ paidAt: new Date(Date.now() - (PASS_DAYS + 35) * DAY_MS) });
    expect(await (await request.get(`/api/pass/status?key=${old.key}`, { headers })).json()).toMatchObject({ valid: false, expired: true, remaining: 0 });
  });

  test('redeem raises one card to Premiere, exactly once, only for its owner @critical', async ({ request, db, cards, ip, passes }) => {
    const card = await cards.create();
    passes.trackCard(card.id);
    const pass = await passes.seed();

    const first = await redeemPassApi(request, ip, { key: pass.key, cardId: card.id, editToken: card.editToken });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ ok: true, plan: 'premiere', remaining: PASS_CARD_LIMIT - 1, already: false });
    // The card's rendered page changed: the worker purges its edge copy.
    expect(first.purge).toBe(card.id);
    const after = await cards.get(card.id);
    expect(after.plan).toBe('premiere');
    expect(after.isVip).toBe(true);

    // A retry or a double tap: success, counted once, nothing to purge.
    const again = await redeemPassApi(request, ip, { key: pass.key, cardId: card.id, editToken: card.editToken });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ ok: true, remaining: PASS_CARD_LIMIT - 1 });
    expect(again.purge).toBeNull();
    expect(await db.passRedemption.count({ where: { orderId: pass.orderId } })).toBe(1);

    const status = await (await request.get(`/api/pass/status?key=${pass.key}`, { headers: { 'x-forwarded-for': ip } })).json();
    expect(status.used).toBe(1);
    expect(status.cards).toEqual([expect.objectContaining({ id: card.id, recipientName: card.payload.recipientName })]);

    // Ownership and key checks
    const other = await cards.create();
    passes.trackCard(other.id);
    expect((await redeemPassApi(request, ip, { key: pass.key, cardId: other.id, editToken: 'wrong' })).status).toBe(403);
    expect((await redeemPassApi(request, ip, { key: pass.key, cardId: other.id })).body.error).toBe('not_owner');
    expect((await redeemPassApi(request, ip, { key: 'pass_nope', cardId: other.id, editToken: other.editToken })).body.error).toBe('pass_invalid');
    expect((await cards.get(other.id)).plan).not.toBe('premiere');
    expect(await db.passRedemption.count({ where: { orderId: pass.orderId } })).toBe(1);
  });

  test('a card that already has Premiere or Group is left alone and costs no slot @critical', async ({ request, db, cards, ip, passes }) => {
    const pass = await passes.seed();
    const premiere = await cards.create();
    const group = await cards.create();
    passes.trackCard(premiere.id);
    passes.trackCard(group.id);
    await testGrant(request, ip, premiere.id, 'card_premiere');
    await testGrant(request, ip, group.id, 'group_card');

    const a = await redeemPassApi(request, ip, { key: pass.key, cardId: premiere.id, editToken: premiere.editToken });
    expect(a.body).toMatchObject({ ok: true, already: true, remaining: PASS_CARD_LIMIT });
    expect(a.purge).toBeNull();
    const b = await redeemPassApi(request, ip, { key: pass.key, cardId: group.id, editToken: group.editToken });
    expect(b.body).toMatchObject({ ok: true, already: true, plan: 'group' });
    // The pass never lowers a card.
    expect((await cards.get(group.id)).plan).toBe('group');
    expect(await db.passRedemption.count({ where: { orderId: pass.orderId } })).toBe(0);
  });

  test('an ended, used-up or refunded pass refuses new cards and leaves them alone @critical', async ({ request, db, cards, ip, passes }) => {
    const card = await cards.create();
    passes.trackCard(card.id);

    const expired = await passes.seed({ paidAt: new Date(Date.now() - (PASS_DAYS + 5) * DAY_MS) });
    const e = await redeemPassApi(request, ip, { key: expired.key, cardId: card.id, editToken: card.editToken });
    expect(e.status).toBe(410);
    expect(e.body.error).toBe('pass_expired');

    const refunded = await passes.seed({ status: 'refunded' });
    const r = await redeemPassApi(request, ip, { key: refunded.key, cardId: card.id, editToken: card.editToken });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe('pass_invalid');

    // Used up: PASS_CARD_LIMIT other cards already on it (ids need not exist: the pass counts redemptions).
    const full = await passes.seed();
    const ids = Array.from({ length: PASS_CARD_LIMIT }, (_, i) => `qa${uniqueSuffix().replace(/[^a-z0-9]/gi, '')}${i}`.slice(0, 30));
    await seedPassRedemptions(db, full.orderId, ids);
    const f = await redeemPassApi(request, ip, { key: full.key, cardId: card.id, editToken: card.editToken });
    expect(f.status).toBe(409);
    expect(f.body.error).toBe('pass_limit');

    expect((await cards.get(card.id)).plan).not.toBe('premiere');
  });

  test('a pass key never opens a Love Letter, and a test-mode pass round-trips @critical', async ({ request, db, ip, passes }) => {
    const headers = { 'x-forwarded-for': ip };
    const pass = await passes.seed();
    const verify = await request.post('/api/premium/verify', { headers, data: { provider: 'key', key: pass.key, to: 'riya' } });
    expect((await verify.json()).success).toBe(false);

    // The keyless test branch (what the page uses until Razorpay keys exist).
    const email = `qa-pass-${uniqueSuffix()}@example.com`;
    const made = await request.post('/api/premium/verify', { headers, data: { provider: 'test', tier: 'pass', buyerContact: email } });
    const body = await made.json();
    expect(body).toMatchObject({ success: true, tier: 'pass', testMode: true, pageId: null, plan: null });
    expect(body.unlockKey).toMatch(/^pass_[0-9a-f]{48}$/);
    try {
      const status = await (await request.get(`/api/pass/status?key=${body.unlockKey}`, { headers })).json();
      expect(status).toMatchObject({ valid: true, remaining: PASS_CARD_LIMIT });
    } finally {
      await db.premiumOrder.deleteMany({ where: { unlockToken: body.unlockKey } });
    }
  });

  test('the order route charges the pass price and insists on an email @critical', async ({ request, db, ip, passes }) => {
    test.skip(!RAZORPAY_ENABLED, 'Needs Razorpay test keys: keyless, the order route answers 503 testMode before it reads the body.');
    const headers = { 'x-forwarded-for': ip };
    const post = (data) => request.post('/api/premium/order', { headers, data });

    const none = await post({ region: 'IN', tier: 'pass' });
    expect(none.status()).toBe(400);
    expect((await none.json()).code).toBe('email_required');
    const phoneOnly = await post({ region: 'IN', tier: 'pass', buyerContact: '+919999999999' });
    expect((await phoneOnly.json()).code).toBe('email_required');

    for (const [region, price] of [['IN', priceOf('pass', 'IN')], ['INTL', priceOf('pass', 'INTL')]]) {
      const res = await post({ region, tier: 'pass', buyerContact: `qa-${uniqueSuffix()}@example.com`, pageId: 'ignored-for-a-pass' });
      const body = await res.json();
      expect(res.status()).toBe(200);
      passes.trackOrder(body.orderId);
      expect(body).toMatchObject({ success: true, tier: 'pass', amount: price.minor, currency: price.currency });
      const row = await db.premiumOrder.findUnique({ where: { orderId: body.orderId } });
      expect(row).toMatchObject({ tier: 'pass', status: 'created', pageId: null, unlockToken: null });
    }
  });
});

test.describe('birthday pass: the /pass page', () => {
  test('the buyer view sells it plainly, asks for an email before paying and is indexable @smoke', async ({ page }) => {
    const price = priceOf('pass', 'IN');
    await page.goto('/pass', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1, name: /Premiere on every card you make, for a year/ })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).not.toHaveAttribute('content', /noindex/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/pass$/);

    const pay = page.getByRole('button', { name: new RegExp(`Get the Birthday Pass · ${price.label}`) });
    await expect(pay).toBeVisible();
    // The reassurance sits right under the button, and the terms are in plain words.
    await expect(page.getByText(/Secured by Razorpay · UPI in seconds/)).toBeVisible();
    await expect(page.getByText(`Up to ${PASS_CARD_LIMIT} cards, for ${PASS_DAYS} days from the day you pay.`)).toBeVisible();

    // No email: no order is created, and the field says why.
    let orderRequests = 0;
    page.on('request', (req) => {
      if (req.url().includes('/api/premium/order')) orderRequests += 1;
    });
    await pay.click();
    await expect(page.getByText(/Enter the email we should send your pass link to/)).toBeVisible();
    expect(orderRequests).toBe(0);
  });

  test('a private link is never indexed or referred; a link that is not a pass says so @smoke', async ({ page }) => {
    await page.goto(`/pass?key=pass_${'ab'.repeat(24)}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'strict-origin');
    // The server answers "not an active pass": the buyer view with a plain note.
    await expect(page.getByText(/That link is not an active Birthday Pass/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: /Get the Birthday Pass/ })).toBeVisible();
  });

  test('a test-mode purchase ends on the holder view with a private link that survives a reload @critical', async ({ page, db }) => {
    const email = `qa-pass-${uniqueSuffix()}@example.com`;
    await mockUnconfiguredCheckout(page);
    await page.goto('/pass', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    try {
      await page.getByLabel(/Email for your pass link/).fill(email);
      await page.getByRole('button', { name: /Get the Birthday Pass/ }).first().click();

      await expect(page.getByRole('heading', { level: 1, name: 'Your Birthday Pass is ready' })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('Test mode: no money moved.')).toBeVisible();
      await expect(page.getByText(`0 of ${PASS_CARD_LIMIT} cards used`)).toBeVisible();
      await expect(page).toHaveURL(/\/pass\?key=pass_[0-9a-f]{48}/);
      const key = new URL(page.url()).searchParams.get('key');
      expect(await page.evaluate(() => localStorage.getItem('bgen-pass-v1'))).toBe(key);
      await expect(page.getByRole('heading', { name: 'Your private pass link' })).toBeVisible();

      // The saved key alone brings it back, with no key in the address bar.
      await page.goto('/pass', { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { level: 1, name: 'Your Birthday Pass' })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByText(`0 of ${PASS_CARD_LIMIT} cards used`)).toBeVisible();

      const row = await db.premiumOrder.findFirst({ where: { tier: 'pass', buyerContact: { contains: email } } });
      expect(row).toMatchObject({ status: 'paid', pageId: null, provider: 'test' });
      expect(row.unlockToken).toBe(key);
    } finally {
      await db.premiumOrder.deleteMany({ where: { tier: 'pass', buyerContact: { contains: email } } });
    }
  });

  test('the holder view lists the birthdays and downloads a calendar file with reminders @critical', async ({ page, cards, db, passes }) => {
    const soon = await cards.create({ recipientName: 'Calendar Soon', birthdayDate: isoDate(10) });
    const later = await cards.create({ recipientName: 'Calendar Later', birthdayDate: isoDate(40) });
    passes.trackCard(soon.id);
    passes.trackCard(later.id);
    const pass = await passes.seed();
    await seedPassRedemptions(db, pass.orderId, [later.id, soon.id]);

    await page.goto(`/pass?key=${pass.key}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1, name: 'Your Birthday Pass' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(`2 of ${PASS_CARD_LIMIT} cards used`)).toBeVisible();
    // Soonest first, whatever order they were redeemed in.
    const names = await page.locator('section', { has: page.getByRole('heading', { name: 'Birthdays on your pass' }) }).locator('li p.font-semibold').allTextContents();
    expect(names).toEqual(['Calendar Soon', 'Calendar Later']);
    await expect(page.getByRole('link', { name: 'Open card' })).toHaveCount(2);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Add to my calendar/ }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('birthdays.ics');
    const ics = fs.readFileSync(await download.path(), 'utf8');
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect((ics.match(/BEGIN:VEVENT/g) || []).length).toBe(2);
    expect(ics).toContain(`UID:bday-${soon.id}@birthdaygen`);
    expect(ics).toContain('TRIGGER:-P2DT15H');
    expect(ics).toContain('SUMMARY:Calendar Soon\'s birthday');
  });

  test('coming from a card, one tap uses the pass on it; another phone is told to use the owner phone @critical', async ({ page, browser, cards, db, passes }) => {
    const card = await cards.create({ recipientName: 'Pass Tap' });
    passes.trackCard(card.id);
    const pass = await passes.seed();

    // Another browser: it never made the card, so it cannot prove it is the owner.
    const stranger = await browser.newContext({ baseURL: BASE_URL, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
    try {
      const strangerPage = await stranger.newPage();
      await strangerPage.goto(`/pass?key=${pass.key}&card=${card.id}`, { waitUntil: 'domcontentloaded' });
      await waitForHydration(strangerPage);
      await expect(strangerPage.getByText(/Open this on the phone where you made the card/)).toBeVisible({ timeout: 20_000 });
      await expect(strangerPage.getByRole('button', { name: /Use on/ })).toHaveCount(0);
    } finally {
      await stranger.close();
    }

    await ownerInit(page, card);
    await page.goto(`/pass?key=${pass.key}&card=${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Use it on this card' })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: "Use on Pass Tap's card" }).click();
    await expect(page.getByText("Premiere is on for Pass Tap's card.")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(`${PASS_CARD_LIMIT - 1} cards left on your pass.`)).toBeVisible();

    const after = await cards.get(card.id);
    expect(after.plan).toBe('premiere');
    expect(await db.passRedemption.count({ where: { orderId: pass.orderId, pageId: card.id } })).toBe(1);
    // The count on the page follows the pass.
    await expect(page.getByText(`1 of ${PASS_CARD_LIMIT} cards used`)).toBeVisible({ timeout: 20_000 });
  });
});

test.describe('birthday pass: the upgrade sheet', () => {
  test('a holder switches Premiere on with the pass and the celebration says it was the pass @critical', async ({ page, cards, db, passes }) => {
    const card = await cards.create();
    passes.trackCard(card.id);
    const pass = await passes.seed();
    await ownerInit(page, card, pass.key);

    await page.goto(`/b/${card.id}?created=1`, { waitUntil: 'domcontentloaded' });
    const dialog = page.getByRole('dialog', { name: /Surprise is Ready/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Use your Birthday Pass')).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByText(new RegExp(`${PASS_CARD_LIMIT} of ${PASS_CARD_LIMIT} cards left`))).toBeVisible();

    // A receipt address typed for a paid upgrade must not turn into a receipt line here.
    await dialog.getByLabel(/Email for your payment receipt/i).fill('qa-receipt@example.com');
    await dialog.getByRole('button', { name: 'Use my Birthday Pass' }).click();
    await expect(dialog.getByText('Premiere Activated Successfully!')).toBeVisible({ timeout: 30_000 });
    // No payment happened here: no receipt line, and the pass is named instead.
    await expect(dialog.getByText(`Covered by your Birthday Pass. ${PASS_CARD_LIMIT - 1} of ${PASS_CARD_LIMIT} cards left.`)).toBeVisible();
    await expect(dialog.getByText(/Your receipt is on its way/)).toHaveCount(0);

    expect((await cards.get(card.id)).plan).toBe('premiere');
    expect(await db.passRedemption.count({ where: { orderId: pass.orderId, pageId: card.id } })).toBe(1);
  });

  test('without a pass the sheet offers it quietly and points at /pass for this card @critical', async ({ page, cards, passes }) => {
    const card = await cards.create();
    passes.trackCard(card.id);
    await ownerInit(page, card);

    await page.goto(`/b/${card.id}?created=1`, { waitUntil: 'domcontentloaded' });
    const dialog = page.getByRole('dialog', { name: /Surprise is Ready/i });
    await expect(dialog).toBeVisible();
    const offer = dialog.getByRole('link', { name: 'See the Birthday Pass' });
    await expect(offer).toBeVisible({ timeout: 20_000 });
    await expect(offer).toHaveAttribute('href', `/pass?card=${card.id}`);
    // The plan buttons are untouched, and the reassurance sits by them.
    await expect(dialog.getByRole('button', { name: /Upgrade to VIP/ })).toBeVisible();
    await expect(dialog.getByText(/Secured by Razorpay/).first()).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Use my Birthday Pass' })).toHaveCount(0);
  });
});

test.describe('in-app browser rescue', () => {
  test('inside Instagram the page offers a way out, never blocks paying, and a normal browser sees nothing @critical', async ({ page, browser }) => {
    // A normal browser: no hint.
    await page.goto('/pass', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: /Get the Birthday Pass/ }).first()).toBeVisible();
    await expect(page.locator('[data-inapp-hint]')).toHaveCount(0);

    const context = await browser.newContext({
      baseURL: BASE_URL,
      userAgent: INSTAGRAM_ANDROID_UA,
      locale: 'en-IN',
      timezoneId: 'Asia/Kolkata',
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    try {
      const inApp = await context.newPage();
      const shown = inApp.waitForRequest((req) => req.url().includes('/api/support/track') && (req.postData() || '').includes('inapp_hint_shown'), { timeout: 30_000 });
      await inApp.goto('/pass', { waitUntil: 'domcontentloaded' });
      await waitForHydration(inApp);

      const hint = inApp.locator('[data-inapp-hint="instagram"]');
      await expect(hint).toBeVisible({ timeout: 20_000 });
      await shown;
      await expect(hint.getByText(/Pay in Chrome for the smoothest checkout/)).toBeVisible();
      await expect(hint.getByRole('link', { name: /Open in Chrome/ })).toHaveAttribute('href', /^intent:\/\/.*package=com\.android\.chrome/);
      await expect(hint.getByRole('button', { name: 'Copy link' })).toBeVisible();
      // Never a wall: the pay button is live while the hint is up.
      await expect(inApp.getByRole('button', { name: /Get the Birthday Pass/ }).first()).toBeEnabled();

      await hint.getByRole('button', { name: /Dismiss/ }).click();
      await expect(hint).toHaveCount(0);
      await expect(inApp.getByRole('button', { name: /Get the Birthday Pass/ }).first()).toBeEnabled();
    } finally {
      await context.close();
    }
  });
});
