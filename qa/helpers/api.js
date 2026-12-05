const crypto = require('node:crypto');
const { expect } = require('@playwright/test');
const { BASE_URL, uniqueSuffix } = require('../env');

const PHOTO_URL = `${BASE_URL}/sample-memory.jpg`;

function cardPayload(overrides = {}) {
  const suffix = uniqueSuffix();
  return {
    recipientName: `QA E2E ${suffix}`,
    birthdayDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10),
    message: `Automated QA birthday message ${suffix}`,
    theme: 'elegant',
    music: 'classic',
    age: 29,
    senderName: 'QA Bot',
    relationship: 'Friend',
    ...overrides,
  };
}

async function createCard(request, ip, overrides = {}) {
  const payload = cardPayload(overrides);
  const res = await request.post('/api/birthday', {
    headers: { 'x-forwarded-for': ip },
    data: payload,
  });
  const body = await res.json().catch(() => ({}));

  if (!res.ok() || !body.success || !body.id) {
    throw new Error(
      `createCard failed (${res.status()}): ${body.error || JSON.stringify(body)}`
    );
  }

  return {
    id: body.id,
    editToken: body.editToken,
    payload,
  };
}

async function deleteCards(db, ids) {
  const list = [...new Set(ids)].filter(Boolean);
  if (list.length === 0) return;

  await db.shareEvent.deleteMany({ where: { pageId: { in: list } } });
  await db.premiumOrder.deleteMany({ where: { pageId: { in: list } } });
  await db.birthdayPage.deleteMany({ where: { id: { in: list } } });
}

async function getPage(db, id) {
  return db.birthdayPage.findUnique({
    where: { id },
    include: { photos: { orderBy: { order: 'asc' } } },
  });
}

async function getShareEvents(db, pageId) {
  return db.shareEvent.findMany({
    where: { pageId },
    orderBy: { createdAt: 'asc' },
  });
}

async function waitForShareCount(db, pageId, count, timeout = 12_000) {
  await expect
    .poll(() => db.shareEvent.count({ where: { pageId } }), { timeout })
    .toBe(count);
}

async function waitForShareEvent(db, pageId, match, timeout = 12_000) {
  await expect
    .poll(
      () =>
        db.shareEvent.count({
          where: { pageId, ...match },
        }),
      { timeout }
    )
    .toBeGreaterThan(0);
}

async function seedPaidPremiumOrder(db, overrides = {}) {
  const token = `unlock_${crypto.randomBytes(24).toString('hex')}`;
  const orderId = `qa_order_${uniqueSuffix()}`;

  await db.premiumOrder.create({
    data: {
      orderId,
      amount: 9900,
      currency: 'INR',
      status: 'paid',
      paidAt: new Date(),
      unlockToken: token,
      tier: 'universe',
      // Revamp-era universe keys are bound to their recipient (verifyKey
      // refuses an unbound key minted after the cutoff). Matches `to=QA Magic`.
      boundTo: (overrides.tier || 'universe') === 'universe' ? 'qa magic' : null,
      ...overrides,
    },
  });

  return { orderId, token };
}

/**
 * Grant a card tier through the keyless test-mode verify branch
 * (provider:'test'), exactly what the client does when the order route
 * answers 503 testMode. Returns the parsed body.
 */
async function testGrant(request, ip, pageId, tier = 'card_vip') {
  const res = await request.post('/api/premium/verify', {
    headers: { 'x-forwarded-for': ip },
    data: { provider: 'test', pageId, tier },
  });
  const body = await res.json().catch(() => ({}));
  if (res.status() !== 200 || !body.success) {
    throw new Error(`testGrant(${tier}) failed (${res.status()}): ${JSON.stringify(body)}`);
  }
  return body;
}

/** Minimal WebM/EBML header: enough for the upload route's audio checks. */
const TINY_WEBM = Buffer.from('1a45dfa3010000000000001f4286810142f7810142f2810442f381084282847765626d', 'hex');

/** Upload a tiny voice note through the real route (dev/QA local store). */
async function uploadVoice(request, ip) {
  const res = await request.post('/api/upload', {
    headers: { 'x-forwarded-for': ip },
    multipart: {
      kind: 'voice',
      file: { name: 'qa-voice.webm', mimeType: 'audio/webm', buffer: TINY_WEBM },
    },
  });
  const body = await res.json().catch(() => ({}));
  if (res.status() !== 200 || !body.success || !body.url) {
    throw new Error(`uploadVoice failed (${res.status()}): ${JSON.stringify(body)}`);
  }
  return body;
}

async function deletePremiumOrders(db, orderIds) {
  const list = [...new Set(orderIds)].filter(Boolean);
  if (list.length === 0) return;
  await db.premiumOrder.deleteMany({ where: { orderId: { in: list } } });
}

module.exports = {
  PHOTO_URL,
  cardPayload,
  createCard,
  deleteCards,
  getPage,
  getShareEvents,
  waitForShareCount,
  waitForShareEvent,
  seedPaidPremiumOrder,
  deletePremiumOrders,
  testGrant,
  uploadVoice,
  TINY_WEBM,
};
