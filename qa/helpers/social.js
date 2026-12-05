/**
 * Social helpers for the QA specs (social-api, reaction-replay, party-room):
 * reaction replay (the recipient films a reaction, the owner watches it) and
 * the live party room (Group cards).
 *
 * Everything here talks to the real routes of the QA server. Clips are stored
 * in a temp directory (src/lib/reactionStore.js, never R2 in QA). Tickets and
 * party tokens are HMAC-signed with MEDIA_TOKEN_SECRET (qa/env.js), the same
 * value the Next server and the party dev worker read.
 *
 * Rate limits to keep in mind (src/lib/rateLimit.js, in-memory in QA, keyed by
 * the x-forwarded-for network):
 *   RL_PUBLIC 120 / 60 s   ticket, list, media, party status
 *   RL_UPLOAD  30 / 60 s   clip upload
 *   RL_WRITE   30 / 60 s   social settings, delete, party join
 * A test that needs many calls passes a `freshIp()` of its own.
 *
 * Reaction rows cascade with the card (Reaction.page onDelete Cascade), so the
 * standard `cards` fixture cleans them. The clip files in the temp directory
 * are swept by `removeAllClips` (the specs call it) and by the daily cleanup.
 */

const crypto = require('node:crypto');
const { MEDIA_TOKEN_SECRET, PARTY_PORT } = require('../env');
const { call, freshIp } = require('./songs');

// What each paid plan sets on the card row (src/lib/pricing.js TIERS[...].grants).
const PLAN_GRANTS = Object.freeze({
  vip: { isVip: true, isVipPro: true, isGroup: false, plan: 'vip' },
  premiere: { isVip: true, isVipPro: true, isGroup: false, plan: 'premiere' },
  group: { isVip: true, isVipPro: true, isGroup: true, plan: 'group' },
});

/** Put a card on a paid plan directly in the QA database (no checkout, no rate limit). */
async function setPlan(db, pageId, plan, extra = {}) {
  const grants = PLAN_GRANTS[plan];
  if (!grants) throw new Error(`setPlan: unknown plan "${plan}"`);
  await db.birthdayPage.update({ where: { id: pageId }, data: { ...grants, ...extra } });
}

/** The signing secret of this run; the Next server and the party worker use the same one. */
function mediaSecret() {
  return process.env.QA_MEDIA_TOKEN_SECRET || MEDIA_TOKEN_SECRET;
}

// ── Clip bytes (src/lib/reactions.js sniffVideo reads the first bytes) ───────

/** One ISO BMFF box: 4-byte size, 4-byte type, payload. */
function box(type, payload = Buffer.alloc(0)) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const out = Buffer.alloc(8 + body.length);
  out.writeUInt32BE(out.length, 0);
  out.write(type, 4, 'latin1');
  body.copy(out, 8);
  return out;
}

/** A small valid-looking MP4: ftyp first, moov early, then `size` bytes of mdat. */
function mp4Clip(size = 4096) {
  const ftyp = box('ftyp', Buffer.concat([Buffer.from('isom'), Buffer.from([0, 0, 2, 0]), Buffer.from('isomiso2avc1mp41')]));
  const moov = box('moov', Buffer.alloc(100));
  const mdat = box('mdat', crypto.randomBytes(Math.max(16, size - ftyp.length - moov.length - 8)));
  return Buffer.concat([ftyp, moov, mdat]);
}

/** Fragmented MP4 (a MediaRecorder stream): ftyp then moof. */
function fragmentedMp4() {
  return Buffer.concat([box('ftyp', Buffer.alloc(16)), box('moof', Buffer.alloc(40)), box('mdat', Buffer.alloc(64, 1))]);
}

/** A WebM header (EBML with DocType "webm") and the start of a Segment. */
function webmClip(size = 2048) {
  const head = Buffer.from([
    0x1a, 0x45, 0xdf, 0xa3, 0xa3, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2, 0x81, 0x04, 0x42, 0xf3, 0x81, 0x08,
    0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d, 0x42, 0x87, 0x81, 0x04, 0x42, 0x85, 0x81, 0x02, 0x18, 0x53, 0x80, 0x67, 0x01,
    0, 0, 0, 0, 0, 0, 0,
  ]);
  return Buffer.concat([head, Buffer.alloc(Math.max(0, size - head.length), 7)]);
}

const HTML_BYTES = Buffer.from('<!doctype html><html><body>not a video</body></html>');
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1]);

// ── Reaction replay API ──────────────────────────────────────────────────────

