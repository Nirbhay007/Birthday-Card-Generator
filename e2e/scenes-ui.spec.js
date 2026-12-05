const fs = require('node:fs');
const { test, expect } = require('../qa/fixtures/test');
const { testGrant } = require('../qa/helpers/api');
const {
  asOwner,
  fillWho,
  giftButton,
  isoDate,
  openAndBlow,
  skipCountdownIfShown,
  startFresh,
} = require('../qa/helpers/cardflow');
const { LANE_URL, UNDATED_URL, buildExifJpeg, laneEntries, puneBorn } = require('../qa/helpers/scenes');

/**
 * Scenes in the browser (reduced motion, so the calm version of each scene):
 * the memory lane, the night sky, the demos, and the create form's year and
 * birth-detail fields. Written without a way to run it in the authoring
 * session: if a selector drifts, fix the selector, not the behaviour it checks.
 */

// 1x1 transparent PNG, enough for the client-side compressor.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
  'base64'
);

const SKY_TITLE = (name) => `The sky the night ${name} was born`;

function lane(page) {
  return page.locator('[data-scene="memory-lane"]');
}

function sky(page) {
  return page.locator('[data-scene="night-sky"]');
}

async function laneYears(scene) {
  return scene.locator('li[data-year]').evaluateAll((items) => items.map((li) => Number(li.dataset.year)));
}

