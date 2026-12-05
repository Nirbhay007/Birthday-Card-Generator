/**
 * Card-page steps the openings and scenes specs share: the owner flag, the
 * gift and the candles, the create form's first step, and the card APIs a
 * recipient's browser calls.
 */
const { expect } = require('@playwright/test');

/** Mark this browser as the card's creator (the dock, the edit token). Call before page.goto. */
async function asOwner(page, card) {
  await page.addInitScript(
    ({ id, token }) => {
      localStorage.setItem(`bgen_owner_${id}`, '1');
      if (token) localStorage.setItem(`bgen_edit_token_${id}`, token);
    },
    { id: card.id, token: card.editToken }
  );
}

/** The gift button every gate has, whatever the opening: the e2e contract. */
function giftButton(page, name) {
  return page.getByRole('button', { name: `Open birthday surprise for ${name}` });
}

/** The 'Happy Birthday' heading the open card moves focus to. */
function openHeading(page) {
  return page.getByRole('heading', { name: 'Happy Birthday', exact: true });
}

/** Open the gift and put the candles out (the same steps as card-experience.spec.js). */
async function openAndBlow(page, name) {
  await giftButton(page, name).click();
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

/** The demo Premiere card may open on its rehearsal countdown first. */
async function skipCountdownIfShown(page, name) {
  const skip = page.getByRole('button', { name: /Skip the countdown/ });
  await expect(giftButton(page, name).or(skip)).toBeVisible({ timeout: 20_000 });
  if (await skip.isVisible()) await skip.click();
}

/** Collect the URLs a page requests, to prove what a card did or did not load. */
function recordRequests(page) {
  const urls = [];
  page.on('request', (request) => urls.push(request.url()));
  return urls;
}

function isoDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
}

/** A clean create form: no draft, no stored session. */
async function startFresh(page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
}

/** Create form, step one (who), then Continue. */
async function fillWho(page, { name, age = '29', sender = 'QA Bot', daysAhead = 7 }) {
  await page.locator('#recipientName').fill(name);
  await page.locator('#birthdayDate').fill(isoDate(daysAhead));
  await page.locator('#age').fill(age);
  await page.locator('#senderName').fill(sender);
  await page.getByRole('button', { name: /^Continue/ }).click();
}

/** PATCH /api/birthday/[id] with the edit token. -> the raw response. */
function patchCard(request, ip, id, token, data) {
  return request.patch(`/api/birthday/${id}`, {
    headers: { 'x-forwarded-for': ip, 'x-edit-token': token },
    data,
  });
}

/** The card API (what a recipient's browser fetches); `token` makes it the owner's. -> the parsed body. */
async function getCardApi(request, id, token) {
  const res = await request.get(`/api/birthday/${id}`, {
    headers: token ? { 'x-edit-token': token } : {},
  });
  expect(res.status()).toBe(200);
  return res.json();
}

/** The server-rendered HTML of a card page, as a recipient's browser first receives it. */
async function getCardHtml(request, id) {
  const res = await request.get(`/b/${id}`);
  expect(res.status()).toBe(200);
  return res.text();
}

module.exports = {
  asOwner,
  giftButton,
  openHeading,
  openAndBlow,
  skipCountdownIfShown,
  recordRequests,
  isoDate,
  startFresh,
  fillWho,
  patchCard,
  getCardApi,
  getCardHtml,
};
