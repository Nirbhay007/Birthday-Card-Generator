const { test, expect } = require('../qa/fixtures/test');
const { testGrant } = require('../qa/helpers/api');
const { BASE_URL, RAZORPAY_ENABLED } = require('../qa/env');
// Every amount comes from the single price source.
const { PREMIERE_ENABLED, priceOf, upgradeQuote } = require('../src/lib/pricing.js');

/**
 * Premiere end to end (.revamp/pricing.md §2, contracts.md §4/§13):
 * the creator sets a midnight surprise in step 3, buys Premiere in test
 * mode, the recipient sees a sealed countdown until midnight, then the gift,
 * the candles and the secret gift; the creator gets the open receipt.
 */

function isoDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

async function startFresh(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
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

/** A second browser with the same device profile as this project (no owner key). */
async function recipientContext(browser, testInfo) {
  const use = testInfo.project.use || {};
  return browser.newContext({
    baseURL: BASE_URL,
    viewport: use.viewport,
    userAgent: use.userAgent,
    deviceScaleFactor: use.deviceScaleFactor,
    isMobile: use.isMobile,
    hasTouch: use.hasTouch,
    reducedMotion: 'reduce',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    permissions: ['microphone'],
  });
}

async function waitHydrated(page) {
  await page.waitForSelector('html[data-hydrated="true"]', { timeout: 20_000 }).catch(() => {});
}

/** Record ~2s with Chromium's fake microphone, when MediaRecorder works. */
async function tryRecordVoice(page, testInfo) {
  const supported = await page.evaluate(
    () => typeof window.MediaRecorder === 'function' && !!navigator.mediaDevices?.getUserMedia
  );
  if (!supported) {
    testInfo.annotations.push({ type: 'skip-voice', description: 'MediaRecorder is unavailable in this browser.' });
    return false;
  }
  try {
    await page.getByRole('button', { name: 'Record voice note' }).click();
    const stop = page.getByRole('button', { name: 'Stop recording' });
    await expect(stop).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(2_100);
    await stop.click();
    await expect(page.getByRole('button', { name: /Play voice note/ })).toBeVisible({ timeout: 10_000 });
    return true;
  } catch (error) {
    testInfo.annotations.push({
      type: 'skip-voice',
      description: `Voice recording did not work under the fake media device: ${String(error.message || error).split('\n')[0]}`,
    });
    return false;
  }
}

test.describe('Premiere', () => {
  test.skip(!PREMIERE_ENABLED, 'Premiere is switched off in pricing.js');

  test('midnight surprise: create, buy Premiere, countdown, reveal, secret gift, open receipt @critical @mobile', async ({
    page,
    browser,
    request,
    cards,
    db,
    pageErrors,
  }, testInfo) => {
    test.setTimeout(240_000);
    const suffix = Date.now().toString(36);
    const recipient = `QA Meera ${suffix}`;
    const message = `QA Premiere message ${suffix}`;
    const secret = `QA secret ${suffix}: dinner is on me`;
    const birthday = isoDate(7);

    await startFresh(page);

    // Step 1: a future birthday makes the midnight switch available.
    await page.locator('#recipientName').fill(recipient);
    await page
      .getByRole('radiogroup', { name: 'Relationship' })
      .getByRole('radio', { name: 'Best Friend', exact: true })
      .click();
    await page.locator('#birthdayDate').fill(birthday);
    await page.locator('#senderName').fill('QA Bot');
    await page.getByRole('button', { name: /^Continue/ }).click();

    // Step 2
    await expect(page.locator('#message')).toBeVisible();
    await page.locator('#message').fill(message);
    await page.getByRole('button', { name: /^Continue/ }).click();

    // Step 3: the Premiere extras, captured free before paying.
    await expect(page.getByText(/Add favorite photos/i)).toBeVisible();
    const extrasToggle = page.getByRole('button', { name: /Make it a midnight surprise/ });
    await extrasToggle.click();
    await expect(extrasToggle).toHaveAttribute('aria-expanded', 'true');

    const midnight = page.getByRole('switch', { name: /Open at 12:00 AM/ });
    await expect(midnight).toHaveAttribute('aria-checked', 'false');
    await midnight.click();
    await expect(midnight).toHaveAttribute('aria-checked', 'true');

    await page.locator('input[name="secretGift"]').fill(secret);
    const recorded = await tryRecordVoice(page, testInfo);

    await page.waitForTimeout(950);
    await page.getByRole('button', { name: /Generate Free Birthday Page/ }).click();

    await page.waitForURL(/\/b\/[a-z0-9]+\?created=1/, { timeout: 45_000 });
    const id = new URL(page.url()).pathname.split('/').pop();
    cards.track(id);

    // Saved but not yet switched on: the card is still free.
    let row = await db.birthdayPage.findUnique({ where: { id } });
    expect(row.plan).toBeNull();
    expect(row.isVip).toBe(false);
    expect(row.secretGift).toBe(secret);
    expect(row.revealAt?.toISOString()).toBe(new Date(`${birthday}T00:00:00+05:30`).toISOString());
    if (recorded) expect(decodeURIComponent(row.voiceUrl || '')).toMatch(/voice\//);

    // The post-create sheet offers every plan with its own button.
    const dialog = page.getByRole('dialog', { name: /Surprise is Ready/i });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(recipient);
    const premiereLabel = priceOf('card_premiere', 'IN').label;
    const buyPremiere = dialog.getByRole('button', { name: new RegExp(`Upgrade to Premiere · ${premiereLabel}`) });
    await expect(buyPremiere).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Upgrade to VIP/ })).toHaveCount(1);

    // Test-mode purchase (order 503 testMode → provider:'test').
    await mockUnconfiguredCheckout(page);
    await buyPremiere.click();
    await expect(dialog.getByText('Premiere Activated Successfully!')).toBeVisible({ timeout: 30_000 });

    row = await db.birthdayPage.findUnique({ where: { id } });
    expect(row.plan).toBe('premiere');
    expect(row.isVip).toBe(true);
    expect(row.revealAt).toBeTruthy();

    // Before midnight the API is sealed for everyone but the owner.
    const editToken = await page.evaluate((cardId) => localStorage.getItem(`bgen_edit_token_${cardId}`), id);
    expect(editToken).toHaveLength(48);
    const sealedApi = await (await request.get(`/api/birthday/${id}`)).json();
    expect(sealedApi.page.sealed).toBe(true);
    expect(sealedApi.page.message).toBe('');
    expect(sealedApi.page.secretGift).toBeNull();
    expect(sealedApi.page.voiceUrl).toBeNull();
    expect(sealedApi.photos).toEqual([]);
    expect(JSON.stringify(sealedApi)).not.toContain(secret);
    const ownerApi = await (await request.get(`/api/birthday/${id}`, { headers: { 'x-edit-token': editToken } })).json();
    expect(ownerApi.page.sealed).toBe(false);
    expect(ownerApi.page.message).toBe(message);
    expect(ownerApi.page.secretGift).toBe(secret);
    if (recorded) expect(ownerApi.page.voiceUrl).toBeTruthy();

    // ── The recipient, before midnight: a sealed countdown, nothing inside.
    const rContext = await recipientContext(browser, testInfo);
    try {
      const rPage = await rContext.newPage();
      const rErrors = [];
      rPage.on('pageerror', (e) => rErrors.push(e.message));

      await rPage.goto(`/b/${id}`, { waitUntil: 'domcontentloaded' });
      await waitHydrated(rPage);
      await expect(rPage.getByRole('region', { name: `A sealed birthday surprise for ${recipient}` })).toBeVisible();
      await expect(rPage.getByText(/Opens in/).first()).toBeAttached();
      await expect(rPage.getByRole('button', { name: `Open birthday surprise for ${recipient}` })).toHaveCount(0);
      const sealedHtml = await rPage.content();
      expect(sealedHtml).not.toContain(message);
      expect(sealedHtml).not.toContain(secret);
      // Recipients never see prices or upgrade prompts.
      expect(await rPage.locator('body').innerText()).not.toMatch(/₹|\$\d|Upgrade/);
      expect((await db.birthdayPage.findUnique({ where: { id } })).firstViewedAt).toBeNull();

      // ── Midnight passes (the server clock is past revealAt).
      await db.birthdayPage.update({ where: { id }, data: { revealAt: new Date(Date.now() - 60_000) } });

      await rPage.reload({ waitUntil: 'domcontentloaded' });
      await waitHydrated(rPage);
      const gift = rPage.getByRole('button', { name: `Open birthday surprise for ${recipient}` });
      await expect(gift).toBeVisible();
      await gift.click();
      await expect(rPage.getByRole('heading', { name: 'Happy Birthday', exact: true })).toBeVisible();
      await expect(rPage.getByText(message)).toBeVisible();

      // Candles, then the secret gift.
      await rPage
        .getByRole('button', { name: 'Enable microphone to blow out virtual birthday candles' })
        .click();
      await rPage
        .getByRole('button', { name: /Or tap here to blow them out/ })
        .dispatchEvent('click', {}, { timeout: 5_000 })
        .catch(() => {});
      await expect(rPage.getByText(/Yay! Wish made!/)).toBeVisible({ timeout: 30_000 });

      const secretSection = rPage.getByRole('region', { name: /one more thing/i });
      await expect(secretSection).toBeVisible({ timeout: 20_000 });
      await secretSection.getByRole('button', { name: 'Reveal your secret gift' }).click();
      await expect(secretSection.getByText(secret).first()).toBeVisible();
      await expect(secretSection.getByRole('button', { name: 'Reveal your secret gift' })).toHaveCount(0);

      expect(rErrors).toEqual([]);
    } finally {
      await rContext.close();
    }

    await expect
      .poll(async () => {
        const r = await db.birthdayPage.findUnique({ where: { id } });
        return !!r.firstViewedAt && !!r.candleBlownAt;
      }, { timeout: 15_000 })
      .toBe(true);

    // ── The creator gets the open receipt.
    await page.goto(`/b/${id}`, { waitUntil: 'domcontentloaded' });
    const notice = page.getByRole('region', { name: 'Creator view notice' });
    await expect(notice).toBeVisible();
    await expect(notice.getByText(/^Opened \S/)).toBeVisible({ timeout: 20_000 });
    await expect(notice.getByText(/Candles blown/)).toBeVisible();

    expect(pageErrors).toEqual([]);
  });

  test('upgrades charge only the difference and never re-sell an included plan @critical @mobile', async ({
    page,
    request,
    cards,
    ip,
  }) => {
    const diff = upgradeQuote('card_premiere', 'vip', 'IN');
    expect(diff.isUpgrade).toBe(true);
    expect(diff.label).toBe('₹50');

    // A VIP card offers Premiere for the difference.
    const vipCard = await cards.create();
    await testGrant(request, ip, vipCard.id, 'card_vip');
    await page.addInitScript(
      ({ id, token }) => {
        localStorage.setItem(`bgen_owner_${id}`, '1');
        localStorage.setItem(`bgen_edit_token_${id}`, token);
      },
      { id: vipCard.id, token: vipCard.editToken }
    );
    await page.goto(`/b/${vipCard.id}?created=1`, { waitUntil: 'domcontentloaded' });
    const dialog = page.getByRole('dialog', { name: /Surprise is Ready/i });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: `Go Premiere · +${diff.label}` })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Upgrade to VIP/ })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toBeHidden();
    // The owner dock repeats the same difference price.
    await expect(page.getByRole('button', { name: new RegExp(`Go Premiere · \\+${diff.label}`) })).toBeVisible();

    // The order route refuses to sell a plan the card already includes.
    const premiereCard = await cards.create();
    await testGrant(request, ip, premiereCard.id, 'card_premiere');
    const order = await request.post('/api/premium/order', {
      headers: { 'x-forwarded-for': ip },
      data: { region: 'IN', tier: 'card_vip', pageId: premiereCard.id },
    });
    const body = await order.json();
    if (RAZORPAY_ENABLED) {
      expect(order.status()).toBe(400);
      expect(body).toMatchObject({ success: false, code: 'already_included' });
    } else {
      // Keyless QA: the missing-keys guard answers before the body is read.
      expect(order.status()).toBe(503);
      expect(body.testMode).toBe(true);
    }
  });
});
