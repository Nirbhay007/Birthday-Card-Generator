const { test, expect } = require('../qa/fixtures/test');
const { waitForHydration } = require('../qa/helpers/ui');
const { PREMIERE_ENABLED } = require('../src/lib/pricing.js');
const { configuredPartners, inPartnerWindow, partnerUrl, subIdFor } = require('../src/lib/partners.js');
const { getNudgeState } = require('../src/lib/reminderSchedule.js');

/**
 * Growth round (phase 2D/2E): demo cards, Teams, the recipient -> creator
 * loop, the open alert, the day-before nudge rules and the partner flag.
 * Email is forced off in QA (see qa/env.js), so nothing here can send mail.
 */

function isoDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

/** Open the gift and put the candles out (the same steps as card-experience.spec.js). */
async function openAndBlow(page, name) {
  await page.getByRole('button', { name: `Open birthday surprise for ${name}` }).click();
  await page
    .getByRole('button', { name: 'Enable microphone to blow out virtual birthday candles' })
    .click();
  await expect(page.getByText('Blow into your microphone!')).toBeVisible();
  // The fake mic can also auto-blow first, so a missing fallback is fine.
  await page
    .getByRole('button', { name: /Or tap here to blow them out/ })
    .dispatchEvent('click', {}, { timeout: 5_000 })
    .catch(() => {});
  await expect(page.getByText(/Yay! Wish made!/)).toBeVisible({ timeout: 30_000 });
}

