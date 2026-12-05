const { test, expect } = require('../qa/fixtures/test');
const { PHOTO_URL, testGrant } = require('../qa/helpers/api');
const {
  asOwner,
  fillWho,
  getCardApi,
  getCardHtml,
  giftButton,
  openHeading,
  patchCard,
  recordRequests,
  skipCountdownIfShown,
  startFresh,
} = require('../qa/helpers/cardflow');
const {
  CITY,
  CREATOR_EDITION_EVENTS,
  OPENING_REQUEST,
  OPENINGS,
  PAID_OPENINGS,
  createOpeningCard,
  forceQuality,
  lightOf,
  openAndExpectCard,
  recordTrackEvents,
  sendOrientation,
  stubTiltPermission,
  tiltAsks,
  waitForLiveGate,
} = require('../qa/helpers/editions');
const { tiltFromOrientation } = require('../src/lib/editions/sensors.js');

/**
 * The openings (editions): Pop-up card, Holo foil, Paper plane and Stardust,
 * beside the Gift box. Reduced motion unless a describe says otherwise, which
 * shows each opening's poster and fades it for 400 ms; the full-motion groups
 * force quality 'lite' (window.__bgenQuality) so a CI browser without a GPU
 * behaves the same as a laptop. Written without a way to run it in the
 * authoring session: if a selector drifts, fix the selector, not the behaviour
 * it checks. The pure parts (distance, sensors maths, cleaners, entitlements)
 * are in editions-unit.spec.js.
 */

const HINT = { popup: 'Tap the card', foil: 'Tap the card', plane: 'Tap to send it', stardust: 'Tap the photo' };
const BADGE = { vip: 'VIP Birthday Surprise', premiere: 'Premiere Birthday Surprise' };
const ROUTE = { fromPlaceId: CITY.mumbai, toPlaceId: CITY.toronto };

const nameOf = (card) => card.payload.recipientName;

/** A card with the opening, its plan unlocked, and what the opening reads (cities, a photo). */
function paidCard(ctx, opening, overrides = {}) {
  return createOpeningCard(ctx, opening.id, {
    ...(opening.id === 'plane' ? ROUTE : {}),
    ...(opening.id === 'stardust' ? { photos: [PHOTO_URL] } : {}),
    ...overrides,
  });
}