/**
 * The reaction routes of one card, for one network. `card` is { id, editToken }.
 * Every method answers { status, body, headers, text } (see songs.js call()).
 * `opts.token` overrides the edit token ('' sends none); `opts.ip` the network.
 */
function reactionApi(request, card, defaultIp = freshIp()) {
  const at = (opts = {}) => ({ ip: opts.ip || defaultIp, token: opts.token === undefined ? card.editToken : opts.token });
  const id = card.id;
  const anon = (opts = {}) => ({ ip: opts.ip || defaultIp });
  return {
    ip: defaultIp,
    settings: (opts) => call(request, 'GET', `/api/birthday/${id}/social`, at(opts)),
    patch: (data, opts) => call(request, 'PATCH', `/api/birthday/${id}/social`, { ...at(opts), data }),
    /** Owner: tick "18 or older", switch the ask on. */
    ask: (extra = {}, opts) => call(request, 'PATCH', `/api/birthday/${id}/social`, { ...at(opts), data: { reactionAdult: true, reactionAsk: true, ...extra } }),
    ticket: (opts) => call(request, 'POST', `/api/birthday/${id}/reactions/ticket`, anon(opts)),
    /** The recipient sends a clip. `duration` is x-reaction-duration in ms. */
    upload: (ticket, bytes, { duration = 3000, type = 'video/mp4', ip, headers = {} } = {}) =>
      call(request, 'POST', `/api/birthday/${id}/reactions`, {
        ...anon({ ip }),
        data: bytes,
        headers: {
          'content-type': type,
          ...(ticket ? { 'x-reaction-ticket': ticket } : {}),
          ...(duration === null ? {} : { 'x-reaction-duration': String(duration) }),
          ...headers,
        },
      }),
    list: (opts) => call(request, 'GET', `/api/birthday/${id}/reactions`, at(opts)),
    media: (rid, opts) => call(request, 'GET', `/api/birthday/${id}/reactions/${rid}/media`, at(opts)),
    watched: (rid, opts) => call(request, 'PATCH', `/api/birthday/${id}/reactions/${rid}`, { ...at(opts), data: { watched: true } }),
    /** Delete one clip: as the owner (default token), or as the recipient with `deleteToken`. */
    remove: (rid, { deleteToken, token, ip, headers = {} } = {}) =>
      call(request, 'DELETE', `/api/birthday/${id}/reactions/${rid}`, {
        ip: ip || defaultIp,
        token: token === undefined ? (deleteToken ? '' : card.editToken) : token,
        headers: { ...(deleteToken ? { 'x-reaction-delete': deleteToken } : {}), ...headers },
      }),
    removeAll: (opts) => call(request, 'DELETE', `/api/birthday/${id}/reactions`, at(opts)),
    /** ticket() then upload(): the happy path of a recipient. → the upload answer plus the ticket. */
    async send(bytes = mp4Clip(), opts = {}) {
      const t = await this.ticket(opts);
      if (t.status !== 200) return { ...t, ticket: null };
      const up = await this.upload(t.body.ticket, bytes, opts);
      return { ...up, ticket: t.body.ticket };
    },
  };
}

/** Delete every clip of the given cards through the owner route (removes the files from the temp store). */
async function removeAllClips(request, cards) {
  for (const card of cards) {
    await call(request, 'DELETE', `/api/birthday/${card.id}/reactions`, { ip: freshIp(), token: card.editToken }).catch(() => {});
  }
}

/** Put a ready reaction row straight into the database (for list/expiry tests that must not use a real upload). */
async function seedReaction(db, pageId, overrides = {}) {
  const id = `rx${crypto.randomBytes(8).toString('hex')}`;
  return db.reaction.create({
    data: {
      id,
      pageId,
      storageKey: `reactions/${pageId}/${id}-${crypto.randomBytes(16).toString('hex')}.mp4`,
      mime: 'video/mp4',
      sizeBytes: 1234,
      durationMs: 4000,
      ticketNonce: crypto.randomBytes(16).toString('hex'),
      deleteTokenHash: crypto.createHash('sha256').update(crypto.randomBytes(8)).digest('hex'),
      consentVersion: 'rx-2026-12',
      status: 'ready',
      expiresAt: new Date(Date.now() + 29 * 86_400_000),
      ...overrides,
    },
  });
}

// ── Party API ────────────────────────────────────────────────────────────────

