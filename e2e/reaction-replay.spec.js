/**
 * Reaction replay, on screen: the recipient is asked, agrees, films a reaction
 * with the (fake) camera, watches it and sends it, and can delete it; the
 * creator finds it on their card and switches the ask on from the Premiere
 * settings. Chromium's fake camera and microphone are on in playwright.config.js
 * (--use-fake-device-for-media-stream) and the permissions are pre-granted.
 *
 * Wording and structure come from src/components/social/reaction/* and
 * owner/*; there are no data-* hooks here, only roles and visible text.
 * Where the API contract is the point (tickets, refusals, headers, delete
 * rules) see social-api.spec.js.
 *
 * Specs skip themselves when the browser cannot record video.
 */
const { test, expect } = require('../qa/fixtures/test');
const { asOwner, giftButton } = require('../qa/helpers/cardflow');
const { setPlan, reactionApi, mp4Clip, removeAllClips } = require('../qa/helpers/social');
const { freshIp } = require('../qa/helpers/songs');

const SENDER = 'Kabir';
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DAY = 86_400_000;

/** A Premiere card that is asking its recipient for a reaction (the owner already ticked 18+). */
async function askingCard(cards, db, overrides = {}, row = {}) {
  const card = await cards.create({ senderName: SENDER, ...overrides });
  await setPlan(db, card.id, 'premiere', { reactionAsk: true, reactionAdultAt: new Date(), ...row });
  return card;
}

/** Can this browser record video at all? (A spec that needs it skips when not.) */
async function canRecord(page) {
  return page.evaluate(
    () => typeof MediaRecorder === 'function' && typeof navigator.mediaDevices?.getUserMedia === 'function'
      && ['video/mp4', 'video/webm'].some((type) => MediaRecorder.isTypeSupported(type)),
  );
}

const askRegion = (page) => page.getByRole('region', { name: 'Record your reaction' });
const readSent = (page, id) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), `bgen_reaction_${id}`);