test.describe('the Gift box', () => {
  test('a card without an opening loads none of the opening code and keeps the gift contract @smoke @mobile', async ({
    page,
    cards,
    pageErrors,
  }) => {
    const urls = recordRequests(page);
    const card = await cards.create();

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(giftButton(page, nameOf(card))).toBeVisible();
    await expect(page.locator('.ed-gate')).toHaveCount(0);
    await expect(page.locator('.bgc-gift-btn .bgc-hint')).toHaveText('Tap the gift');

    await openAndExpectCard(page, card);
    expect(urls.filter((url) => OPENING_REQUEST.test(url))).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('the opening on the server', () => {
  test('an unknown opening or a bad city is a 400 and changes nothing @critical', async ({ request, cards }) => {
    const card = await cards.create();
    const bad = [
      [{ edition: 'hologram' }, 'Unknown opening'],
      [{ edition: 'plane', fromPlaceId: 'g1' }, 'Pick a city from the list'],
      [{ edition: 'plane', toPlaceId: 'Mumbai' }, 'Pick a city from the list'],
      [{ fromPlaceId: "g1275339'; --" }, 'Pick a city from the list'],
    ];
    for (const [data, error] of bad) {
      const res = await patchCard(request, cards.ip, card.id, card.editToken, data);
      expect(res.status(), JSON.stringify(data)).toBe(400);
      expect((await res.json()).error).toBe(error);
    }
    const row = await cards.get(card.id);
    expect([row.edition, row.fromPlace, row.toPlace]).toEqual([null, null, null]);
  });

  test('creating a card never fails on a bad opening or city: it drops them', async ({ cards }) => {
    const unknown = await cards.create({ edition: 'hologram', fromPlaceId: CITY.mumbai });
    const badCity = await cards.create({ edition: 'plane', fromPlaceId: 'nowhere', toPlaceId: CITY.toronto });
    const strayCities = await cards.create({ edition: 'foil', fromPlaceId: CITY.mumbai, toPlaceId: CITY.toronto });
    const good = await cards.create({ edition: 'plane', ...ROUTE });

    const rows = await Promise.all([unknown, badCity, strayCities, good].map((card) => cards.get(card.id)));
    expect(rows.map((row) => [row.edition, row.fromPlace === null, row.toPlace === null])).toEqual([
      [null, true, true],
      ['plane', true, false],
      ['foil', true, true],
      ['plane', false, false],
    ]);
    expect(JSON.parse(rows[1].toPlace).n).toBe('Toronto');
    expect([JSON.parse(rows[3].fromPlace).n, JSON.parse(rows[3].toPlace).n]).toEqual(['Mumbai', 'Toronto']);
  });

  test('a card plays the saved opening only on a plan that includes it @critical', async ({ request, cards }) => {
    const card = await cards.create({ edition: 'foil' });

    // Free: the choice is kept, the card is the Gift box, and no opening is in the page.
    const free = await getCardApi(request, card.id);
    expect(free.page).toMatchObject({ edition: 'classic', originalEdition: 'foil' });
    expect(await getCardHtml(request, card.id)).not.toMatch(/ed-gate--foil|ed-poster--foil/);

    await testGrant(request, cards.ip, card.id, 'card_vip');
    const vip = await getCardApi(request, card.id);
    expect(vip.page).toMatchObject({ edition: 'foil', originalEdition: 'foil' });
    const html = await getCardHtml(request, card.id);
    expect(html).toContain('ed-gate--foil');
    expect(html).toContain('ed-poster--foil');
  });

  test('the Paper plane\'s cities appear only where the plane plays, and only on Premiere @critical', async ({
    request,
    cards,
  }) => {
    const card = await cards.create({ edition: 'plane', ...ROUTE });

    // VIP does not include the plane: Gift box, no cities in the data or in the page.
    await testGrant(request, cards.ip, card.id, 'card_vip');
    const vip = await getCardApi(request, card.id);
    expect(vip.page).toMatchObject({ edition: 'classic', originalEdition: 'plane', places: null });
    expect(await getCardHtml(request, card.id)).not.toMatch(/mumbai|toronto|ed-poster--plane/i);
    // The owner still gets what they saved.
    const ownerView = await getCardApi(request, card.id, card.editToken);
    expect([ownerView.owner.edition, ownerView.owner.fromPlace.n, ownerView.owner.toPlace.n]).toEqual(['plane', 'Mumbai', 'Toronto']);

    await testGrant(request, cards.ip, card.id, 'card_premiere');
    const premiere = await getCardApi(request, card.id);
    expect(premiere.page.edition).toBe('plane');
    expect([premiere.page.places.from.n, premiere.page.places.to.n]).toEqual(['Mumbai', 'Toronto']);
    const html = await getCardHtml(request, card.id);
    expect(html).toContain('ed-poster--plane');
    expect(html).toContain('MUMBAI');
  });

  test('switching to another opening clears the cities, and the plane does not get them back @critical', async ({
    request,
    cards,
  }) => {
    const card = await cards.create({ edition: 'plane', ...ROUTE });
    await testGrant(request, cards.ip, card.id, 'card_premiere');

    const toFoil = await patchCard(request, cards.ip, card.id, card.editToken, { edition: 'foil' });
    expect(toFoil.status()).toBe(200);
    expect((await toFoil.json()).page).toMatchObject({ edition: 'foil', fromPlace: null, toPlace: null });
    let row = await cards.get(card.id);
    expect([row.edition, row.fromPlace, row.toPlace]).toEqual(['foil', null, null]);

    const back = await patchCard(request, cards.ip, card.id, card.editToken, { edition: 'plane' });
    expect((await back.json()).page).toMatchObject({ edition: 'plane', fromPlace: null, toPlace: null });

    // A city sent alongside any other opening is dropped, not stored.
    const stray = await patchCard(request, cards.ip, card.id, card.editToken, { edition: 'stardust', fromPlaceId: CITY.pune });
    expect(stray.status()).toBe(200);
    row = await cards.get(card.id);
    expect([row.edition, row.fromPlace]).toEqual(['stardust', null]);

    // Back to the Gift box with null.
    const classic = await patchCard(request, cards.ip, card.id, card.editToken, { edition: null });
    expect(classic.status()).toBe(200);
    expect((await cards.get(card.id)).edition).toBeNull();
  });
});

test.describe('each opening, reduced motion', () => {
  for (const opening of OPENINGS) {
    test(`${opening.name}: the gate, the tap and the open card @critical @mobile`, async ({
      page,
      request,
      cards,
      pageErrors,
    }) => {
      const card = await paidCard({ cards, request }, opening);
      const name = nameOf(card);

      await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });

      // The gate: the contract every opening keeps, its own poster, and honest copy.
      await expect(giftButton(page, name)).toBeVisible();
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
      if (opening.id === 'classic') {
        await expect(page.locator('.ed-gate')).toHaveCount(0);
      } else {
        await expect(page.locator(`.ed-gate--${opening.id}`)).toBeVisible();
        await expect(page.locator(`.ed-gate--${opening.id} .ed-poster--${opening.id}`)).toBeVisible();
        await expect(page.locator('.ed-gate-btn .bgc-hint')).toHaveText(HINT[opening.id]);
        await expect(page.getByText(BADGE[opening.plan], { exact: true })).toBeVisible();
      }

      await openAndExpectCard(page, card);

      // What the opening leaves on the open card.
      if (opening.id === 'plane') {
        await expect(page.getByText(/From Mumbai to Toronto\s+·\s+about 12,500 km/)).toBeVisible();
      }
      if (opening.id === 'stardust') {
        await expect(page.locator('.sd-hero[data-stardust-source="photo"]')).toBeVisible();
        await expect(page.getByAltText(`Photo of ${name}`)).toBeVisible();
      }
      expect(pageErrors).toEqual([]);
    });
  }

  test('an opening the plan does not include is the Gift box, with no opening code @critical', async ({
    page,
    request,
    cards,
  }) => {
    const urls = recordRequests(page);
    const card = await createOpeningCard({ cards, request }, 'foil', { plan: false });

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(giftButton(page, nameOf(card))).toBeVisible();
    await expect(page.locator('.ed-gate')).toHaveCount(0);
    await openAndExpectCard(page, card);
    expect(urls.filter((url) => OPENING_REQUEST.test(url))).toEqual([]);
  });
});

test.describe('full motion', () => {
  test.use({ reducedMotion: 'no-preference' });

  test.beforeEach(async ({ page }) => {
    await forceQuality(page, 'lite');
  });

  for (const opening of PAID_OPENINGS) {
    test(`${opening.name} plays, and the message follows within 4.5 seconds @critical`, async ({
      page,
      request,
      cards,
      pageErrors,
    }) => {
      const card = await paidCard({ cards, request }, opening);
      await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
      await waitForLiveGate(page, opening.id);
      await expect(page.locator(`.ed-gate--${opening.id}`)).toHaveAttribute('data-quality', 'lite');

      await openAndExpectCard(page, card, { timeout: 4_500 });
      expect(pageErrors).toEqual([]);
    });
  }

  test('a second tap skips the Paper plane ahead of its own ending @critical', async ({ page, request, cards }) => {
    const card = await paidCard({ cards, request }, OPENINGS.find((o) => o.id === 'plane'));
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await waitForLiveGate(page, 'plane');

    const gift = giftButton(page, nameOf(card));
    const startedAt = Date.now();
    await gift.click();
    await expect(page.locator('.ed-gate--plane')).toHaveAttribute('data-phase', 'opening');
    await expect(openHeading(page)).toHaveCount(0);

    // The button stays under the plane: a plain click, no actionability wait.
    await gift.dispatchEvent('click');
    await expect(openHeading(page)).toBeVisible({ timeout: 2_000 });
    await expect(openHeading(page)).toBeFocused();
    // The flight alone takes 2.9 seconds.
    expect(Date.now() - startedAt).toBeLessThan(2_800);
  });

  test('Stardust bursts the first photo, and with no photo it bursts the name @critical', async ({
    page,
    request,
    cards,
    pageErrors,
  }) => {
    const stardust = OPENINGS.find((o) => o.id === 'stardust');
    const withPhoto = await paidCard({ cards, request }, stardust);
    await page.goto(`/b/${withPhoto.id}`, { waitUntil: 'domcontentloaded' });
    await waitForLiveGate(page, 'stardust');
    await expect(page.locator('.sd-gate')).toHaveAttribute('data-stardust-source', 'photo');
    // At lite the dust is drawn on a 2D canvas, behind the card.
    await expect(page.locator('.sd-gate')).toHaveAttribute('data-sd', 'live');
    expect(await page.evaluate(() => !!document.querySelector('.sd-canvas')?.getContext('2d'))).toBe(true);
    await openAndExpectCard(page, withPhoto, { timeout: 4_500 });
    await expect(page.locator('.sd-hero')).toHaveAttribute('data-stardust-source', 'photo');
    await expect(page.locator('.sd-porthole')).toHaveAttribute('data-sd', 'done', { timeout: 5_000 });
    await expect(page.getByAltText(`Photo of ${nameOf(withPhoto)}`)).toBeVisible();

    const noPhoto = await paidCard({ cards, request }, stardust, { photos: [] });
    await page.goto(`/b/${noPhoto.id}`, { waitUntil: 'domcontentloaded' });
    await waitForLiveGate(page, 'stardust');
    await expect(page.locator('.sd-gate')).toHaveAttribute('data-stardust-source', 'name');
    await openAndExpectCard(page, noPhoto, { timeout: 4_500 });
    await expect(page.locator('.sd-hero')).toHaveAttribute('data-stardust-source', 'name');
    await expect(page.locator('.sd-hero-name')).toHaveText(nameOf(noPhoto));
    expect(pageErrors).toEqual([]);
  });
});

test.describe('Stardust on WebGL', () => {
  // No forced quality: the browser decides, as a visitor's does.
  test.use({ reducedMotion: 'no-preference' });

  test('where the browser has real WebGL, the dust is drawn with it @critical', async ({
    page,
    request,
    cards,
    pageErrors,
  }) => {
    const card = await paidCard({ cards, request }, OPENINGS.find((o) => o.id === 'stardust'));
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    const hasWebGL = await page.evaluate(() => {
      try {
        return !!document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true });
      } catch {
        return false;
      }
    });
    test.skip(!hasWebGL, 'This browser has no hardware-class WebGL, so Stardust draws on a 2D canvas here.');

    await expect(page.locator('.sd-gate')).toHaveAttribute('data-sd', 'live', { timeout: 30_000 });
    await expect(page.locator('.sd-gate')).toHaveAttribute('data-quality', 'full');
    expect(await page.evaluate(() => !!document.querySelector('.sd-canvas')?.getContext('webgl'))).toBe(true);

    await openAndExpectCard(page, card, { timeout: 6_000 });
    expect(pageErrors).toEqual([]);
  });
});

