/**
 * "Their song", on screen: the owner's studio from the five questions to the
 * record on the turntable, and what the recipient sees on the card.
 *
 * Runs against the mock music and mock lyric providers set in qa/env.js (a
 * 20 second WAV after SONG_MOCK_DELAY_MS = 1500 ms; 18 mock lyric lines) and
 * buys through the keyless test branch (no money moves). A keyed QA run makes
 * the order route answer 503 testMode for the page (mockUnconfiguredCheckout),
 * exactly like pass-v2.spec.js.
 *
 * Test hooks (data-song-*): studio, view (brief | lyrics | booth | reveal |
 * removed | forbidden | ...), brief, name, next, lyrics, record, consent, pay,
 * price, booth, reveal, play, oncard, publish, retake, delete,
 * delete-confirm, download, sing, line, card, start, intent. Everything else
 * is a role or a visible label.
 *
 * The API contract (limits, refusals, queue, cron, webhook) is in
 * songs-api.spec.js; the pure modules in songs-unit.spec.js.
 */
const { songTest: test } = require('../qa/helpers/songs');
const { expect } = require('../qa/fixtures/test');
const { ownerInit, mockUnconfiguredCheckout, call, freshIp } = require('../qa/helpers/songs');
const { asOwner, giftButton, startFresh, isoDate } = require('../qa/helpers/cardflow');

const studio = (page) => page.locator('[data-song-studio]');
const hook = (page, name) => page.locator(`[data-song-${name}]`);
const viewIs = (page, view, timeout = 30_000) => expect(studio(page)).toHaveAttribute('data-song-view', view, { timeout });

const MONEY = /[₹$€£]|\bRs\.?\b|\bINR\b|\bUSD\b|\bprice\b|\bbuy\b|\bupgrade\b|\bunlock\b/i;

/** The five questions with the answers of qa/helpers/songs.js BRIEF; leaves the form on its last step. */
async function answerBrief(page, { name = 'Saanvi', relationship = 'Friend', facts = ['loves chai', 'always late'], genre = 'Pop', tone = 'Sweet', language = 'English', voice = 'Female voice' } = {}) {
  await expect(hook(page, 'brief')).toBeVisible();
  await hook(page, 'name').fill(name);
  await hook(page, 'next').click();
  await page.getByRole('radiogroup', { name: 'Your relationship' }).getByRole('radio', { name: relationship, exact: true }).click();
  await hook(page, 'next').click();
  for (const [i, fact] of facts.entries()) await page.getByLabel(`Thing ${i + 1}`).fill(fact);
  await hook(page, 'next').click();
  await page.getByRole('radiogroup', { name: 'Style' }).getByRole('radio', { name: new RegExp(`^${genre}`) }).click();
  await page.getByRole('radiogroup', { name: 'Mood' }).getByRole('radio', { name: tone, exact: true }).click();
  await hook(page, 'next').click();
  await page.getByRole('radiogroup', { name: 'Sung in' }).getByRole('radio', { name: new RegExp(`^${language}`) }).click();
  await page.getByRole('radiogroup', { name: 'Singer' }).getByRole('radio', { name: voice, exact: true }).click();
}