test.describe('the memory lane', () => {
  test('a VIP card shows its dated photos oldest first, with captions, ending on the name and age @critical @mobile', async ({
    page,
    request,
    cards,
    pageErrors,
  }) => {
    const card = await cards.create({ recipientName: 'Riya', age: 25, photos: laneEntries() });
    await testGrant(request, cards.ip, card.id, 'card_vip');

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, 'Riya');

    const scene = lane(page);
    await expect(scene).toBeVisible({ timeout: 30_000 });
    await expect(scene).toHaveAttribute('data-state', 'done');
    await expect(scene.getByRole('heading', { name: 'Through the years' })).toBeVisible();

    // The creator dropped them 2014, 2019, 2009; the lane tells them as they happened.
    expect(await laneYears(scene)).toEqual([2009, 2014, 2019]);
    await expect(scene.getByAltText(/^Memory from /)).toHaveCount(3);
    await expect(scene.locator('li[data-year="2014"]')).toContainText('November 2014');
    await expect(scene.getByText('The cake leaned. You called it perfect.')).toBeVisible();
    await expect(scene.getByText('Kite day on the hill')).toBeVisible();
    await expect(scene.getByText('Our first trip, just us and the sea')).toBeVisible();
    await expect(scene.locator('[data-today]')).toContainText('and today, Riya, 25');

    // The photo with no year is not in the lane: it waits under "More memories".
    const gallery = page.getByRole('region', { name: 'Photo Memories' });
    await expect(gallery.getByRole('heading', { name: 'More memories' })).toBeVisible();
    await expect(gallery.getByRole('heading', { name: 'Cherished memories' })).toHaveCount(0);
    await expect(gallery.getByRole('button', { name: /View photo memory/ })).toHaveCount(1);

    expect(pageErrors).toEqual([]);
  });

  test('a free card is unchanged: three photos in the gallery, no lane, no captions @critical @mobile', async ({
    page,
    cards,
    pageErrors,
  }) => {
    const card = await cards.create({ recipientName: 'Riya', age: 25, photos: laneEntries() });

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, 'Riya');

    const gallery = page.getByRole('region', { name: 'Photo Memories' });
    await expect(gallery.getByRole('heading', { name: 'Cherished memories' })).toBeVisible();
    await expect(gallery.getByRole('button', { name: /View photo memory/ })).toHaveCount(3);
    await expect(page.getByText('Kite day on the hill')).toHaveCount(0);
    await expect(lane(page)).toHaveCount(0);
    await expect(sky(page)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('the owner adds years and captions from the card and reorders, and it is saved @critical', async ({
    page,
    cards,
    pageErrors,
  }) => {
    const card = await cards.create({
      recipientName: 'Riya',
      photos: [LANE_URL[2009], LANE_URL[2014], LANE_URL[2019]],
    });
    const before = (await cards.get(card.id)).photos.map((p) => p.url);

    await asOwner(page, card);
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await giftButton(page, 'Riya').click();

    const open = page.getByRole('button', { name: 'Add years & captions' });
    await open.scrollIntoViewIfNeeded();
    await open.click();

    const sheet = page.getByRole('dialog', { name: /Years & captions/ });
    await expect(sheet).toBeVisible();

    // Photo 1: 2009 through the two-tap picker, with a caption.
    await sheet.getByRole('button', { name: 'Add a year for photo 1' }).click();
    await sheet.getByRole('button', { name: '2000s' }).click();
    await sheet.getByRole('group', { name: 'Years in the 2000s' }).getByRole('button', { name: '2009', exact: true }).click();
    await expect(sheet.getByRole('button', { name: 'Year for photo 1: 2009. Change' })).toBeVisible();
    await sheet.getByLabel('Month for photo 1 (optional)').selectOption('6');
    await sheet.getByLabel('Caption for photo 1 (optional)').fill('Cake day');
    // Then it moves down one place.
    await sheet.getByRole('button', { name: 'Move photo 1 down' }).click();

    await sheet.getByRole('button', { name: 'Save', exact: true }).click();

    const note = page.locator('[data-lane-owner]');
    await expect(note).toContainText('Saved. VIP cards show this as a memory lane.');
    await expect(note.getByRole('link', { name: 'See it as VIP' })).toHaveAttribute('href', '?rehearse=vip');
    await expect(sheet).toBeHidden();

    await expect
      .poll(async () => (await cards.get(card.id)).photos.map((p) => [p.url, p.takenYear, p.takenMonth, p.caption]))
      .toEqual([
        [before[1], null, null, null],
        [before[0], 2009, 6, 'Cake day'],
        [before[2], null, null, null],
      ]);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('the night sky', () => {
  test('a Premiere card draws the sky the night they were born, and names the moon and the person @critical', async ({
    page,
    request,
    cards,
    pageErrors,
  }) => {
    const card = await cards.create({ recipientName: 'Riya', born: puneBorn() });
    await testGrant(request, cards.ip, card.id, 'card_premiere');

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, 'Riya');

    const scene = sky(page);
    await expect(scene).toBeVisible({ timeout: 30_000 });
    await expect(scene).toHaveAttribute('data-state', 'done', { timeout: 20_000 });
    await expect(scene.getByRole('heading', { name: SKY_TITLE('Riya') })).toBeVisible();
    await expect(scene).toContainText('Wednesday, 14 March 2001');

    // The chart is a picture; its label says what is in it.
    const chart = scene.getByRole('img', { name: /Night sky chart/ });
    await expect(chart).toHaveAttribute('aria-label', new RegExp(SKY_TITLE('Riya')));
    await expect(chart).toHaveAttribute('aria-label', /Moon: \d+% lit/);
    await expect(chart).toHaveAttribute('aria-label', /Pune, 9:40 pm/);

    // The facts under it.
    const facts = scene.locator('[data-facts]');
    await expect(facts).toContainText('Pune, 9:40 pm');
    await expect(facts).toContainText(/Moon: \d+% lit/);

    // Honest about what it is.
    await scene.getByText('About this sky').click();
    await expect(scene).toContainText('It is astronomy, not astrology.');
    expect(pageErrors).toEqual([]);
  });

  test('the sky can be saved as a PNG @critical', async ({ page, request, cards }, testInfo) => {
    const card = await cards.create({ recipientName: 'Riya', born: puneBorn() });
    await testGrant(request, cards.ip, card.id, 'card_premiere');

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, 'Riya');
    const scene = sky(page);
    await expect(scene).toHaveAttribute('data-state', 'done', { timeout: 30_000 });

    // A phone shares the file instead; this download path is the desktop's.
    const save = scene.getByRole('button', { name: 'Save image' });
    await save.scrollIntoViewIfNeeded();
    const [download] = await Promise.all([page.waitForEvent('download'), save.click()]);
    expect(download.suggestedFilename()).toBe('sky-riya.png');
    const file = testInfo.outputPath('sky-riya.png');
    await download.saveAs(file);
    const bytes = fs.readFileSync(file);
    expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(bytes.length).toBeGreaterThan(10_000);
    await expect(scene.getByRole('status')).toHaveText('Image saved to your device.');
  });

  test('a name in Devanagari gets its sky too', async ({ page, request, cards, pageErrors }) => {
    const name = 'आरव';
    const card = await cards.create({ recipientName: name, born: puneBorn() });
    await testGrant(request, cards.ip, card.id, 'card_premiere');

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, name);

    const scene = sky(page);
    await expect(scene).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
    await expect(scene.getByRole('heading', { name: SKY_TITLE(name) })).toBeVisible();
    await expect(scene.getByRole('img', { name: /Night sky chart/ })).toHaveAttribute('aria-label', new RegExp(name));
    expect(pageErrors).toEqual([]);
  });

  test('a Premiere card with no birth details has no sky, and a VIP card with them has none either', async ({
    page,
    request,
    cards,
  }) => {
    const none = await cards.create({ recipientName: 'Riya' });
    await testGrant(request, cards.ip, none.id, 'card_premiere');
    await page.goto(`/b/${none.id}`, { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, 'Riya');
    // The keepsake renders in the same pass as the scenes, so this is not a check made too early.
    await expect(page.getByRole('region', { name: 'Keepsake card' })).toBeVisible();
    await expect(sky(page)).toHaveCount(0);

    const vip = await cards.create({ recipientName: 'Riya', age: 25, photos: laneEntries(), born: puneBorn() });
    await testGrant(request, cards.ip, vip.id, 'card_vip');
    await page.goto(`/b/${vip.id}`, { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, 'Riya');
    await expect(lane(page)).toBeVisible({ timeout: 30_000 });
    await expect(sky(page)).toHaveCount(0);
  });
});

test.describe('the demos show their scenes', () => {
  test('/demo/vip plays the lane: three dated memories, captions, and "More memories" @critical', async ({ page, pageErrors }) => {
    await page.goto('/demo/vip', { waitUntil: 'domcontentloaded' });
    await openAndBlow(page, 'Riya');

    const scene = lane(page);
    await expect(scene).toBeVisible({ timeout: 30_000 });
    await expect(scene).toHaveAttribute('data-state', 'done');
    expect(await laneYears(scene)).toEqual([2009, 2014, 2019]);
    await expect(scene.getByText('The cake leaned. You called it perfect.')).toBeVisible();
    await expect(scene.locator('[data-today]')).toContainText('and today, Riya, 25');
    const gallery = page.getByRole('region', { name: 'Photo Memories' });
    await expect(gallery.getByRole('heading', { name: 'More memories' })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });

  test('/demo/premiere draws the sky of 14 March 2001 in Pune @critical', async ({ page, pageErrors }) => {
    await page.goto('/demo/premiere', { waitUntil: 'domcontentloaded' });
    await skipCountdownIfShown(page, 'Riya');
    await openAndBlow(page, 'Riya');

    const scene = sky(page);
    await expect(scene).toBeVisible({ timeout: 30_000 });
    await expect(scene).toHaveAttribute('data-state', 'done', { timeout: 20_000 });
    await expect(scene.getByRole('heading', { name: SKY_TITLE('Riya') })).toBeVisible();
    await expect(scene.locator('[data-facts]')).toContainText('Pune, 9:40 pm');
    await expect(scene.locator('[data-facts]')).toContainText(/Moon: \d+% lit/);
    expect(pageErrors).toEqual([]);
  });
});

test.describe('the create form', () => {
  test('it reads a photo\'s year, saves a caption, prefills the birth year, shows the moon and finds Bombay @critical', async ({
    page,
    cards,
    pageErrors,
  }) => {
    const recipient = `QA Sky ${Date.now().toString(36)}`;
    const birthday = isoDate(7);
    const birthYear = Number(birthday.slice(0, 4)) - 29;

    // Photos upload when the card is created; the years and captions travel in the create call, not the file.
    let uploads = 0;
    await page.route('**/api/upload', (route) => {
      uploads += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, url: `${UNDATED_URL}?qa-upload=${uploads}`, name: `qa-${uploads}.jpg`, size: 1, kind: 'photo', provider: 'qa-mock' }),
      });
    });

    await startFresh(page);
    await fillWho(page, { name: recipient, age: '29' });
    await expect(page.locator('#message')).toBeVisible();
    await page.locator('#message').fill('A short warm message.');
    await page.getByRole('button', { name: /^Continue/ }).click();
    await expect(page.getByText(/Add favorite photos/i)).toBeVisible();

    // A camera JPEG (EXIF says 2016 and carries a GPS fix) and a chat export with a date in its name.
    await page.locator('input[type="file"]').first().setInputFiles([
      { name: 'camera-roll.jpg', mimeType: 'image/jpeg', buffer: buildExifJpeg() },
      { name: 'IMG-20190812-WA0003.png', mimeType: 'image/png', buffer: PNG },
    ]);
    await expect(page.getByAltText('Upload 2')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-photo-year="2016"]')).toBeVisible();
    await expect(page.locator('[data-photo-year="2019"]')).toBeVisible();
    await expect(page.getByText(/is from 2016, from photo/)).toBeAttached();
    await expect(page.getByText(/is from 2019, from file name/)).toBeAttached();

    // Years and captions, from the row under the photos.
    const row = page.getByRole('region', { name: 'Years and captions' });
    await expect(row).toContainText('2 of 2 dated');
    await row.getByRole('button').click();
    const sheet = page.getByRole('dialog', { name: /Years & captions/ });
    await expect(sheet).toBeVisible();
    await sheet
      .locator('li[data-lane-row]')
      .filter({ has: page.getByRole('button', { name: /Year for photo \d: 2016/ }) })
      .getByLabel(/Caption for photo \d \(optional\)/)
      .fill('First trip');
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(sheet).toBeHidden();

    // The night sky: the birth year is a guess from their age, and the moon is already shown.
    await page.getByRole('button', { name: /Make it a midnight surprise/ }).click();
    const extras = page.getByRole('region', { name: 'Premiere extras' });
    await expect(extras.getByLabel('Year', { exact: true })).toHaveValue(String(birthYear));
    await expect(extras.getByText('A guess from their age and birthday. Check it, or change it.')).toBeVisible();
    await expect(extras.getByRole('status').filter({ hasText: 'That night the moon was' })).toContainText(/\d+% lit/);

    // "Bombay" finds Mumbai.
    const birthplace = extras.getByRole('combobox', { name: /Where were they born/ });
    await birthplace.fill('Bombay');
    await page.getByRole('option', { name: /Mumbai, India, also called Bombay/ }).click();
    await expect(birthplace).toHaveValue(/Mumbai/);

    await page.waitForTimeout(950);
    const posted = page.waitForRequest((r) => r.url().endsWith('/api/birthday') && r.method() === 'POST');
    await page.getByRole('button', { name: /Generate Free Birthday Page/ }).click();
    const body = JSON.parse((await posted).postData());
    await page.waitForURL(/\/b\/[a-z0-9]+\?created=1/, { timeout: 60_000 });
    const id = new URL(page.url()).pathname.split('/').pop();
    cards.track(id);

    // What was sent: both years, the caption, the birth date and the catalogue id of the city.
    expect(body.photos.map((p) => p.year).sort()).toEqual([2016, 2019]);
    expect(body.photos.find((p) => p.year === 2016).caption).toBe('First trip');
    expect(body.born).toMatchObject({ on: `${birthYear}-${birthday.slice(5)}`, placeId: 'g1275339' });

    // What was stored.
    const card = await cards.get(id);
    expect(card.photos.map((p) => [p.takenYear, p.caption]).sort()).toEqual([[2016, 'First trip'], [2019, null]]);
    expect(card.photos.find((p) => p.takenYear === 2016).takenMonth).toBe(5);
    expect(card.bornOn.toISOString().slice(0, 10)).toBe(`${birthYear}-${birthday.slice(5)}`);
    expect(card.bornPlace).toBe('Mumbai');
    expect(card.bornLat).toBeCloseTo(19.1, 5);
    expect(card.bornLon).toBeCloseTo(72.9, 5);
    expect(card.bornTz).toBe('Asia/Kolkata');
    expect(card.bornTime).toBeNull();
    expect(pageErrors).toEqual([]);
  });
});