test.describe('the foil and the light', () => {
  const foil = OPENINGS.find((o) => o.id === 'foil');
  const hold = { beta: 30, gamma: 20 };

  test.describe('full motion', () => {
    test.use({ reducedMotion: 'no-preference' });

    test('a phone that asks for motion access gets a chip, and the tap asks @critical', async ({
      page,
      request,
      cards,
    }) => {
      await forceQuality(page, 'lite');
      await stubTiltPermission(page);
      const card = await paidCard({ cards, request }, foil);
      await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
      await waitForLiveGate(page, 'foil');

      // After 600 ms with no readings.
      const chip = page.getByRole('button', { name: 'Tilt to play with the light' });
      await expect(chip).toBeVisible({ timeout: 10_000 });
      expect(await tiltAsks(page)).toBe(0);

      await chip.click();
      await expect.poll(() => tiltAsks(page)).toBeGreaterThan(0);
      // Granted: nothing left to ask.
      await expect(chip).toHaveCount(0);
    });

    test('readings from the sensor move the light, and then there is no chip @critical', async ({
      page,
      request,
      cards,
    }) => {
      await forceQuality(page, 'lite');
      await stubTiltPermission(page);
      const card = await paidCard({ cards, request }, foil);
      await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
      await waitForLiveGate(page, 'foil');

      const want = tiltFromOrientation(hold.beta, hold.gamma, 0);
      // The light eases toward the reading frame by frame, so poll; a repeat reading changes nothing.
      await expect
        .poll(async () => {
          await sendOrientation(page, hold);
          return (await lightOf(page, 'foil'))?.x ?? -99;
        }, { timeout: 10_000 })
        .toBeCloseTo(want.x, 1);
      expect((await lightOf(page, 'foil')).y).toBeCloseTo(want.y, 1);

      await expect(page.getByRole('button', { name: 'Tilt to play with the light' })).toHaveCount(0);
      expect(await tiltAsks(page)).toBe(0);
    });
  });

  test('with reduced motion there is no moving light and no chip', async ({ page, request, cards }) => {
    await stubTiltPermission(page);
    const card = await paidCard({ cards, request }, foil);
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.ed-gate--foil .ed-poster--foil')).toBeVisible();

    await page.waitForTimeout(1_000);
    await sendOrientation(page, hold);
    expect(await lightOf(page, 'foil')).toBeNull();
    await expect(page.getByRole('button', { name: /Tilt to/ })).toHaveCount(0);
  });
});