test.describe('their song: the studio', () => {
  test('only the card owner gets in; anyone else is told to use the phone it was made on', async ({ page, song }) => {
    const card = await song.card();
    await page.goto(`/songs/studio/${card.id}`, { waitUntil: 'domcontentloaded' });
    await viewIs(page, 'forbidden');
    await expect(hook(page, 'brief')).toHaveCount(0);
    // A wrong key in the browser is no better.
    await page.addInitScript((id) => localStorage.setItem(`bgen_edit_token_${id}`, 'not-the-key'), card.id);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await viewIs(page, 'forbidden');
    await expect(page.getByRole('link', { name: /support|contact|help/i }).first()).toBeVisible();
  });

  test('the five questions refuse an empty name, offer the card\'s relationship, and go back without losing answers', async ({ page, song }) => {
    const card = await song.card();
    await ownerInit(page, card);
    await page.goto(`/songs/studio/${card.id}`, { waitUntil: 'domcontentloaded' });
    await viewIs(page, 'brief');

    await hook(page, 'name').fill('');
    await hook(page, 'next').click();
    await expect(page.getByText('Please fill this in')).toBeVisible();
    await expect(hook(page, 'name')).toBeVisible();

    await hook(page, 'name').fill('Saanvi');
    await hook(page, 'next').click();
    await expect(page.getByRole('heading', { name: /How do you know Saanvi\?/ })).toBeVisible();
    // The card's own relationship ("Friend") is offered, not forced.
    const relationship = page.getByRole('radiogroup', { name: 'Your relationship' });
    await expect(relationship.getByRole('radio', { name: 'Friend', exact: true })).toBeChecked();
    await relationship.getByRole('radio', { name: 'Best friend', exact: true }).click();
    await expect(relationship.getByRole('radio', { name: 'Friend', exact: true })).not.toBeChecked();
    await hook(page, 'next').click();
    await expect(page.getByRole('heading', { name: /Three things only you know about Saanvi/ })).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('radio', { name: 'Best friend', exact: true })).toBeChecked();
    // Nothing has been written or charged: no song exists yet.
    expect(await song.api.list(card).then((r) => r.body.song)).toBeNull();
  });

  test('the studio speaks Hindi on request, and remembers it', async ({ page, song }) => {
    const card = await song.card();
    await ownerInit(page, card);
    await page.goto(`/songs/studio/${card.id}`, { waitUntil: 'domcontentloaded' });
    await viewIs(page, 'brief');
    await expect(page.getByRole('heading', { name: 'Who is the song for?' })).toBeVisible();
    await page.getByRole('button', { name: 'हिंदी' }).click();
    await expect(page.getByRole('heading', { name: 'यह गाना किसके लिए है?' })).toBeVisible();
    await expect(studio(page)).toHaveAttribute('lang', 'hi');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'यह गाना किसके लिए है?' })).toBeVisible();
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Who is the song for?' })).toBeVisible();
  });

  test('from the first question to a song on the card, then a second take, a switch and a delete @critical', async ({ page, song, db }) => {
    test.setTimeout(240_000);
    const card = await song.card();
    await ownerInit(page, card);
    await mockUnconfiguredCheckout(page);
    await page.goto(`/songs/studio/${card.id}`, { waitUntil: 'domcontentloaded' });
    await viewIs(page, 'brief');

    // Questions, then free lyrics.
    await answerBrief(page);
    await expect(hook(page, 'next')).toContainText('Write the lyrics');
    await hook(page, 'next').click();
    await viewIs(page, 'lyrics', 60_000);
    const lyrics = hook(page, 'lyrics');
    await expect(lyrics).toBeVisible();
    await expect.poll(async () => (await lyrics.innerText()).split('\n').filter(Boolean).length).toBeGreaterThan(8);
    // Writing the lyrics is free: a draft exists, nothing is consented to, bought or sung yet.
    const draft = await db.song.findFirst({ where: { pageId: card.id } });
    expect(draft).toMatchObject({ status: 'draft', consentAt: null, paidAt: null });
    expect(draft.lyrics).toBeTruthy();
    expect(await db.songTake.count({ where: { songId: draft.id } })).toBe(0);

    // Record: the price, the consent, then the purchase (test mode).
    await hook(page, 'record').click();
    await expect(hook(page, 'price')).toBeVisible();
    await expect(hook(page, 'pay')).toBeVisible();
    await hook(page, 'pay').click();
    await expect(hook(page, 'consent')).toHaveAttribute('aria-invalid', 'true');
    expect((await db.song.findUnique({ where: { id: draft.id } })).status).toBe('draft');
    await hook(page, 'consent').check();
    await hook(page, 'pay').click();

    // The booth, then the reveal. Take 1 goes on the card by itself.
    await viewIs(page, 'booth', 30_000);
    await expect(hook(page, 'booth')).toBeVisible();
    await viewIs(page, 'reveal', 120_000);
    await expect(hook(page, 'reveal')).toBeVisible();
    await expect(hook(page, 'oncard')).toBeVisible({ timeout: 30_000 });
    const paid = await db.song.findUnique({ where: { id: draft.id } });
    expect(paid).toMatchObject({ status: 'paid' });
    expect(paid.consentAt).toBeTruthy();
    expect(paid.paidAt).toBeTruthy();
    const takes = await db.songTake.findMany({ where: { songId: draft.id }, orderBy: { n: 'asc' } });
    expect(takes.map((t) => [t.n, t.status])).toEqual([[1, 'ready']]);
    expect(paid.publishedTakeId).toBe(takes[0].id);
    const order = await db.premiumOrder.findFirst({ where: { songId: draft.id } });
    expect(order).toMatchObject({ tier: 'song', status: 'paid' });
    expect(order.orderId).toMatch(/^test_song_[0-9a-f]{16}$/);

    // Play it on the turntable.
    const audio = page.locator('[data-song-player] audio');
    await expect.poll(() => audio.evaluate((el) => el.readyState)).toBeGreaterThan(0);
    await hook(page, 'play').click();
    await expect.poll(() => audio.evaluate((el) => !el.paused && el.currentTime > 0)).toBe(true);
    await hook(page, 'play').click();
    await expect.poll(() => audio.evaluate((el) => el.paused)).toBe(true);
    // The retake line reads as one sentence (no repeated word).
    expect(await hook(page, 'retake').innerText()).not.toMatch(/\b(\w+)\s+\1\b/i);
    await expect(hook(page, 'download')).toHaveAttribute('href', /\?dl=1$|[?&]dl=1/);

    // Sing along: the lines are there, and at most one is active at a time.
    await hook(page, 'sing').click();
    const lines = page.locator('[data-song-line]');
    await expect(lines.first()).toBeVisible();
    expect(await lines.count()).toBeGreaterThan(8);
    // Never more than one line is current (none during the intro).
    expect(await page.locator('[data-song-line][data-active="true"]').count()).toBeLessThanOrEqual(1);
    await page.keyboard.press('Escape');
    await expect(lines.first()).toHaveCount(0);

    // Take 2: edit a line, record again. No second payment.
    await hook(page, 'retake').click();
    await viewIs(page, 'lyrics');
    await expect(hook(page, 'record')).toContainText('Record take 2');
    const orders = await db.premiumOrder.count({ where: { songId: draft.id } });
    await hook(page, 'record').click();
    await viewIs(page, 'booth', 30_000);
    await viewIs(page, 'reveal', 120_000);
    expect(await db.premiumOrder.count({ where: { songId: draft.id } })).toBe(orders);
    const both = await db.songTake.findMany({ where: { songId: draft.id }, orderBy: { n: 'asc' } });
    expect(both.map((t) => [t.n, t.status])).toEqual([[1, 'ready'], [2, 'ready']]);
    // No third take is offered.
    await expect(hook(page, 'retake')).toHaveCount(0);

    // Put take 2 on the card, then back to take 1.
    const takeGroup = page.getByRole('radiogroup', { name: /Take/ });
    await expect(takeGroup).toBeVisible();
    await takeGroup.getByRole('radio', { name: /^Take 2/ }).click();
    await hook(page, 'publish').click();
    await expect(hook(page, 'oncard')).toContainText('Take 2');
    await expect.poll(async () => (await db.song.findUnique({ where: { id: draft.id } })).publishedTakeId).toBe(both[1].id);
    await takeGroup.getByRole('radio', { name: /^Take 1/ }).click();
    await hook(page, 'publish').click();
    await expect.poll(async () => (await db.song.findUnique({ where: { id: draft.id } })).publishedTakeId).toBe(both[0].id);

    // Delete it for good: asked twice, then the card is the way out.
    await hook(page, 'delete').click();
    await hook(page, 'delete-confirm').click();
    await viewIs(page, 'removed');
    await expect.poll(async () => (await db.song.findUnique({ where: { id: draft.id } })).status).toBe('deleted');
    const gone = await db.song.findUnique({ where: { id: draft.id } });
    expect(gone).toMatchObject({ brief: null, lyrics: null, publishedTakeId: null });
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).songUrl).toBeNull();
  });

  test('the songs landing finds the card this phone made and opens its studio', async ({ page, song }) => {
    const card = await song.card();
    await ownerInit(page, card);
    await page.goto('/songs', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await hook(page, 'start').first().click();
    await page.waitForURL(new RegExp(`/songs/studio/${card.id}\\?from=landing`), { timeout: 30_000 });
    await viewIs(page, 'brief');
  });

  test('"Their own song" on the create form sends the new card to its studio, free until recorded', async ({ page, song, cards }) => {
    test.setTimeout(150_000);
    const recipient = `Song ${Date.now().toString(36)}`;
    await startFresh(page);
    await page.locator('#recipientName').fill(recipient);
    await page.getByRole('radiogroup', { name: 'Relationship' }).getByRole('radio', { name: 'Best Friend', exact: true }).click();
    await page.locator('#birthdayDate').fill(isoDate(7));
    await page.locator('#age').fill('29');
    await page.locator('#senderName').fill('QA Bot');
    await page.getByRole('button', { name: /^Continue/ }).click();

    await expect(page.locator('#message')).toBeVisible();
    await page.locator('#message').fill('A short warm message for the song test.');
    const intent = hook(page, 'intent');
    await intent.scrollIntoViewIfNeeded();
    await expect(intent).toHaveAttribute('data-song-intent', 'off');
    await intent.click();
    await expect(intent).toHaveAttribute('data-song-intent', 'on');
    await page.getByRole('button', { name: /^Continue/ }).click();

    await expect(page.getByText(/Add favorite photos/i)).toBeVisible();
    await expect(page.getByText(/Next: write .* song/)).toBeVisible();
    await page.waitForTimeout(950);
    await page.getByRole('button', { name: /Generate Free Birthday Page/ }).click();
    await page.waitForURL(/\/songs\/studio\/[a-z0-9]+\?from=create/, { timeout: 60_000 });
    const id = new URL(page.url()).pathname.split('/').pop();
    cards.track(id);
    song.track(id);
    await viewIs(page, 'brief');
    // The studio starts from the card's own details.
    await expect(hook(page, 'name')).toHaveValue(recipient);
    // Nothing was bought or even drafted by getting here.
    const saved = await song.api.list({ id, editToken: (await page.evaluate((cardId) => localStorage.getItem(`bgen_edit_token_${cardId}`), id)) });
    expect(saved.body.song).toBeNull();
  });
});

