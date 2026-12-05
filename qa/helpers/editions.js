/**
 * Helpers for the openings (editions) specs.
 */
const { expect } = require('@playwright/test');
const { testGrant } = require('./api');
const { giftButton, openHeading } = require('./cardflow');

/**
 * The five openings as a person sees them. `plan` is what the opening needs,
 * `tier` the test-mode grant that includes it, `live` the marker of its running
 * gate (present only at 'lite' or 'full' quality, once its chunk has loaded;
 * reduced motion shows the poster instead).
 */
const OPENINGS = [
  { id: 'classic', name: 'Gift box', tag: 'Free', plan: 'free', tier: null, live: null },
  { id: 'popup', name: 'Pop-up card', tag: 'VIP', plan: 'vip', tier: 'card_vip', live: '.pu-card' },
  { id: 'foil', name: 'Holo foil', tag: 'VIP', plan: 'vip', tier: 'card_vip', live: '.fl-card' },
  { id: 'plane', name: 'Paper plane', tag: 'Premiere', plan: 'premiere', tier: 'card_premiere', live: '.pl-card' },
  { id: 'stardust', name: 'Stardust', tag: 'Premiere', plan: 'premiere', tier: 'card_premiere', live: '.sd-gate' },
];

const PAID_OPENINGS = OPENINGS.filter((opening) => opening.tier);

/** City ids from src/data/places.v1.json (GeoNames). */
const CITY = { mumbai: 'g1275339', toronto: 'g6167865', pune: 'g1259229' };

/**
 * Requests only a card with an opening makes: the poster stylesheets and the
 * land map in public/editions, the opening's own chunk, and the host chunk.
 * A Gift box card must make none of them.
 */
const OPENING_REQUEST = /\/editions\/|editions_(?:popup|foil|plane|stardust)|EditionHost/i;

/**
 * Create a card through the real API with an opening, and unlock the plan it
 * needs through the dev test-mode grant (the same call the checkout makes when
 * no payment keys are set). `plan: false` leaves the card free.
 *
 *   createOpeningCard({ cards, request }, 'foil', { plan, from, to, ...payload })
 *     from / to  city ids for a Paper plane (CITY.mumbai ...)
 */
async function createOpeningCard({ cards, request }, id, { plan = true, from, to, ...overrides } = {}) {
  const opening = OPENINGS.find((o) => o.id === id);
  if (!opening) throw new Error(`Unknown opening: ${id}`);
  const card = await cards.create({
    ...(id !== 'classic' ? { edition: id } : {}),
    ...(from ? { fromPlaceId: from } : {}),
    ...(to ? { toPlaceId: to } : {}),
    ...overrides,
  });
  if (plan && opening.tier) await testGrant(request, cards.ip, card.id, opening.tier);
  return card;
}

/** Wait until the opening's own gate (not its poster) is on screen: its chunk has loaded. */
async function waitForLiveGate(page, id) {
  const opening = OPENINGS.find((o) => o.id === id);
  await expect(page.locator(`.ed-gate--${id} ${opening.live}`).first()).toBeAttached({ timeout: 30_000 });
}

/** Tap the gift and expect the open card: heading focused, message and candles present. */
async function openAndExpectCard(page, card, { timeout = 12_000 } = {}) {
  await giftButton(page, card.payload.recipientName).click();
  const heading = openHeading(page);
  await expect(heading).toBeVisible({ timeout });
  await expect(heading).toBeFocused();
  await expect(page.getByText(card.payload.message)).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Enable microphone to blow out virtual birthday candles' })
  ).toBeVisible();
}

/** The analytics events only a creator can cause; a recipient's visit must post none of them. */
const CREATOR_EDITION_EVENTS = ['create_edition_pick', 'edition_preview', 'edition_keep_click', 'place_pick'];

/** Event names this page posts to /api/support/track, in order. Call before page.goto. */
function recordTrackEvents(page) {
  const events = [];
  page.on('request', (request) => {
    if (request.method() !== 'POST' || !request.url().endsWith('/api/support/track')) return;
    try {
      events.push(JSON.parse(request.postData() || '{}').event);
    } catch {
      // A body that is not JSON is not an event.
    }
  });
  return events;
}

/** Force the openings' quality ('still' | 'lite' | 'full'); the hook capability.js reads. Call before page.goto. */
async function forceQuality(page, quality) {
  await page.addInitScript((value) => {
    window.__bgenQuality = value;
  }, quality);
}

/**
 * Make the browser behave like iOS Safari about motion access: requestPermission
 * exists, counts its calls in window.__tiltAsks and grants. Call before page.goto.
 */
async function stubTiltPermission(page) {
  await page.addInitScript(() => {
    window.__tiltAsks = 0;
    if (typeof DeviceOrientationEvent === 'undefined') return;
    DeviceOrientationEvent.requestPermission = () => {
      window.__tiltAsks += 1;
      return Promise.resolve('granted');
    };
  });
}

function tiltAsks(page) {
  return page.evaluate(() => window.__tiltAsks || 0);
}

/** A device orientation reading, as a phone's sensor would deliver it. */
function sendOrientation(page, { alpha = 0, beta, gamma }) {
  return page.evaluate(
    (reading) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', reading)),
    { alpha, beta, gamma }
  );
}

/** The light an opening's gate is lit by ({ x, y } from --ed-tx / --ed-ty), or null while the variables are unset. */
function lightOf(page, id) {
  return page.locator(`.ed-gate--${id}`).evaluate((el) => {
    const x = parseFloat(el.style.getPropertyValue('--ed-tx'));
    const y = parseFloat(el.style.getPropertyValue('--ed-ty'));
    return Number.isNaN(x) || Number.isNaN(y) ? null : { x, y };
  });
}

module.exports = {
  OPENINGS,
  PAID_OPENINGS,
  CITY,
  OPENING_REQUEST,
  CREATOR_EDITION_EVENTS,
  recordTrackEvents,
  forceQuality,
  stubTiltPermission,
  tiltAsks,
  sendOrientation,
  lightOf,
  createOpeningCard,
  waitForLiveGate,
  openAndExpectCard,
};