/** Gate, ask, consent, camera: leaves the card on the gate with the camera on. */
async function agreeAndTurnOnCamera(page, card) {
  await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
  await expect(giftButton(page, card.payload.recipientName)).toBeVisible();
  await expect(askRegion(page)).toBeVisible();
  await askRegion(page).getByRole('button', { name: 'Record my reaction' }).click();
  const consent = page.getByRole('dialog', { name: `Record your reaction for ${SENDER}?` });
  await expect(consent).toBeVisible();
  await consent.getByRole('button', { name: 'Turn on camera' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Your camera is on' })).toHaveCount(1);
}

test.describe('reaction replay: the recipient', () => {
  test('asked, agrees, records, watches, sends, deletes @mobile', async ({ page, cards, db, request }) => {
    const card = await askingCard(cards, db);
    await page.goto('/terms');
    test.skip(!(await canRecord(page)), 'This browser cannot record video.');

    const uploads = [];
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().endsWith(`/api/birthday/${card.id}/reactions`)) uploads.push(req.url());
    });

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(giftButton(page, card.payload.recipientName)).toBeVisible();

    // The ask: a plain question with a no.
    await expect(askRegion(page)).toContainText(`${SENDER} would love to see your reaction`);
    await expect(askRegion(page).getByRole('button', { name: 'No thanks' })).toBeVisible();
    // Nothing has touched the camera or the server yet.
    expect(await db.reaction.count({ where: { pageId: card.id } })).toBe(0);
    expect(uploads).toEqual([]);

    // Consent says what happens, in plain words, and links the privacy page.
    await askRegion(page).getByRole('button', { name: 'Record my reaction' }).click();
    const consent = page.getByRole('dialog', { name: `Record your reaction for ${SENDER}?` });
    await expect(consent).toBeVisible();
    await expect(consent).toContainText('You watch it first. Nothing is sent unless you tap Send.');
    await expect(consent).toContainText(`Only ${SENDER} can see it`);
    await expect(consent).toContainText('deleted after 30 days');
    await expect(consent).toContainText('For people 18 and over');
    await expect(consent.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy#reactions');
    await consent.getByRole('button', { name: 'Turn on camera' }).click();

    // The camera is on; recording starts when the gift is tapped.
    await expect(page.getByRole('status').filter({ hasText: 'Your camera is on. Recording starts when you tap the gift.' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: /Your camera preview/ })).toBeVisible();
    await giftButton(page, card.payload.recipientName).click();
    await expect(page.getByRole('heading', { name: 'Happy Birthday', exact: true })).toBeVisible();
    const stop = page.getByRole('button', { name: 'Stop recording' });
    await expect(stop).toBeVisible();
    await page.waitForTimeout(2200);
    await stop.click();

    // Recorded, not sent.
    const watch = page.getByRole('button', { name: /Your reaction is ready/ });
    await expect(watch).toBeVisible();
    expect(uploads).toEqual([]);
    expect(await db.reaction.count({ where: { pageId: card.id } })).toBe(0);

    // Watch it first, then send.
    await watch.click();
    const review = page.getByRole('dialog', { name: 'Your reaction' });
    await expect(review).toBeVisible();
    await expect(review.locator('video[aria-label="Your recorded reaction"]')).toBeVisible();
    await expect(review).toContainText(`Only ${SENDER} can see it. Nothing is sent unless you tap Send.`);
    await review.getByRole('button', { name: `Send to ${SENDER}` }).click();
    const sent = page.getByRole('dialog', { name: `Sent to ${SENDER}` });
    await expect(sent).toBeVisible({ timeout: 30_000 });
    await expect(sent).toContainText('Only they can see it.');
    expect(uploads).toHaveLength(1);

    // On the server: private, typed by its bytes, thirty days, and only the hash of the delete token.
    const row = await db.reaction.findFirst({ where: { pageId: card.id } });
    expect(row).toMatchObject({ status: 'ready', consentVersion: 'rx-2026-12', watchedAt: null });
    expect(['video/mp4', 'video/webm']).toContain(row.mime);
    expect(row.durationMs).toBeGreaterThanOrEqual(1000);
    expect(row.durationMs).toBeLessThanOrEqual(20_000);
    expect(row.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * DAY);
    // The phone keeps the delete token (and only the phone).
    const remembered = await readSent(page, card.id);
    expect(remembered.reactionId).toBe(row.id);
    expect(remembered.deleteToken).toMatch(/^[a-f0-9]{48}$/);
    expect(row.deleteTokenHash).not.toBe(remembered.deleteToken);

    // Not the recipient's page for anyone else: the owner API still needs the owner token.
    const stranger = await reactionApi(request, card, freshIp()).list({ token: '' });
    expect(stranger.status).toBe(403);

    // Delete it from the phone.
    await sent.getByRole('button', { name: 'Delete my reaction' }).click();
    await expect(sent.getByText('Delete your reaction?')).toBeVisible();
    await sent.getByRole('button', { name: 'Yes, delete it' }).click();
    await expect.poll(async () => (await db.reaction.findUnique({ where: { id: row.id } })).status, { timeout: 15_000 }).toBe('deleted');
    expect(await db.reaction.findUnique({ where: { id: row.id } })).toMatchObject({ deleteReason: 'recipient' });
    await expect.poll(() => readSent(page, card.id)).toBeNull();
    await removeAllClips(request, [card]);
  });

  test('"No thanks" is remembered: the card does not ask again and nothing is recorded', async ({ page, cards, db }) => {
    const card = await askingCard(cards, db);
    await page.goto('/terms');
    test.skip(!(await canRecord(page)), 'This browser cannot record video.');

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(askRegion(page)).toBeVisible();
    await askRegion(page).getByRole('button', { name: 'No thanks' }).click();
    await expect(askRegion(page)).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /Record your reaction/ })).toHaveCount(0);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(giftButton(page, card.payload.recipientName)).toBeVisible();
    await expect(askRegion(page)).toHaveCount(0);
    expect(await db.reaction.count({ where: { pageId: card.id } })).toBe(0);
  });

  test('"Not now" on the consent sheet records nothing and leaves the card as it was', async ({ page, cards, db }) => {
    const card = await askingCard(cards, db);
    await page.goto('/terms');
    test.skip(!(await canRecord(page)), 'This browser cannot record video.');

    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await askRegion(page).getByRole('button', { name: 'Record my reaction' }).click();
    const consent = page.getByRole('dialog', { name: `Record your reaction for ${SENDER}?` });
    await consent.getByRole('button', { name: 'Not now' }).click();
    await expect(consent).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Your camera preview/ })).toHaveCount(0);
    // The card still opens normally.
    await giftButton(page, card.payload.recipientName).click();
    await expect(page.getByRole('heading', { name: 'Happy Birthday', exact: true })).toBeVisible();
    expect(await db.reaction.count({ where: { pageId: card.id } })).toBe(0);
  });

  test('a recorded reaction can be thrown away before it is ever sent', async ({ page, cards, db }) => {
    const card = await askingCard(cards, db);
    await page.goto('/terms');
    test.skip(!(await canRecord(page)), 'This browser cannot record video.');

    await agreeAndTurnOnCamera(page, card);
    await giftButton(page, card.payload.recipientName).click();
    await expect(page.getByRole('button', { name: 'Stop recording' })).toBeVisible();
    await page.waitForTimeout(2200);
    await page.getByRole('button', { name: 'Stop recording' }).click();
    await expect(page.getByRole('button', { name: /Your reaction is ready/ })).toBeVisible();
    await page.getByRole('button', { name: 'Delete the recording' }).click();
    await expect(page.getByRole('button', { name: /Your reaction is ready/ })).toHaveCount(0);
    expect(await db.reaction.count({ where: { pageId: card.id } })).toBe(0);
  });

  test('a card that is not asking, or may not ask, never shows the question', async ({ page, cards, db }) => {
    await page.goto('/terms');
    test.skip(!(await canRecord(page)), 'This browser cannot record video.');

    const cases = [
      ['the creator did not switch it on', await cards.create({ senderName: SENDER }).then(async (c) => { await setPlan(db, c.id, 'premiere', { reactionAdultAt: new Date() }); return c; })],
      ['a free card', await cards.create({ senderName: SENDER }).then(async (c) => { await db.birthdayPage.update({ where: { id: c.id }, data: { reactionAsk: true, reactionAdultAt: new Date() } }); return c; })],
      ['a children\'s look', await askingCard(cards, db, {}, { theme: 'dino' })],
      ['a card for someone under 18', await askingCard(cards, db, { age: 11 })],
    ];
    for (const [why, card] of cases) {
      await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
      await expect(giftButton(page, card.payload.recipientName), why).toBeVisible();
      await page.waitForTimeout(800);
      await expect(askRegion(page), why).toHaveCount(0);
    }
  });

  test('a card that opens at midnight asks nobody before it can be opened', async ({ page, cards, db }) => {
    const card = await askingCard(cards, db, {}, { revealAt: new Date(Date.now() + 3 * 3_600_000) });
    await page.goto('/terms');
    test.skip(!(await canRecord(page)), 'This browser cannot record video.');
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: /Open birthday surprise/ })).toHaveCount(0);
    await page.waitForTimeout(800);
    await expect(askRegion(page)).toHaveCount(0);
  });

  test('the person who made the card sees a preview note, never the question', async ({ page, cards, db }) => {
    const card = await askingCard(cards, db);
    await asOwner(page, card);
    await page.goto('/terms');
    test.skip(!(await canRecord(page)), 'This browser cannot record video.');
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('note').filter({ hasText: /Preview: .* is asked here\. Nothing records in a preview\./ })).toBeVisible();
    await expect(askRegion(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Record my reaction' })).toHaveCount(0);
  });
});