/** A birthday date (YYYY-MM-DD) whose party window is open right now (today, UTC). */
function todayUtc(offsetDays = 0) {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/** The party routes of one card. `card` is { id, editToken }. */
function partyApi(request, card, defaultIp = freshIp()) {
  const id = card.id;
  return {
    ip: defaultIp,
    join: (data = {}, opts = {}) =>
      call(request, 'POST', `/api/party/${id}/join`, { ip: opts.ip || defaultIp, token: opts.token, data }),
    host: (data = {}, opts = {}) =>
      call(request, 'POST', `/api/party/${id}/join`, { ip: opts.ip || defaultIp, token: card.editToken, data }),
    status: (opts = {}) => call(request, 'GET', `/api/party/${id}/status`, { ip: opts.ip || defaultIp }),
  };
}

/**
 * The WebSocket address to open for a /join answer. QA gives the party
 * worker's own address; QA_PARTY_WS_ORIGIN (ws://host:port) points the same
 * path at another worker.
 */
function socketUrl(join) {
  const forced = String(process.env.QA_PARTY_WS_ORIGIN || '').replace(/\/+$/, '');
  if (!forced) return join.wsUrl;
  return `${forced}${new URL(join.wsUrl.replace(/^ws/, 'http')).pathname}`;
}

/** Where the QA party worker listens, as an http origin (the join route's wsUrl points at its ws form). */
function partyHttpOrigin() {
  return `http://127.0.0.1:${PARTY_PORT}`;
}

/** Is the QA party worker up? (party specs skip themselves when it is not) */
async function partyWorkerUp() {
  try {
    const res = await fetch(`${partyHttpOrigin()}/__dev/health`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * The browser-side half of a socket driver, as a string-free function for
 * page.evaluate(). It opens a WebSocket the way the card does (subprotocols
 * ['bgen-party.v1', 'tk.<token>']), keeps every frame it receives, and exposes
 * send / close on window.__party[name]. The page must be an http(s) page of
 * the app so the browser sends an allowed Origin.
 *
 *   await page.evaluate(openSocket, { name: 'host', url, token })
 *   await page.evaluate(sendFrame, { name: 'host', frame: { t: 'f' } })
 *   const frames = await page.evaluate(framesOf, { name: 'host' })
 */
function openSocket({ name, url, token }) {
  window.__party = window.__party || {};
  return new Promise((resolve) => {
    const rec = { frames: [], raw: [], opened: false, closed: null, error: false, protocol: '' };
    window.__party[name] = rec;
    let socket;
    try {
      socket = new WebSocket(url, ['bgen-party.v1', `tk.${token}`]);
    } catch (err) {
      rec.error = true;
      rec.closed = { code: 0, reason: String(err && err.message) };
      resolve({ opened: false, closed: rec.closed });
      return;
    }
    rec.socket = socket;
    socket.onopen = () => {
      rec.opened = true;
      rec.protocol = socket.protocol;
    };
    socket.onmessage = (event) => {
      rec.raw.push(event.data);
      try {
        rec.frames.push(JSON.parse(event.data));
      } catch {
        // "pong" and anything else that is not JSON stays in raw
      }
      // The first frame is `hi`: the room is ready.
      if (rec.frames.length === 1) resolve({ opened: true, closed: null });
    };
    socket.onerror = () => {
      rec.error = true;
    };
    socket.onclose = (event) => {
      rec.closed = { code: event.code, reason: event.reason };
      resolve({ opened: rec.opened, closed: rec.closed });
    };
  });
}

function sendFrame({ name, frame, raw, binary }) {
  const rec = window.__party[name];
  if (!rec || !rec.socket || rec.socket.readyState !== 1) return false;
  if (binary) rec.socket.send(new Uint8Array([123, 34, 116, 34, 58, 34, 102, 34, 125]).buffer);
  else rec.socket.send(raw !== undefined ? raw : JSON.stringify(frame));
  return true;
}

function framesOf({ name }) {
  const rec = window.__party[name];
  return rec ? { frames: rec.frames, raw: rec.raw, opened: rec.opened, closed: rec.closed, protocol: rec.protocol } : null;
}

function closeSocket({ name }) {
  const rec = window.__party && window.__party[name];
  if (rec && rec.socket) rec.socket.close(1000);
}

function closeAll() {
  for (const rec of Object.values(window.__party || {})) {
    try {
      rec.socket.close(1000);
    } catch {
      // already closed
    }
  }
}

module.exports = {
  PLAN_GRANTS,
  setPlan,
  mediaSecret,
  box,
  mp4Clip,
  fragmentedMp4,
  webmClip,
  HTML_BYTES,
  JPEG_BYTES,
  reactionApi,
  removeAllClips,
  seedReaction,
  todayUtc,
  partyApi,
  partyHttpOrigin,
  partyWorkerUp,
  socketUrl,
  openSocket,
  sendFrame,
  framesOf,
  closeSocket,
  closeAll,
};
