/**
 * "Their song" helpers for the QA specs (songs-api, songs, social-api).
 *
 * Everything here talks to the real routes of the QA server with the owner's
 * edit token, against the mock music and mock lyric providers set in
 * qa/env.js (mock take: a 20 second WAV after SONG_MOCK_DELAY_MS = 1500 ms,
 * even word timings). Nothing reaches ElevenLabs, MiniMax or Claude.
 *
 * Rate limits to keep in mind (src/lib/rateLimit.js, in-memory in QA, keyed by
 * the x-forwarded-for network):
 *   RL_SONG   6 / 60 s   draft, rewrite, PATCH, take: ONE shared bucket per IP
 *   RL_PUBLIC 120 / 60 s polls and lists
 *   RL_WRITE  30 / 60 s  publish, delete
 * A test that needs more than six song writes passes `ip` to use a fresh bucket
 * (`freshIp()`); the per-network "5 songs a day" cap counts by the same IP.
 *
 * The `song` fixture (songTest) deletes every Song and SongTake of the cards it
 * saw after the test; the Song tables have no foreign keys, so deleting the
 * card alone would leave them behind.
 */

const crypto = require('node:crypto');
const base = require('../fixtures/test');
const { BASE_URL } = require('../env');

const { expect } = base;

/** A brief the validator accepts (English, pop, an adult). */
const BRIEF = Object.freeze({
  name: 'Saanvi',
  sayAs: 'Saan-vee',
  relationship: 'friend',
  age: 29,
  facts: ['loves chai', 'always late'],
  genre: 'pop',
  tone: 'sweet',
  voice: 'female',
  language: 'en',
});

function briefOf(overrides = {}) {
  return { ...BRIEF, facts: [...BRIEF.facts], ...overrides };
}

/** A network address no other test uses (its own rate-limit buckets and daily song cap). */
function freshIp() {
  const octet = () => 1 + Math.floor(Math.random() * 250);
  return `10.${60 + Math.floor(Math.random() * 100)}.${octet()}.${octet()}`;
}

/** Authorization for the internal cron/queue routes, when this run has a CRON_SECRET. */
function cronHeaders() {
  const secret = (process.env.CRON_SECRET || '').trim();
  return secret ? { authorization: `Bearer ${secret}` } : {};
}

/**
 * One call to the QA server. → { status, body, headers }. `body` is the parsed
 * JSON ({} when the answer is not JSON). `token` is sent as x-edit-token.
 */
async function call(request, method, url, { ip, token, data, headers = {} } = {}) {
  const res = await request.fetch(url, {
    method,
    headers: {
      ...(ip ? { 'x-forwarded-for': ip } : {}),
      ...(token ? { 'x-edit-token': token } : {}),
      ...headers,
    },
    ...(data !== undefined ? { data } : {}),
    failOnStatusCode: false,
  });
  const text = await res.text();
  let body = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = {};
  }
  return { status: res.status(), body, headers: res.headers(), text };
}

/** The pieces of the owner API, bound to one request context and one default IP. */
function ownerApi(request, defaultIp) {
  const pick = (card, opts = {}) => ({ ip: opts.ip || defaultIp, token: opts.token === undefined ? card.editToken : opts.token });
  return {
    list: (card, opts) => call(request, 'GET', `/api/songs?cardId=${card.id}`, pick(card, opts)),
    draft: (card, brief = BRIEF, opts) => call(request, 'POST', '/api/songs', { ...pick(card, opts), data: { cardId: card.id, brief } }),
    get: (card, songId, opts) => call(request, 'GET', `/api/songs/${songId}`, pick(card, opts)),
    patch: (card, songId, data, opts) => call(request, 'PATCH', `/api/songs/${songId}`, { ...pick(card, opts), data }),
    rewrite: (card, songId, nudge, opts) => call(request, 'POST', `/api/songs/${songId}/lyrics`, { ...pick(card, opts), data: { nudge } }),
    takes: (card, songId, opts) => call(request, 'POST', `/api/songs/${songId}/takes`, { ...pick(card, opts), data: {} }),
    publish: (card, songId, takeId, opts) => call(request, 'POST', `/api/songs/${songId}/publish`, { ...pick(card, opts), data: { takeId } }),
    remove: (card, songId, opts) => call(request, 'DELETE', `/api/songs/${songId}`, pick(card, opts)),
    /** The keyless test purchase (provider 'test'); the studio does the same when checkout answers 503 testMode. */
    pay: (card, songId, extra = {}, opts) =>
      call(request, 'POST', '/api/premium/verify', { ...pick(card, opts), data: { provider: 'test', tier: 'song', songId, pageId: card.id, ...extra } }),
    order: (card, songId, extra = {}, opts) =>
      call(request, 'POST', '/api/premium/order', { ...pick(card, opts), data: { tier: 'song', region: 'IN', songId, pageId: card.id, ...extra } }),
    card: (card, opts = {}) => call(request, 'GET', `/api/birthday/${card.id}`, { ip: opts.ip || defaultIp, token: opts.token }),
  };
}