test.describe('trying an opening on your own card', () => {
  async function openTray(page, name) {
    const tools = page.getByRole('navigation', { name: 'Creator tools' });
    await expect(tools).toBeVisible({ timeout: 20_000 });
    await tools.getByRole('button', { name: /Preview/ }).click();
    await page.getByRole('menu', { name: 'Preview options' }).getByRole('menuitem', { name: /Try openings, looks and songs/ }).click();
    const tray = page.getByRole('region', { name: new RegExp(`Try openings, looks and songs on ${name}`) });
    await expect(tray).toBeVisible();
    await expect(tray.getByRole('tab', { name: 'Openings' })).toHaveAttribute('aria-selected', 'true');
    return tray;
  }

  test('Holo foil: it replays on the card, Keep saves it and shows the VIP plan @critical', async ({ page, cards }) => {
    const card = await cards.create();
    const events = recordTrackEvents(page);
    await asOwner(page, card);
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });

    const tray = await openTray(page, nameOf(card));
    await tray.getByRole('button', { name: /^Holo foil, VIP/ }).click();
    await expect(page.locator('.ed-gate--foil')).toBeVisible();
    await expect(tray.getByRole('status')).toContainText('Your card keeps the Gift box until VIP.');
    // Nothing is saved by trying.
    expect((await cards.get(card.id)).edition).toBeNull();

    await tray.getByRole('button', { name: /Keep this opening/ }).click();
    await expect.poll(async () => (await cards.get(card.id)).edition).toBe('foil');
    await expect(page.getByRole('group', { name: 'See the VIP openings' })).toBeVisible();
    await expect.poll(() => events).toContain('edition_keep_click');
  });

  test('Paper plane: Keep saves it and the Premiere plan offers to show Stardust on the card @critical', async ({
    page,
    cards,
  }) => {
    const card = await cards.create();
    const name = nameOf(card);
    await asOwner(page, card);
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });

    const tray = await openTray(page, name);
    await tray.getByRole('button', { name: /^Paper plane, Premiere/ }).click();
    await expect(page.locator('.ed-gate--plane')).toBeVisible();
    await tray.getByRole('button', { name: /Keep this opening/ }).click();
    await expect.poll(async () => (await cards.get(card.id)).edition).toBe('plane');

    const chips = page.getByRole('group', { name: 'See the Premiere openings' });
    await expect(chips).toBeVisible();
    await chips.getByRole('button', { name: `Watch Stardust open on ${name}'s card` }).click();

    // The sheet closes and the owner's own card plays Stardust, in a preview only they see.
    await expect(page.getByRole('note', { name: 'Preview, only you can see this' })).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('.ed-gate--stardust')).toBeVisible();
    // A preview is not a view.
    expect((await cards.get(card.id)).viewCount).toBe(0);
  });
});