test.describe('their song: on the card', () => {
  test('the recipient gets the song with a way to sing along and save it, and never sees a price', async ({ page, song }) => {
    const card = await song.card();
    const { song: ready } = await song.paid(card);
    expect(ready.publishedTakeId).toBeTruthy();
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await giftButton(page, card.payload.recipientName).click();
    const songCard = hook(page, 'card');
    await expect(songCard).toBeVisible({ timeout: 30_000 });
    await expect(songCard.getByRole('link', { name: /MP3|Save|Download/i })).toHaveAttribute('href', /dl=1/);
    await expect(hook(page, 'sing')).toBeVisible();
    // Honest selling: whoever opens the card is not shown what the song cost, nor offered to buy anything.
    expect(await songCard.innerText()).not.toMatch(MONEY);
    await hook(page, 'sing').click();
    const lines = page.locator('[data-song-line]');
    await expect(lines.first()).toBeVisible();
    expect(await lines.count()).toBeGreaterThan(8);
    // Never more than one line is current (none during the intro).
    expect(await page.locator('[data-song-line][data-active="true"]').count()).toBeLessThanOrEqual(1);
    await expect(page.locator('body')).not.toContainText(/₹\s?\d|\$\s?\d/);
    await page.keyboard.press('Escape');
    await expect(lines.first()).toHaveCount(0);
  });

  test('the owner opens their own card with a song and finds the studio, not a purchase', async ({ page, song }) => {
    const card = await song.card();
    await song.paid(card);
    await asOwner(page, card);
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('link', { name: /song/i }).first()).toBeVisible();
  });

  test('a song that was deleted leaves the card as if it had never been there', async ({ page, song, request }) => {
    const card = await song.card();
    const { song: ready } = await song.paid(card);
    const removed = await song.api.remove(card, ready.id);
    expect(removed.status).toBe(200);
    await page.goto(`/b/${card.id}`, { waitUntil: 'domcontentloaded' });
    await giftButton(page, card.payload.recipientName).click();
    await expect(page.getByRole('heading', { name: 'Happy Birthday', exact: true })).toBeVisible();
    await expect(hook(page, 'card')).toHaveCount(0);
    const api = await call(request, 'GET', `/api/birthday/${card.id}`, { ip: freshIp() });
    expect(api.text).not.toContain('songUrl');
  });
});