/** Poll until `check(song)` answers truthy; returns the last song view. Never sleeps longer than the timeout. */
async function pollSong(api, card, songId, check, { timeout = 30_000, interval = 600, ip } = {}) {
  const deadline = Date.now() + timeout;
  let last = null;
  for (;;) {
    const res = await api.get(card, songId, { ip });
    if (res.status === 200 && res.body.song) {
      last = res.body.song;
      if (check(last)) return last;
    }
    if (Date.now() > deadline) {
      throw new Error(`song ${songId} never reached the state (status ${res.status}): ${JSON.stringify(last || res.body).slice(0, 400)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

const takeOf = (song, n) => (song?.takes || []).find((t) => t.n === n) || null;

/** Remove every Song, SongTake and test song order of these cards (the song tables have no foreign keys). */
async function deleteSongs(db, cardIds) {
  const ids = [...new Set(cardIds)].filter(Boolean);
  if (!ids.length) return;
  const songs = await db.song.findMany({ where: { pageId: { in: ids } }, select: { id: true } });
  const songIds = songs.map((s) => s.id);
  if (songIds.length) {
    await db.songTake.deleteMany({ where: { songId: { in: songIds } } });
    await db.premiumOrder.deleteMany({ where: { songId: { in: songIds } } });
    await db.song.deleteMany({ where: { id: { in: songIds } } });
  }
}

/**
 * The `song` fixture: a kit bound to the test's request context and IP.
 *   song.api                 the owner API (see ownerApi)
 *   song.card(overrides)     a new card (tracked for cleanup)
 *   song.draft(card, brief)  open a draft; throws unless it answers 200 → song view
 *   song.paid(card, opts)    draft + consent + test purchase; waits for take 1 → { song, take }
 *   song.untilReady(card, song, n)  poll until take n is ready → song view
 *   song.cleanup()
 */
function makeSongKit({ request, db, cards, ip }) {
  const api = ownerApi(request, ip);
  const touched = new Set();

  const kit = {
    api,
    ip,
    track(cardId) {
      touched.add(cardId);
      return cardId;
    },
    async card(overrides = {}) {
      const card = await cards.create(overrides);
      touched.add(card.id);
      return card;
    },
    async draft(card, brief = BRIEF, opts) {
      touched.add(card.id);
      const res = await api.draft(card, brief, opts);
      expect(res.status, `draft answered ${res.status}: ${JSON.stringify(res.body)}`).toBe(200);
      expect(res.body.success).toBe(true);
      return res.body.song;
    },
    /** Tick the consent box (what the studio does before it opens checkout). */
    async consent(card, songId, opts) {
      const res = await api.patch(card, songId, { consent: true }, opts);
      expect(res.status, `consent answered ${res.status}: ${JSON.stringify(res.body)}`).toBe(200);
      return res.body.song;
    },
    async untilReady(card, song, n = 1, opts = {}) {
      return pollSong(api, card, song.id || song, (s) => takeOf(s, n)?.status === 'ready', opts);
    },
    async paid(card, { brief = BRIEF, ip: useIp, waitReady = true } = {}) {
      const song = await kit.draft(card, brief, { ip: useIp });
      await kit.consent(card, song.id, { ip: useIp });
      const pay = await api.pay(card, song.id, {}, { ip: useIp });
      expect(pay.status, `test purchase answered ${pay.status}: ${JSON.stringify(pay.body)}`).toBe(200);
      expect(pay.body).toMatchObject({ success: true, testMode: true, tier: 'song', songId: song.id });
      const view = waitReady ? await kit.untilReady(card, song, 1, { ip: useIp }) : (await api.get(card, song.id, { ip: useIp })).body.song;
      return { song: view, take: takeOf(view, 1), orderId: pay.body.orderId };
    },
    async cleanup() {
      await deleteSongs(db, [...touched]);
      touched.clear();
    },
  };
  return kit;
}

/** `test` with a `song` fixture added (it tears down before `cards`, so rows go before their card). */
const songTest = base.test.extend({
  song: async ({ db, request, cards, ip }, use) => {
    const kit = makeSongKit({ request, db, cards, ip });
    await use(kit);
    await kit.cleanup();
  },
});

/**
 * Turn a draft into a PAID song with one queued, never-started take, written
 * straight to the database (no queue, no inline run), for tests that drive
 * /api/songs/run themselves. `view` is the draft's song view (brief + lyrics).
 * → { song, take } (the rows)
 */
async function seedQueuedTake(db, view) {
  const { buildSpec } = require('../../src/lib/songs/styles.js');
  const song = await db.song.update({
    where: { id: view.id },
    data: { status: 'paid', consentAt: new Date(), paidAt: new Date(), orderId: `qa_seed_${crypto.randomBytes(6).toString('hex')}` },
  });
  const take = await db.songTake.create({
    data: { songId: song.id, n: 1, status: 'queued', spec: { ...buildSpec({ brief: view.brief, lyrics: view.lyrics }), lyrics: view.lyrics } },
  });
  return { song, take };
}

/**
 * Move today's SongUsage counter by `delta` for the duration of `fn`, then move
 * it back by the same amount. Relative, so a draft another worker writes in the
 * meantime is never lost. The counters are global to the QA database: keep the
 * window to a single request.
 */
async function withUsageShift(db, field, delta, fn) {
  const day = new Date().toISOString().slice(0, 10);
  await db.songUsage.createMany({ data: [{ day }], skipDuplicates: true });
  await db.songUsage.update({ where: { day }, data: { [field]: { increment: delta } } });
  try {
    return await fn();
  } finally {
    await db.songUsage.updateMany({ where: { day, [field]: { gte: delta } }, data: { [field]: { decrement: delta } } });
  }
}

/** The Razorpay webhook secret the QA server was started with, or '' (then signed-webhook tests skip). */
function webhookSecret() {
  const env = require('../env');
  return String(env.WEBHOOK_SECRET || process.env.QA_RAZORPAY_WEBHOOK_SECRET || '').trim();
}

/** POST a Razorpay-signed webhook event to the QA server. */
async function postWebhook(request, event, ip) {
  const secret = webhookSecret();
  const raw = JSON.stringify(event);
  const signature = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const res = await request.fetch('/api/premium/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature, ...(ip ? { 'x-forwarded-for': ip } : {}) },
    data: raw,
    failOnStatusCode: false,
  });
  return { status: res.status(), headers: res.headers(), body: await res.json().catch(() => ({})) };
}

/** The sign-in a browser needs to be a card's owner: set before any page script runs. */
async function ownerInit(page, card) {
  await page.addInitScript(
    ({ id, token }) => {
      localStorage.setItem(`bgen_owner_${id}`, '1');
      localStorage.setItem(`bgen_edit_token_${id}`, token);
    },
    { id: card.id, token: card.editToken },
  );
}

/**
 * A keyed QA run (Razorpay test keys present) would open the real test-mode
 * checkout. The song studio buys through the keyless test branch (the order
 * route answers 503 testMode, then /api/premium/verify provider 'test'), so
 * keyed runs make the order route answer that way for this page.
 */
async function mockUnconfiguredCheckout(page) {
  if (!require('../env').RAZORPAY_ENABLED) return;
  await page.route('**/api/premium/order', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ success: false, testMode: true, error: 'Live payments are not connected yet.' }),
    })
  );
}

/** Absolute URL of a same-origin path on the QA server. */
const absolute = (path) => new URL(path, BASE_URL).toString();

module.exports = {
  BRIEF,
  briefOf,
  freshIp,
  cronHeaders,
  call,
  ownerApi,
  pollSong,
  takeOf,
  deleteSongs,
  makeSongKit,
  songTest,
  seedQueuedTake,
  withUsageShift,
  webhookSecret,
  postWebhook,
  ownerInit,
  mockUnconfiguredCheckout,
  absolute,
};