test.describe('picking an opening while creating a card', () => {
  test('Paper plane with "Bombay" and Toronto: the draft keeps it, the card is sent with ids and starts as the Gift box @critical', async ({
    page,
    cards,
    pageErrors,
  }) => {
    const recipient = `QA Plane ${Date.now().toString(36)}`;
    const events = recordTrackEvents(page);
    await startFresh(page);
    await fillWho(page, { name: recipient });
    await expect(page.locator('#message')).toBeVisible();
    await page.locator('#message').fill('A letter that flew a long way.');

    const plane = page.getByRole('radio', { name: 'Paper plane, Premiere' });
    await plane.click();
    await expect(plane).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByText('Paper plane is a Premiere opening.')).toBeVisible();

    const from = page.getByRole('combobox', { name: 'From (your city)' });
    await from.fill('Bombay');
    await page.getByRole('option', { name: /Mumbai, India, also called Bombay/ }).click();
    await expect(from).toHaveValue(/Mumbai/);
    const to = page.getByRole('combobox', { name: 'To (their city)' });
    await to.fill('Toronto');
    await page.getByRole('option', { name: /^Toronto, Canada/ }).click();
    await expect(to).toHaveValue(/Toronto/);

    // The draft is saved a moment after the last change.
    const draft = () =>
      page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem('birthdaygen-draft-v1') || '{}');
        return [saved.edition, saved.fromPlace?.n, saved.toPlace?.n];
      });
    await expect.poll(draft).toEqual(['plane', 'Mumbai', 'Toronto']);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('radio', { name: 'Paper plane, Premiere' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('combobox', { name: 'From (your city)' })).toHaveValue(/Mumbai/);
    await expect(page.getByRole('combobox', { name: 'To (their city)' })).toHaveValue(/Toronto/);

    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByText(/Add favorite photos/i)).toBeVisible();
    await page.waitForTimeout(950);
    const posted = page.waitForRequest((r) => r.url().endsWith('/api/birthday') && r.method() === 'POST');
    await page.getByRole('button', { name: /Generate Free Birthday Page/ }).click();
    const body = JSON.parse((await posted).postData());
    await page.waitForURL(/\/b\/[a-z0-9]+\?created=1/, { timeout: 60_000 });
    cards.track(new URL(page.url()).pathname.split('/').pop());

    expect(body).toMatchObject({ edition: 'plane', fromPlaceId: CITY.mumbai, toPlaceId: CITY.toronto });
    expect(JSON.stringify(body)).not.toMatch(/Mumbai|Toronto/);

    // A free card: the Gift box today, the choice saved for the plan that includes it.
    const id = new URL(page.url()).pathname.split('/').pop();
    const row = await cards.get(id);
    expect([row.edition, JSON.parse(row.fromPlace).n, JSON.parse(row.toPlace).n]).toEqual(['plane', 'Mumbai', 'Toronto']);
    await expect(page.locator('.bgc-gate .bgc-gift-btn')).toHaveCount(1);
    await expect(page.locator('.ed-gate')).toHaveCount(0);

    // The creator's events say which opening and which side of the route, never a city.
    expect(events).toEqual(expect.arrayContaining(['create_edition_pick', 'place_pick']));
    expect(pageErrors).toEqual([]);
  });
});