test.describe('demo cards', () => {
  test('/demo/vip and /demo/premiere render, say Demo and stay out of the index @smoke', async ({ page, request }) => {
    const cases = [
      ['vip', /See a VIP birthday card \(demo\)/],
      ['premiere', /See a Premiere birthday surprise \(demo\)/],
    ];
    for (const [plan, title] of cases) {
      const res = await page.goto(`/demo/${plan}`, { waitUntil: 'domcontentloaded' });
      expect(res.status()).toBe(200);
      await expect(page).toHaveTitle(title);
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      await expect(page.getByRole('note', { name: 'Demo card' })).toBeVisible();
      // The gift gate (Premiere may open on its rehearsal countdown first).
      await expect(
        page
          .getByRole('button', { name: 'Open birthday surprise for Riya' })
          .or(page.getByRole('button', { name: /Skip the countdown/ }))
      ).toBeVisible({ timeout: 20_000 });
    }
    expect((await request.get('/demo/free')).status()).toBe(404);
    expect((await request.get('/demo/nope')).status()).toBe(404);
  });

  test('the VIP demo shows its message and never records a view @critical', async ({ page, request, ip }) => {
    await page.goto('/demo/vip', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Open birthday surprise for Riya' }).click();
    await expect(page.getByText(/late-night chai/)).toBeVisible();

    // Demo ids have no row: the react route acknowledges them and counts nothing.
    const res = await request.post('/api/birthday/demo-vip/react', {
      headers: { 'x-forwarded-for': ip },
      data: { type: 'view' },
    });
    expect(await res.json()).toEqual({ success: true, demo: true });
  });
});

test.describe('BirthdayGen for Teams', () => {
  test('the page loads and the create flow offers it for colleagues @smoke', async ({ page }) => {
    const res = await page.goto('/teams', { waitUntil: 'domcontentloaded' });
    expect(res.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('One birthday card the whole team signs');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index/);

    // Colleague / Boss in the create flow: a small "Making this for work?" link.
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    const group = page.getByRole('radiogroup', { name: 'Relationship' });
    await expect(page.getByRole('link', { name: 'Try BirthdayGen for Teams' })).toHaveCount(0);
    await group.getByRole('radio', { name: 'Mom', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Try BirthdayGen for Teams' })).toHaveCount(0);
    await group.getByRole('button', { name: /more/ }).click();
    await group.getByRole('radio', { name: 'Colleague', exact: true }).click();
    const link = page.getByRole('link', { name: 'Try BirthdayGen for Teams' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', '/teams');
  });

  test('the lead form validates, then thanks (or admits a failed send) @critical', async ({ page }) => {
    await page.goto('/teams', { waitUntil: 'domcontentloaded' });
    const form = page.getByRole('form', { name: 'Tell us about your team' });

    let posted = null;
    await page.route('**/api/teams/lead', async (route) => {
      posted = route.request().postDataJSON();
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });

    // Empty submit: field errors, no request.
    await form.getByRole('button', { name: /Send to the BirthdayGen team/ }).click();
    await expect(form.getByText('Please add your name.')).toBeVisible();
    await expect(form.getByText('Please add a valid work email.')).toBeVisible();
    await expect(form.getByText('Please choose a team size.')).toBeVisible();
    expect(posted).toBeNull();

    await form.getByLabel('Your name').fill('Asha Rao');
    await form.getByLabel('Work email').fill('asha@example.com');
    await form.getByLabel('Company').fill('Acme');
    await form.getByLabel('Team size').selectOption('11-50');
    await form.getByRole('button', { name: /Send to the BirthdayGen team/ }).click();

    await expect(page.getByRole('status').filter({ hasText: 'Thanks, Asha.' })).toBeVisible();
    expect(posted).toMatchObject({ name: 'Asha Rao', email: 'asha@example.com', teamSize: '11-50', website: '' });
  });

  test('a failed send is reported, never claimed as received @critical', async ({ page }) => {
    await page.goto('/teams', { waitUntil: 'domcontentloaded' });
    await page.route('**/api/teams/lead', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ ok: false, error: 'We could not send this just now. Please WhatsApp us instead.' }),
      })
    );
    const form = page.getByRole('form', { name: 'Tell us about your team' });
    await form.getByLabel('Your name').fill('Asha Rao');
    await form.getByLabel('Work email').fill('asha@example.com');
    await form.getByLabel('Team size').selectOption('1-10');
    await form.getByRole('button', { name: /Send to the BirthdayGen team/ }).click();
    await expect(form.getByRole('alert')).toContainText('could not send this just now');
    await expect(page.getByText('Thanks, Asha.')).toHaveCount(0);
  });

  test('POST /api/teams/lead: validation, honeypot and success @critical', async ({ request, ip }) => {
    const post = (data) => request.post('/api/teams/lead', { headers: { 'x-forwarded-for': ip }, data });
    const good = { name: 'Asha Rao', email: 'asha@example.com', company: 'Acme', teamSize: '11-50', message: 'We have 40 people.', website: '' };

    let res = await post({ ...good, name: '' });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, field: 'name' });

    res = await post({ ...good, email: 'not-an-email' });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, field: 'email' });

    res = await post({ ...good, teamSize: 'lots' });
    expect(res.status()).toBe(400);
    expect(await res.json()).toMatchObject({ ok: false, field: 'teamSize' });

    res = await request.post('/api/teams/lead', { headers: { 'x-forwarded-for': ip }, data: 'not json', failOnStatusCode: false });
    expect(res.status()).toBe(400);

    // A bot that fills the hidden field is told "ok" and nothing is sent.
    res = await post({ ...good, website: 'https://spam.example' });
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    // Email is off in QA: a valid enquiry is accepted (and only logged).
    res = await post(good);
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});