test.describe('reaction replay: the creator', () => {
  test('a sent reaction shows on the card with a New badge; Watch opens it privately, and it can be deleted', async ({ page, cards, db, request }) => {
    const card = await askingCard(cards, db);
    const api = reactionApi(request, card);
    const sent = await api.send(mp4Clip(), { duration: 4000 });
    expect(sent.status).toBe(201);
    const name = card.payload.recipientName;

    await asOwner(page, card);
    const media = [];
    page.on('request', (req) => {
      if (req.url().includes('/reactions/') && req.url().endsWith('/media')) media.push(req.headers()['x-edit-token'] || '');
    });
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });

    const row = page.getByRole('region', { name: 'Reaction and live party' });
    await expect(row).toBeVisible();
    await expect(row).toContainText(`${name}’s reaction`);
    await expect(row).toContainText('New');
    await row.getByRole('button', { name: `Watch ${name}’s reaction` }).click();
    const viewer = page.getByRole('dialog').filter({ hasText: 'Their reaction' });
    await expect(viewer).toBeVisible();
    await expect(viewer).toContainText('Only you can see this. It is stored privately and deleted after 30 days.');
    await expect(viewer.getByRole('link', { name: 'Download' })).toBeVisible();
    await expect(viewer).toContainText('Deleted automatically on');
    // The clip is fetched with the owner's token (there is no shareable address).
    await expect.poll(() => media.length).toBeGreaterThan(0);
    expect(media[0]).toBe(card.editToken);

    // Delete asks once.
    await viewer.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(viewer.getByText('Delete this reaction for good?')).toBeVisible();
    await viewer.getByRole('button', { name: 'Delete it' }).click();
    await expect.poll(async () => (await db.reaction.findUnique({ where: { id: sent.body.reactionId } })).status, { timeout: 15_000 }).toBe('deleted');
    expect(await db.reaction.findUnique({ where: { id: sent.body.reactionId } })).toMatchObject({ deleteReason: 'owner' });
    await expect(row.getByRole('button', { name: /Watch/ })).toHaveCount(0);
    await removeAllClips(request, [card]);
  });

  test('?reaction=1 (the link in the "reaction is ready" email) opens the viewer, then clears the address', async ({ page, cards, db, request }) => {
    const card = await askingCard(cards, db);
    const sent = await reactionApi(request, card).send(mp4Clip());
    expect(sent.status).toBe(201);
    await asOwner(page, card);
    await page.goto(`/b/${card.id}?reaction=1`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('dialog').filter({ hasText: 'Their reaction' })).toBeVisible();
    await expect.poll(() => new URL(page.url()).searchParams.has('reaction')).toBe(false);
    await removeAllClips(request, [card]);
  });

  test('somebody who is not the creator is never shown the reaction row', async ({ page, cards, db, request }) => {
    const card = await askingCard(cards, db);
    expect((await reactionApi(request, card).send(mp4Clip())).status).toBe(201);
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(giftButton(page, card.payload.recipientName)).toBeVisible();
    await expect(page.getByRole('region', { name: 'Reaction and live party' })).toHaveCount(0);
    await page.waitForTimeout(600);
    await expect(page.getByRole('button', { name: /Watch .*reaction/ })).toHaveCount(0);
    await removeAllClips(request, [card]);
  });

  test('Premiere settings: the 18+ tick comes first, then the ask, then "more than one person"', async ({ page, cards, db }) => {
    const card = await cards.create({ senderName: SENDER });
    await setPlan(db, card.id, 'premiere');
    const name = card.payload.recipientName;
    await asOwner(page, card);
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Premiere settings' }).click();
    const sheet = page.getByRole('dialog', { name: 'Premiere settings' });
    await expect(sheet).toBeVisible();

    const ask = sheet.getByRole('switch', { name: new RegExp(`Ask ${escapeRe(name)} to record a reaction for you`) });
    await expect(ask).toBeVisible();
    // It says why it cannot be on yet, and the switch waits for the tick.
    await expect(sheet).toContainText('is 18 or older” below first.');
    await expect(ask).toBeDisabled();
    await sheet.getByRole('checkbox', { name: new RegExp(`${escapeRe(name)} is 18 or older`) }).check();
    await expect(ask).toBeEnabled();
    await ask.click();
    await expect(ask).toHaveAttribute('aria-checked', 'true');
    await expect.poll(async () => (await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionAsk).toBe(true);
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionAdultAt).toBeTruthy();

    const many = sheet.getByRole('switch', { name: 'More than one person might open it' });
    await expect(many).toBeVisible();
    await many.click();
    await expect(many).toHaveAttribute('aria-checked', 'true');
    await expect.poll(async () => (await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionMax).toBe(3);

    // Off is always one tap, and the "more than one" row goes away with it.
    await ask.click();
    await expect(ask).toHaveAttribute('aria-checked', 'false');
    await expect.poll(async () => (await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionAsk).toBe(false);
    await expect(many).toHaveCount(0);
  });

  test('Premiere settings: a children\'s look explains why the ask is not offered', async ({ page, cards, db }) => {
    const card = await cards.create({ senderName: SENDER });
    await setPlan(db, card.id, 'premiere', { theme: 'dino' });
    await asOwner(page, card);
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Premiere settings' }).click();
    const sheet = page.getByRole('dialog', { name: 'Premiere settings' });
    const ask = sheet.getByRole('switch', { name: /to record a reaction for you/ });
    await expect(ask).toBeVisible();
    await expect(ask).toBeDisabled();
    await expect(sheet.getByRole('checkbox', { name: /is 18 or older/ })).toHaveCount(0);
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionAsk).toBeFalsy();
  });
});