test.describe('the demos', () => {
  for (const slug of ['popup', 'foil', 'plane', 'stardust']) {
    test(`/demo/${slug} is a sample card: public, out of the index, and it opens @critical`, async ({
      page,
      request,
      pageErrors,
    }) => {
      const res = await request.get(`/demo/${slug}`);
      expect(res.status()).toBe(200);
      expect(await res.text()).toMatch(/<meta name="robots" content="noindex/);

      await page.goto(`/demo/${slug}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('note', { name: 'Demo card' })).toBeVisible({ timeout: 20_000 });
      await skipCountdownIfShown(page, 'Riya');
      await expect(page.locator(`.ed-gate--${slug}`)).toBeVisible();

      await giftButton(page, 'Riya').click();
      await expect(openHeading(page)).toBeVisible({ timeout: 12_000 });
      await expect(openHeading(page)).toBeFocused();
      expect(pageErrors).toEqual([]);
    });
  }

  test('the sitemap lists no demo page', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.status()).toBe(200);
    expect(await res.text()).not.toContain('/demo/');
  });
});

test.describe('what a recipient sends', () => {
  test('opening a card with any opening posts none of the creator events @critical', async ({ page, request, cards }) => {
    const events = recordTrackEvents(page);
    for (const opening of PAID_OPENINGS) {
      const card = await paidCard({ cards, request }, opening);
      await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
      await openAndExpectCard(page, card);
    }
    // Events are sent on a keepalive fetch, a moment after the action.
    await page.waitForTimeout(1_500);
    expect(events.filter((event) => CREATOR_EDITION_EVENTS.includes(event) || /edition/.test(event))).toEqual([]);
  });
});

test.describe('narrow phones', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  for (const opening of PAID_OPENINGS) {
    test(`the ${opening.name} gate fits a 360 px screen @mobile`, async ({ page, request, cards }) => {
      const card = await paidCard({ cards, request }, opening);
      await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });

      const gift = giftButton(page, nameOf(card));
      await expect(gift).toBeVisible();
      await expect(page.locator(`.ed-gate--${opening.id}`)).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
      const box = await gift.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(360);
    });
  }

  test('the picker\'s Play buttons are 44 px or more, and the plane\'s city fields fit @mobile', async ({ page }) => {
    await startFresh(page);
    await fillWho(page, { name: `QA Narrow ${Date.now().toString(36)}` });
    await expect(page.locator('#message')).toBeVisible();

    await page.getByRole('radio', { name: 'Paper plane, Premiere' }).click();
    await expect(page.getByRole('combobox', { name: 'From (your city)' })).toBeVisible();

    const play = page.getByRole('button', { name: /^Play the .+ opening$/ });
    await expect(play).toHaveCount(OPENINGS.length);
    for (let i = 0; i < OPENINGS.length; i += 1) {
      await play.nth(i).scrollIntoViewIfNeeded();
      const box = await play.nth(i).boundingBox();
      expect(box.height, `Play button ${i + 1}`).toBeGreaterThanOrEqual(43.5);
      expect(box.width, `Play button ${i + 1}`).toBeGreaterThanOrEqual(43.5);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test.describe('full motion', () => {
    test.use({ reducedMotion: 'no-preference' });

    test('the tilt chip is 44 px or more @mobile', async ({ page, request, cards }) => {
      await forceQuality(page, 'lite');
      await stubTiltPermission(page);
      const card = await paidCard({ cards, request }, OPENINGS.find((o) => o.id === 'foil'));
      await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });

      const chip = page.getByRole('button', { name: 'Tilt to play with the light' });
      await expect(chip).toBeVisible({ timeout: 10_000 });
      const box = await chip.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(43.5);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(360);
    });
  });
});