test.describe('recipient to creator loop', () => {
  test('"Make Aman a surprise back" opens the generator with Aman filled in @critical @mobile', async ({ page, cards }) => {
    const card = await cards.create({ recipientName: 'Riya', senderName: 'Aman', relationship: 'Partner', birthdayDate: isoDate(7) });
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, 'Riya');

    const makeBack = page.getByRole('link', { name: 'Make Aman a surprise back' });
    await expect(makeBack).toBeVisible();
    await expect(makeBack).toHaveAttribute('href', '/?ref=reply#create');

    // The thank-you on WhatsApp carries a BirthdayGen link tagged ref=reply (free card).
    const reply = page.getByRole('link', { name: /Reply to Aman on WhatsApp/ });
    const text = decodeURIComponent(new URL(await reply.getAttribute('href')).searchParams.get('text'));
    expect(text).toMatch(/Thank you!/);
    expect(text).toMatch(/\/\?ref=reply$/);

    await makeBack.click();
    await page.waitForURL(/\/\?ref=reply#create$/);
    await waitForHydration(page);
    // The name travels in sessionStorage, never in the URL.
    expect(page.url()).not.toContain('Aman');
    await expect(page.locator('#recipientName')).toHaveValue('Aman', { timeout: 20_000 });
    // "Partner" reads the same from both ends, so it is carried over.
    await expect(
      page.getByRole('radiogroup', { name: 'Relationship' }).getByRole('radio', { name: 'Partner', exact: true })
    ).toHaveAttribute('aria-checked', 'true');
  });

  test('a paid card carries no BirthdayGen promo in the reply @critical', async ({ page, cards, db }) => {
    const card = await cards.create({ recipientName: 'Riya', senderName: 'Aman', birthdayDate: isoDate(7) });
    await db.birthdayPage.update({ where: { id: card.id }, data: { plan: 'vip', isVip: true, isVipPro: true } });
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, 'Riya');

    await expect(page.getByRole('link', { name: /Reply to Aman on WhatsApp/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Make Aman a surprise back' })).toHaveCount(0);
    const reply = page.getByRole('link', { name: /Reply to Aman on WhatsApp/ });
    expect(decodeURIComponent(await reply.getAttribute('href'))).not.toContain('ref=reply');
  });
});

test.describe('open alert and day-before nudge', () => {
  test('the first view stamps firstViewedAt once; with email off the alert claim is released @critical', async ({ request, cards, db, ip }) => {
    const card = await cards.create({
      reminderEmail: 'creator@example.com',
      remindNextYear: true,
      birthdayDate: isoDate(10),
    });
    const res = await request.post(`/api/birthday/${card.id}/react`, {
      headers: { 'x-forwarded-for': ip },
      data: { type: 'view' },
    });
    expect((await res.json()).success).toBe(true);

    await expect
      .poll(async () => (await db.birthdayPage.findUnique({ where: { id: card.id } }))?.firstViewedAt, { timeout: 12_000 })
      .not.toBeNull();
    // The alert tried to send (email is off in QA), failed, and released its
    // claim, so a working provider would still get its one send later.
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    const row = await db.birthdayPage.findUnique({ where: { id: card.id } });
    expect(row.openAlertSentAt).toBeNull();
  });

  test('getNudgeState: tomorrow, below Premiere, once, never after an open', async () => {
    const base = {
      reminderEmail: 'a@example.com',
      birthdayDate: new Date('2026-12-06T00:00:00Z'),
      createdAt: new Date('2026-11-20T10:00:00Z'),
      plan: null, isVip: false, isVipPro: false, isGroup: false,
      nudgeSentFor: null, firstViewedAt: null, reminderOptOutAt: null, delivery: null,
    };
    const tenThirtyIst = new Date('2026-12-05T05:00:00Z');
    expect(getNudgeState(base, tenThirtyIst)).toMatchObject({ due: true, birthdayYear: 2026 });
    expect(getNudgeState({ ...base, plan: 'vip' }, tenThirtyIst).due).toBe(true);
    expect(getNudgeState({ ...base, plan: 'premiere' }, tenThirtyIst).reason).toBe('already_premiere');
    expect(getNudgeState({ ...base, isGroup: true }, tenThirtyIst).reason).toBe('already_premiere');
    expect(getNudgeState({ ...base, nudgeSentFor: 2026 }, tenThirtyIst).reason).toBe('already_sent');
    expect(getNudgeState({ ...base, firstViewedAt: new Date() }, tenThirtyIst).reason).toBe('already_opened');
    expect(getNudgeState({ ...base, reminderOptOutAt: new Date() }, tenThirtyIst).reason).toBe('opted_out');
    expect(getNudgeState({ ...base, reminderEmail: null }, tenThirtyIst).reason).toBe('missing_email');
    expect(getNudgeState({ ...base, createdAt: new Date('2026-12-05T01:00:00Z') }, tenThirtyIst).reason).toBe('made_today');
    expect(getNudgeState({ ...base, birthdayDate: new Date('2026-12-07T00:00:00Z') }, tenThirtyIst).reason).toBe('not_tomorrow');
    expect(getNudgeState({ ...base, birthdayDate: new Date('2025-12-06T00:00:00Z') }, tenThirtyIst).reason).toBe('not_tomorrow');
    // The delivery email counts, and "tomorrow" follows the creator's timezone.
    const viaDelivery = { ...base, reminderEmail: null, delivery: { creatorEmail: 'c@example.com', timezone: 'America/Los_Angeles' } };
    expect(getNudgeState({ ...viaDelivery, birthdayDate: new Date('2026-12-05T00:00:00Z') }, tenThirtyIst))
      .toMatchObject({ due: true, timeZone: 'America/Los_Angeles' });
    expect(getNudgeState(viaDelivery, tenThirtyIst).due).toBe(false);
  });
});

test.describe('partners (behind a flag)', () => {
  test('nothing is offered unless the flag and an https affiliate URL are set', async () => {
    expect(configuredPartners({})).toEqual([]);
    expect(configuredPartners({ NEXT_PUBLIC_PARTNER_CAKE_URL: 'https://track.example.com/c' })).toEqual([]);
    expect(configuredPartners({ NEXT_PUBLIC_PARTNERS_ENABLED: '1' })).toEqual([]);
    expect(configuredPartners({ NEXT_PUBLIC_PARTNERS_ENABLED: '1', NEXT_PUBLIC_PARTNER_CAKE_URL: 'http://insecure.example.com' })).toEqual([]);
    const on = configuredPartners({
      NEXT_PUBLIC_PARTNERS_ENABLED: '1',
      NEXT_PUBLIC_PARTNER_CAKE_URL: 'https://track.example.com/c?aff=XYZ',
      NEXT_PUBLIC_PARTNER_CAKE_BRAND: 'fnp',
    });
    expect(on).toHaveLength(1);
    expect(on[0]).toMatchObject({ kind: 'cake', brand: { id: 'fnp' } });
  });

  test('the partner link keeps the network id, tags the click and hides the card id', async () => {
    const id = 'cmx9wyk7i00071tuk79uww6kn';
    const url = new URL(partnerUrl('https://track.example.com/c?aff=XYZ', { cardId: id, kind: 'cake', env: {} }));
    expect(url.searchParams.get('aff')).toBe('XYZ');
    expect(url.searchParams.get('utm_source')).toBe('birthdaygen');
    expect(url.searchParams.get('utm_campaign')).toBe('card_cake');
    expect(url.searchParams.get('subid')).toBe(subIdFor(id));
    expect(url.toString()).not.toContain(id);
  });

  test('the offer shows only on the birthday and the three days before', async () => {
    expect(inPartnerWindow('2026-12-05', '2026-12-05')).toBe(true);
    expect(inPartnerWindow('2026-12-08', '2026-12-05')).toBe(true);
    expect(inPartnerWindow('2026-12-09', '2026-12-05')).toBe(false);
    expect(inPartnerWindow('2026-12-04', '2026-12-05')).toBe(false);
    expect(inPartnerWindow(null, '2026-12-05')).toBe(false);
  });
});

test.describe('site links', () => {
  test('the footer links to the demos, the Birthday Pass and Teams @smoke', async ({ page }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const footer = page.locator('footer[data-site-footer]');
    const hrefs = ['/demo/vip', '/teams', '/pass', ...(PREMIERE_ENABLED ? ['/demo/premiere'] : [])];
    for (const href of hrefs) {
      await expect(footer.locator(`a[href="${href}"]`)).toHaveCount(1);
    }
  });

  test('the sitemap lists /teams and /pass but not the noindex demos @smoke', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.status()).toBe(200);
    const xml = await res.text();
    expect(xml).toContain('/teams</loc>');
    expect(xml).toContain('/pass</loc>');
    expect(xml).not.toContain('/demo/');
  });
});
