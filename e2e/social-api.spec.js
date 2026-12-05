/**
 * Social layer, contract level: reaction replay ("Ask {name} to record a
 * reaction") and the live party room's join and status routes, plus the pure
 * modules behind them. No browser: pure functions and HTTP only.
 *
 *  - Pure modules: signed tokens, reaction tickets, video sniffing, storage
 *    keys, delete tokens, the party window, nicknames, the wire protocol and
 *    the recipient's device checks.
 *  - Owner settings (PATCH /api/birthday/[id]/social): plan, kids' looks,
 *    under 18, the 18+ tick, who may record, the purge header, who may change it.
 *  - Tickets and uploads: every refusal, single use, the slots, owner-only
 *    list and media with strict headers, and the three ways to delete.
 *  - Retention: the cleanup sweep in dry-run mode.
 *  - Party: /join (window, nickname, host or guest, crown seat, token claims)
 *    and /status.
 *
 * The party WebSocket itself is in party-room.spec.js; the recipient's and the
 * owner's screens are in reaction-replay.spec.js.
 */
const crypto = require('node:crypto');
const { test, expect } = require('../qa/fixtures/test');
const {
  setPlan,
  mediaSecret,
  mp4Clip,
  fragmentedMp4,
  webmClip,
  box,
  HTML_BYTES,
  JPEG_BYTES,
  reactionApi,
  removeAllClips,
  seedReaction,
  todayUtc,
  partyApi,
  partyWorkerUp,
} = require('../qa/helpers/social');
const { call, freshIp, cronHeaders } = require('../qa/helpers/songs');

const signed = require('../src/lib/signedToken');
const reactions = require('../src/lib/reactions');
const windowLib = require('../src/lib/party/window');
const nickname = require('../src/lib/party/nickname');
const protocol = require('../party/protocol');
const support = require('../src/components/social/reaction/reactionSupport');
const { reactionReducer, initialReactionState } = require('../src/components/social/reaction/reactionState');

const HOUR = 3_600_000;
const SECRET = 'qa-unit-secret-0123456789abcdef0123456789';
const CARD = 'card123456';

// ── Pure modules ─────────────────────────────────────────────────────────────

test.describe('social: signed tokens', () => {
  test('a token round-trips and is bound to its secret, scope and expiry', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await signed.signToken(SECRET, 'unit.v1', { c: CARD, e: now + 60, n: 'Meera' });
    expect(await signed.verifyToken(SECRET, 'unit.v1', token)).toMatchObject({ c: CARD, n: 'Meera' });
    expect(await signed.verifyToken(SECRET, 'other.v1', token)).toBeNull();
    expect(await signed.verifyToken(`${SECRET}x`, 'unit.v1', token)).toBeNull();
    expect(await signed.verifyToken(SECRET, 'unit.v1', token, now + 120)).toBeNull();
    // One flipped character in either half breaks it.
    const [payload, mac] = token.split('.');
    const flip = (text) => `${text.slice(0, -2)}${text.slice(-2) === 'AA' ? 'BB' : 'AA'}`;
    expect(await signed.verifyToken(SECRET, 'unit.v1', `${flip(payload)}.${mac}`)).toBeNull();
    expect(await signed.verifyToken(SECRET, 'unit.v1', `${payload}.${flip(mac)}`)).toBeNull();
  });

  test('junk, a missing expiry and a short secret never verify', async () => {
    const now = Math.floor(Date.now() / 1000);
    for (const junk of ['', 'abc', 'a.b.c', '.', 'a.', '.b', null, undefined, 42, 'x'.repeat(5000)]) {
      expect(await signed.verifyToken(SECRET, 'unit.v1', junk)).toBeNull();
    }
    const noExpiry = await signed.signToken(SECRET, 'unit.v1', { c: CARD });
    expect(await signed.verifyToken(SECRET, 'unit.v1', noExpiry)).toBeNull();
    // Signing with no usable secret throws, rather than minting a token anyone could forge.
    const attempt = (secret) => signed.signToken(secret, 'unit.v1', { e: now + 60 }).then(() => 'signed', () => 'threw');
    expect(await attempt('short')).toBe('threw');
    expect(await attempt('')).toBe('threw');
    expect(await attempt(undefined)).toBe('threw');
    expect(await signed.verifyToken('short', 'unit.v1', 'a.b')).toBeNull();
  });

  test('claims encode as URL-safe base64 and decode back, including non-ASCII names', () => {
    const claims = { n: 'अनु 🎉', c: CARD, e: 1 };
    const text = signed.encodeClaims(claims);
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(signed.decodeClaims(text)).toEqual(claims);
    for (const bad of ['', null, '***', signed.encodeClaims([1, 2]), 'bm90LWpzb24']) {
      expect(signed.decodeClaims(bad)).toBeNull();
    }
  });
});

test.describe('social: reaction tickets, clips and delete tokens', () => {
  test('a ticket is for one card, one secret and 45 minutes; a party token is not a ticket', async () => {
    const t = await reactions.signReactionTicket(SECRET, CARD);
    expect(t.nonce).toMatch(/^[a-f0-9]{32}$/);
    expect(t.expiresAt - Date.now()).toBeGreaterThan(44 * 60_000);
    expect(t.expiresAt - Date.now()).toBeLessThanOrEqual(45 * 60_000);
    expect(await reactions.verifyReactionTicket(SECRET, t.token, CARD)).toEqual({ nonce: t.nonce });
    expect(await reactions.verifyReactionTicket(SECRET, t.token, 'card654321')).toBeNull();
    expect(await reactions.verifyReactionTicket(`${SECRET}x`, t.token, CARD)).toBeNull();
    expect(await reactions.verifyReactionTicket(SECRET, t.token, CARD, Math.floor(Date.now() / 1000) + 46 * 60)).toBeNull();
    expect(await reactions.verifyReactionTicket(SECRET, `${t.token}x`, CARD)).toBeNull();
    const party = await signed.signToken(SECRET, 'party.v1', { c: CARD, n: 'a'.repeat(32), e: Math.floor(Date.now() / 1000) + 60 });
    expect(await reactions.verifyReactionTicket(SECRET, party, CARD)).toBeNull();
    // A reaction ticket is not a party join token either.
    expect(await signed.verifyToken(SECRET, 'party.v1', t.token)).toBeNull();
    // Two tickets never share a nonce (the nonce is what makes a ticket single-use).
    const other = await reactions.signReactionTicket(SECRET, CARD);
    expect(other.nonce).not.toBe(t.nonce);
  });

  test('sniffVideo decides the type from the bytes: MP4 and WebM only', () => {
    expect(reactions.sniffVideo(mp4Clip())).toEqual({ mime: 'video/mp4', ext: 'mp4' });
    expect(reactions.sniffVideo(fragmentedMp4())).toEqual({ mime: 'video/mp4', ext: 'mp4' });
    expect(reactions.sniffVideo(webmClip())).toEqual({ mime: 'video/webm', ext: 'webm' });
    // moov or moof must show up in the first 64 KB.
    const late = Buffer.concat([box('ftyp', Buffer.alloc(16)), box('free', Buffer.alloc(70_000)), box('moov', Buffer.alloc(20))]);
    expect(reactions.sniffVideo(late)).toBeNull();
    // ftyp must come first.
    expect(reactions.sniffVideo(Buffer.concat([box('free', Buffer.alloc(8)), box('ftyp', Buffer.alloc(16)), box('moov', Buffer.alloc(20))]))).toBeNull();
    // Matroska is not WebM.
    const mkv = Buffer.from(webmClip());
    mkv.write('matr', 25, 'latin1');
    expect(reactions.sniffVideo(mkv)).toBeNull();
    expect(reactions.sniffVideo(HTML_BYTES)).toBeNull();
    expect(reactions.sniffVideo(JPEG_BYTES)).toBeNull();
    expect(reactions.sniffVideo(Buffer.alloc(0))).toBeNull();
    expect(reactions.sniffVideo(Buffer.alloc(8))).toBeNull();
    expect(reactions.sniffVideo(null)).toBeNull();
  });

  test('storage keys are unguessable, parse back, and refuse any path trick', () => {
    const rid = reactions.newReactionId();
    expect(rid).toMatch(/^[a-f0-9]{24}$/);
    const key = reactions.reactionKey('abcDEF123_-x', rid, 'mp4');
    expect(reactions.parseReactionKey(key)).toEqual({ cardId: 'abcDEF123_-x', reactionId: rid, ext: 'mp4' });
    expect(reactions.reactionKey('abcDEF123_-x', rid, 'mp4')).not.toBe(key);
    for (const bad of [
      'reactions/../../etc/passwd',
      'reactions/abcdef/xyz123-0123.mp4',
      `reactions/abcdef/${rid}-${'a'.repeat(32)}.exe`,
      `reactions/abc/${rid}-${'a'.repeat(32)}.mp4`,
      `/reactions/abcdef/${rid}-${'a'.repeat(32)}.mp4`,
      `reactions/abcdef/../${rid}-${'a'.repeat(32)}.mp4`,
      '',
      null,
    ]) {
      expect(reactions.parseReactionKey(bad)).toBeNull();
    }
  });

  test('the delete token is 48 hex, only its hash is kept, and a near miss fails', async () => {
    const token = reactions.newDeleteToken();
    expect(token).toMatch(/^[a-f0-9]{48}$/);
    const hash = await reactions.hashDeleteToken(token);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toContain(token);
    expect(await reactions.deleteTokenMatches(token, hash)).toBe(true);
    expect(await reactions.deleteTokenMatches(`${token.slice(0, 47)}${token.endsWith('0') ? '1' : '0'}`, hash)).toBe(false);
    for (const bad of ['', 'nope', token.slice(0, 47), `${token}0`, token.toUpperCase(), null, undefined, 7]) {
      expect(await reactions.deleteTokenMatches(bad, hash)).toBe(false);
    }
  });

  test('how many people may record: 1 to 3, one by default', () => {
    expect(reactions.reactionLimit({})).toBe(1);
    expect(reactions.reactionLimit(null)).toBe(1);
    expect(reactions.reactionLimit({ reactionMax: 2 })).toBe(2);
    expect(reactions.reactionLimit({ reactionMax: 3 })).toBe(3);
    expect(reactions.reactionLimit({ reactionMax: 9 })).toBe(3);
    expect(reactions.reactionLimit({ reactionMax: 0 })).toBe(1);
    expect(reactions.reactionLimit({ reactionMax: 'x' })).toBe(1);
  });

  test('the limits the routes and the recorder agree on', () => {
    expect(reactions.REACTION_MAX_MS).toBe(15_000);
    expect(reactions.REACTION_HARD_MAX_MS).toBe(20_000);
    expect(reactions.REACTION_MIN_MS).toBe(500);
    expect(reactions.REACTION_MAX_BYTES).toBe(8 * 1024 * 1024);
    expect(reactions.REACTION_RETENTION_DAYS).toBe(30);
    expect(reactions.REACTION_LIFETIME_LIMIT).toBe(10);
    // The phone stops itself before the route would refuse the clip.
    expect(support.REACTION_MAX_MS).toBeLessThanOrEqual(reactions.REACTION_MAX_MS);
    expect(support.REACTION_HARD_MAX_MS).toBeLessThanOrEqual(reactions.REACTION_HARD_MAX_MS);
    expect(support.REACTION_MIN_MS).toBeGreaterThanOrEqual(reactions.REACTION_MIN_MS);
    expect(support.REACTION_MAX_BYTES).toBeLessThan(reactions.REACTION_MAX_BYTES);
    expect(support.REACTION_RETENTION_DAYS).toBe(reactions.REACTION_RETENTION_DAYS);
    const expires = reactions.reactionExpiry(new Date('2026-12-05T00:00:00Z'));
    expect(expires.toISOString()).toBe('2027-01-04T00:00:00.000Z');
  });
});

test.describe('social: the recipient device checks', () => {
  const camera = { getUserMedia() {} };

  test('what this phone can record, and why not', () => {
    class Webm {
      static isTypeSupported(type) { return type === 'video/webm'; }
    }
    class Mp4 {
      static isTypeSupported(type) { return type.startsWith('video/mp4'); }
    }
    class Nothing {
      static isTypeSupported() { return false; }
    }
    expect(support.reactionSupport({ userAgent: 'Mozilla/5.0 Chrome', mediaDevices: camera, Recorder: Webm })).toEqual({ ok: true, mimeType: 'video/webm' });
    expect(support.reactionSupport({ userAgent: 'Mozilla/5.0 Instagram 300', mediaDevices: camera, Recorder: Webm }).reason).toBe('in_app');
    expect(support.reactionSupport({ userAgent: 'x', mediaDevices: {}, Recorder: Webm }).reason).toBe('no_camera');
    expect(support.reactionSupport({ userAgent: 'x', mediaDevices: undefined, Recorder: Webm }).reason).toBe('no_camera');
    expect(support.reactionSupport({ userAgent: 'x', mediaDevices: camera }).reason).toBe('no_recorder');
    expect(support.reactionSupport({ userAgent: 'x', mediaDevices: camera, Recorder: Nothing }).reason).toBe('no_type');
    // MP4 wins when both exist; a recorder that throws on a type is skipped.
    expect(support.pickMimeType(Mp4)).toBe('video/mp4;codecs=avc1.42E01E,mp4a.40.2');
    expect(support.pickMimeType({ isTypeSupported: () => { throw new Error('boom'); } })).toBeNull();
    expect(support.pickMimeType(null)).toBeNull();
  });

  test('camera constraints, iOS audio, clock and file names', () => {
    const full = support.captureConstraints({});
    expect(full.video).toMatchObject({ facingMode: 'user', width: { ideal: 640 }, frameRate: { ideal: 24 } });
    expect(full.audio).toBe(true);
    const low = support.captureConstraints({ lowTier: true, audio: false });
    expect(low.video).toMatchObject({ width: { ideal: 480 }, frameRate: { ideal: 20 } });
    expect(low.audio).toBe(false);
    expect(support.wantsAudio({ userAgent: 'iPhone', iosAudio: false })).toBe(false);
    expect(support.wantsAudio({ userAgent: 'Android', iosAudio: false })).toBe(true);
    expect(support.wantsAudio({ userAgent: 'iPhone', iosAudio: true })).toBe(true);
    expect(support.clock(0)).toBe('0:00');
    expect(support.clock(7400)).toBe('0:07');
    expect(support.clock(65_000)).toBe('1:05');
    expect(support.baseType('video/mp4;codecs=avc1')).toBe('video/mp4');
    expect(support.baseType('')).toBe('video/mp4');
    expect(support.extensionFor('video/webm;codecs=vp8')).toBe('webm');
    expect(support.extensionFor('video/mp4')).toBe('mp4');
  });

  test('the phone remembers a sent clip until it expires, and a "no thanks"', () => {
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    support.saveSent('card1', { reactionId: 'r1', deleteToken: 't'.repeat(48), expiresAt: new Date(2e12).toISOString() }, { storage });
    expect(support.readSent('card1', { storage, now: 1e12 })).toMatchObject({ reactionId: 'r1', deleteToken: 't'.repeat(48) });
    expect(support.readSent('card1', { storage, now: 3e12 })).toBeNull();
    expect(mem.size).toBe(0);
    expect(support.readSent('never', { storage })).toBeNull();
    mem.set('bgen_reaction_junk', '{not json');
    expect(support.readSent('junk', { storage })).toBeNull();
    expect(support.wasDeclined('c', { storage })).toBe(false);
    support.saveDeclined('c', { storage });
    expect(support.wasDeclined('c', { storage })).toBe(true);
    expect(support.wasDeclined('other', { storage })).toBe(false);
    // No storage at all (private mode) is not an error.
    const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} };
    expect(() => support.saveSent('c', { reactionId: 'x' }, { storage: broken })).not.toThrow();
    expect(support.readSent('c', { storage: broken })).toBeNull();
  });

  test('the recording flow cannot skip consent, retries a failed send and ends on delete', () => {
    let s = initialReactionState();
    const go = (action) => {
      s = reactionReducer(s, action);
      return s.phase;
    };
    expect(go({ type: 'turn_on' })).toBe('idle');
    expect(go({ type: 'starting' })).toBe('idle');
    expect(go({ type: 'accept' })).toBe('consent');
    expect(go({ type: 'starting' })).toBe('starting');
    expect(go({ type: 'armed' })).toBe('armed');
    expect(go({ type: 'recording' })).toBe('recording');
    expect(go({ type: 'stopped', durationMs: 5000 })).toBe('ready');
    expect(go({ type: 'review_open' })).toBe('review');
    expect(go({ type: 'send_start' })).toBe('sending');
    expect(go({ type: 'send_failed', error: 'x' })).toBe('review');
    expect(s.error).toBe('x');
    expect(go({ type: 'send_start' })).toBe('sending');
    expect(go({ type: 'sent', record: { reactionId: 'r', deleteToken: 't' } })).toBe('sent');
    expect(go({ type: 'deleted' })).toBe('done');
    expect(s.note).toBe('deleted');
    expect(s.sent).toBeNull();
  });

  test('a declined card is not asked again; a denied camera can be retried', () => {
    let s = initialReactionState({ declined: true });
    expect(s).toMatchObject({ phase: 'done', note: 'declined' });
    expect(reactionReducer(s, { type: 'accept' }).phase).toBe('done');
    s = initialReactionState();
    s = reactionReducer(s, { type: 'accept' });
    s = reactionReducer(s, { type: 'starting' });
    s = reactionReducer(s, { type: 'denied' });
    expect(s.note).toBe('denied');
    s = reactionReducer(s, { type: 'accept' });
    expect(s.phase).toBe('consent');
    expect(initialReactionState({ sent: { reactionId: 'a' } }).phase).toBe('sent');
  });
});

test.describe('social: party window, nicknames and wire protocol', () => {
  test('the room opens around the Premiere time, else around the birthday in every time zone', () => {
    const reveal = Date.UTC(2026, 11, 5, 18, 0, 0);
    const byReveal = windowLib.partyWindow({ revealAt: new Date(reveal), birthdayDate: new Date('2030-01-01') });
    expect(Date.parse(byReveal.opensAt)).toBe(reveal - 2 * HOUR);
    expect(Date.parse(byReveal.closesAt)).toBe(reveal + 24 * HOUR);

    const midnight = Date.UTC(2026, 11, 5);
    const byDate = windowLib.partyWindow({ birthdayDate: new Date('2026-12-05') });
    expect(Date.parse(byDate.opensAt)).toBe(midnight - 14 * HOUR);
    expect(Date.parse(byDate.closesAt)).toBe(midnight + 38 * HOUR);
    // Covers the birthday from UTC+14 (Kiritimati) to UTC-12 with two hours to spare.
    expect(midnight - 14 * HOUR).toBeLessThan(midnight - 12 * HOUR);
    expect(midnight + 38 * HOUR).toBeGreaterThan(midnight + 36 * HOUR);

    expect(windowLib.partyWindow({})).toEqual({ opensAt: null, closesAt: null });
    expect(windowLib.partyWindow({ revealAt: 'nonsense', birthdayDate: null })).toEqual({ opensAt: null, closesAt: null });
  });

  test('isPartyOpen: the boundaries, a missing bound, and no window at all', () => {
    const win = { opensAt: new Date(1000).toISOString(), closesAt: new Date(2000).toISOString() };
    expect(windowLib.isPartyOpen(win, 999)).toBe(false);
    expect(windowLib.isPartyOpen(win, 1000)).toBe(true);
    expect(windowLib.isPartyOpen(win, 1999)).toBe(true);
    expect(windowLib.isPartyOpen(win, 2000)).toBe(false);
    expect(windowLib.isPartyOpen({ opensAt: null, closesAt: null }, 5)).toBe(true);
    expect(windowLib.isPartyOpen({ opensAt: null, closesAt: new Date(10).toISOString() }, 5)).toBe(true);
    expect(windowLib.isPartyOpen(null, 5)).toBe(false);
    expect(windowLib.PARTY_ANYTIME_SESSION_MS).toBe(3 * HOUR);
    expect(windowLib.PARTY_EMPTY_CLOSE_MS).toBe(10 * 60_000);
  });

  test('nicknames: ordinary names pass (any script), rude or contact-like ones do not', () => {
    const fine = ['Meera', 'Riya Sharma', 'अनु', 'मीरा दीदी', 'Mr. Singh', "D'Souza", 'Ananya_01', 'Scunthorpe Fan', 'Nigeria', 'Slutsky', 'Pornchai', 'Dickens', 'Classic', 'Assam', 'Hassan', 'Gandhi'];
    for (const name of fine) {
      expect(nickname.cleanNickname(name), name).toMatchObject({ ok: true });
    }
    const blocked = ['fuck', 'FuUUck you', 'f u c k', '5hit', 'sh1t', 'ass', 'a s s', 'madarchod', 'MaDaRcHoD', 'bhenchod', 'chutiya', 'चूतिया', 'मादरचोद', 'भोसड़ीके', 'गांडू', 'lund', 'nigger', 'nigga'];
    for (const name of blocked) {
      expect(nickname.cleanNickname(name), name).toMatchObject({ ok: false, reason: 'blocked' });
    }
    for (const name of ['', ' ', 'x', 'a'.repeat(21), null, 123]) {
      expect(nickname.cleanNickname(name), String(name)).toMatchObject({ ok: false, reason: 'length' });
    }
    for (const name of ['call 9876543210', 'visit foo.com', '<b>x</b>', '😀😀']) {
      expect(nickname.cleanNickname(name), name).toMatchObject({ ok: false, reason: 'chars' });
    }
    expect(nickname.cleanNickname('  Meera   Sharma ')).toEqual({ ok: true, nickname: 'Meera Sharma' });
  });

  test('client frames are validated and normalised; host-only frames need the host', () => {
    const parse = (frame, opts) => protocol.parseClientFrame(typeof frame === 'string' ? frame : JSON.stringify(frame), opts);
    expect(parse({ t: 'c', x: 0.12345, y: 1 })).toEqual({ ok: true, msg: { t: 'c', x: 0.123, y: 1 } });
    expect(parse({ t: 'c', x: 1.1, y: 0 })).toEqual({ ok: false, reason: 'range' });
    expect(parse({ t: 'c', x: 'a', y: 0 }).reason).toBe('range');
    expect(parse({ t: 'e', k: 7 }).ok).toBe(true);
    expect(parse({ t: 'e', k: protocol.LIMITS.emojis }).reason).toBe('range');
    expect(parse({ t: 'e', k: 1.5 }).reason).toBe('range');
    for (const t of ['f', 'o', 'b']) expect(parse({ t })).toEqual({ ok: true, msg: { t } });
    expect(parse({ t: 'p', c: 1700000000000 }).ok).toBe(true);
    expect(parse({ t: 'p', c: 'now' }).reason).toBe('range');
    for (const frame of [{ t: 's' }, { t: 'x' }, { t: 'm', p: 1, on: true }, { t: 'k', p: 1 }]) {
      expect(parse(frame).reason, JSON.stringify(frame)).toBe('forbidden');
      expect(parse(frame, { host: true }).ok, JSON.stringify(frame)).toBe(true);
    }
    expect(parse({ t: 'm', p: -1, on: true }, { host: true }).reason).toBe('range');
    expect(parse({ t: 'm', p: 1, on: 'yes' }, { host: true }).reason).toBe('range');
    expect(parse({ t: 'k', p: 'a' }, { host: true }).reason).toBe('range');
    expect(parse({ t: 'zzz' }).reason).toBe('type');
    expect(parse('not json').reason).toBe('json');
    expect(parse('[1]').reason).toBe('shape');
    expect(parse('{"t":5}').reason).toBe('shape');
    expect(parse(`{"t":"f","pad":"${'x'.repeat(300)}"}`).reason).toBe('size');
    expect(protocol.parseClientFrame(Buffer.from('{"t":"f"}')).reason).toBe('binary');
  });

  test('the protocol constants the room, the join route and the client share', () => {
    expect(protocol.PARTY_PROTOCOL).toBe('bgen-party.v1');
    expect(protocol.PARTY_TOKEN_SCOPE).toBe('party.v1');
    expect(protocol.CLOSE).toEqual({ ENDED: 4000, REPLACED: 4001, REMOVED: 4003, POLICY: 4008, FULL: 4009 });
    expect(protocol.LIMITS).toMatchObject({ sockets: 20, socketsPerNetwork: 3, frameBytes: 256, strikes: 3, clockPings: 5 });
    expect(protocol.EMOJI).toHaveLength(protocol.LIMITS.emojis);
    expect(protocol.participantView({ p: 3, n: 'Meera', r: 'g', s: 1, k: 4, secret: 'x', sid: 'y' })).toEqual({ p: 3, n: 'Meera', r: 'g', s: 1, k: 4 });
    expect(protocol.participantView({ p: 1, n: 'Kabir', r: 'h', s: 0, k: 0, mu: true })).toEqual({ p: 1, n: 'Kabir', r: 'h', s: 0, k: 0, m: 1 });
    for (const sid of ['abcdefgh', 'a'.repeat(40), 'Ab_-1234']) expect(protocol.isValidSid(sid)).toBe(true);
    for (const sid of ['short', 'a'.repeat(41), 'has space1', 'dots.dots.', '', null, 12345678]) expect(protocol.isValidSid(sid)).toBe(false);
  });
});

// ── Owner settings ───────────────────────────────────────────────────────────

/** A card on `plan` ('free' leaves it as created). */
async function cardOn(cards, db, plan, overrides = {}, row = {}) {
  // The date goes straight onto the row: the create form does not take a date in the past.
  const { birthdayDate, ...rest } = overrides;
  const card = await cards.create(rest);
  if (plan !== 'free') await setPlan(db, card.id, plan);
  const data = { ...(birthdayDate ? { birthdayDate: new Date(`${birthdayDate}T00:00:00Z`) } : {}), ...row };
  if (Object.keys(data).length > 0) await db.birthdayPage.update({ where: { id: card.id }, data });
  return card;
}

test.describe('social settings (the owner)', () => {
  test('a free or VIP card cannot ask; turning it off is always allowed', async ({ request, db, cards }) => {
    for (const plan of ['free', 'vip']) {
      const card = await cardOn(cards, db, plan);
      const api = reactionApi(request, card);
      const read = await api.settings();
      expect(read.status).toBe(200);
      expect(read.headers['cache-control']).toContain('no-store');
      expect(read.body.social).toMatchObject({
        reactionAsk: false,
        reactionAdult: false,
        reactionMax: 1,
        reactionBlocked: 'plan',
        reactionActive: false,
        partyOff: false,
        party: null,
        reactionsLive: true,
        partyLive: true,
      });
      for (const data of [{ reactionAdult: true }, { reactionAsk: true }, { reactionMax: 2 }]) {
        const refused = await api.patch(data);
        expect(refused.status, `${plan} ${JSON.stringify(data)}`).toBe(400);
        expect(refused.body).toMatchObject({ success: false, code: 'reaction_not_allowed', reason: 'plan' });
      }
      const off = await api.patch({ reactionAsk: false });
      expect(off.status).toBe(200);
      expect(off.body.social.reactionAsk).toBe(false);
    }
  });

  test('Premiere: the 18+ tick comes first, then the switch; who may record is 1 to 3', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);

    const read = await api.settings();
    expect(read.body.social).toMatchObject({ reactionBlocked: null, reactionAsk: false, reactionAdult: false, reactionActive: false, party: null });

    const noTick = await api.patch({ reactionAsk: true });
    expect(noTick.status).toBe(400);
    expect(noTick.body).toMatchObject({ code: 'reaction_not_allowed', reason: 'adult_required' });
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionAsk).toBeFalsy();

    const tick = await api.patch({ reactionAdult: true });
    expect(tick.status).toBe(200);
    expect(tick.body.social).toMatchObject({ reactionAdult: true, reactionAsk: false, reactionActive: false });
    expect(tick.headers['x-bgen-purge-card']).toBe(card.id);
    const tickedAt = (await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionAdultAt;
    expect(tickedAt).toBeTruthy();

    const on = await api.patch({ reactionAsk: true, reactionMax: 3 });
    expect(on.status).toBe(200);
    expect(on.body.social).toMatchObject({ reactionAsk: true, reactionAdult: true, reactionMax: 3, reactionActive: true });
    expect(on.headers['x-bgen-purge-card']).toBe(card.id);
    // Ticking again keeps the original moment.
    await api.patch({ reactionAdult: true });
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionAdultAt.getTime()).toBe(tickedAt.getTime());

    const two = await api.patch({ reactionMax: 2 });
    expect(two.body.social.reactionMax).toBe(2);
    const one = await api.patch({ reactionMax: 1 });
    expect(one.body.social.reactionMax).toBe(1);
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionMax).toBeNull();

    const off = await api.patch({ reactionAsk: false });
    expect(off.status).toBe(200);
    expect(off.body.social).toMatchObject({ reactionAsk: false, reactionActive: false, reactionAdult: true });
    expect(off.headers['x-bgen-purge-card']).toBe(card.id);
  });

  test('nothing valid to change is a 400, never a silent save', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    const bad = [
      {},
      { nope: 1 },
      { reactionAsk: 'yes' },
      { reactionAsk: 1 },
      { reactionAdult: false },
      { reactionAdult: 'true' },
      { reactionMax: 0 },
      { reactionMax: 4 },
      { reactionMax: 1.5 },
      { reactionMax: '2' },
      { partyOff: 'x' },
      { partyOff: 1 },
    ];
    for (const data of bad) {
      const res = await api.patch(data);
      expect(res.status, JSON.stringify(data)).toBe(400);
      expect(res.body.code, JSON.stringify(data)).toBe('invalid_request');
    }
    for (const raw of ['not json', '[]', 'null']) {
      const res = await call(request, 'PATCH', `/api/birthday/${card.id}/social`, { ip: api.ip, token: card.editToken, data: raw, headers: { 'content-type': 'application/json' } });
      expect(res.status, raw).toBe(400);
    }
  });

  test("kids' looks and cards for someone under 18 never ask for a reaction", async ({ request, db, cards }) => {
    for (const theme of ['dino', 'space', 'superhero']) {
      const card = await cardOn(cards, db, 'premiere', {}, { theme });
      const api = reactionApi(request, card);
      expect((await api.settings()).body.social).toMatchObject({ reactionBlocked: 'kids_look', reactionActive: false });
      const refused = await api.patch({ reactionAdult: true });
      expect(refused.status, theme).toBe(400);
      expect(refused.body).toMatchObject({ code: 'reaction_not_allowed', reason: 'kids_look' });
    }
    const kid = await cardOn(cards, db, 'premiere', { age: 12 });
    const kidApi = reactionApi(request, kid);
    expect((await kidApi.settings()).body.social.reactionBlocked).toBe('under_18');
    const refused = await kidApi.patch({ reactionAsk: true });
    expect(refused.body).toMatchObject({ code: 'reaction_not_allowed', reason: 'under_18' });

    const seventeen = await cardOn(cards, db, 'premiere', { age: 17 });
    expect((await reactionApi(request, seventeen).settings()).body.social.reactionBlocked).toBe('under_18');
    const eighteen = await cardOn(cards, db, 'premiere', { age: 18 });
    expect((await reactionApi(request, eighteen).settings()).body.social.reactionBlocked).toBeNull();
    // A card that was switched on and is then changed to a kids' look stops asking at once.
    const flipped = await cardOn(cards, db, 'premiere');
    const flippedApi = reactionApi(request, flipped);
    expect((await flippedApi.ask()).body.social.reactionActive).toBe(true);
    await db.birthdayPage.update({ where: { id: flipped.id }, data: { theme: 'dino' } });
    expect((await flippedApi.settings()).body.social).toMatchObject({ reactionAsk: true, reactionBlocked: 'kids_look', reactionActive: false });
    expect((await flippedApi.patch({ reactionAsk: false })).status).toBe(200);
  });

  test('the party switch: Group cards show the window, others never have a party', async ({ request, db, cards }) => {
    const group = await cardOn(cards, db, 'group', { birthdayDate: todayUtc() });
    const api = reactionApi(request, group);
    const read = await api.settings();
    expect(read.body.social.partyOff).toBe(false);
    expect(read.body.social.party).toMatchObject({ opensAt: expect.any(String), closesAt: expect.any(String) });
    const midnight = Date.parse(`${todayUtc()}T00:00:00Z`);
    expect(Date.parse(read.body.social.party.opensAt)).toBe(midnight - 14 * HOUR);
    expect(Date.parse(read.body.social.party.closesAt)).toBe(midnight + 38 * HOUR);

    const off = await api.patch({ partyOff: true });
    expect(off.status).toBe(200);
    expect(off.body.social).toMatchObject({ partyOff: true, party: null });
    expect(off.headers['x-bgen-purge-card']).toBe(group.id);
    const back = await api.patch({ partyOff: false });
    expect(back.body.social).toMatchObject({ partyOff: false, party: expect.any(Object) });

    const premiere = await cardOn(cards, db, 'premiere');
    expect((await reactionApi(request, premiere).settings()).body.social.party).toBeNull();
    const free = await cardOn(cards, db, 'free');
    expect((await reactionApi(request, free).settings()).body.social.party).toBeNull();
  });

  test('only the owner can read or change it', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const other = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    for (const token of ['', 'wrong-token', other.editToken]) {
      const read = await api.settings({ token });
      expect(read.status, `GET with "${token.slice(0, 5)}"`).toBe(403);
      expect(read.body.code).toBe('not_owner');
      const write = await api.patch({ reactionAdult: true }, { token });
      expect(write.status).toBe(403);
      expect(write.body.code).toBe('not_owner');
    }
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).reactionAdultAt).toBeNull();

    // A card made before editing links existed has no owner token to match.
    const legacy = await cardOn(cards, db, 'premiere', {}, { editToken: null });
    const legacyApi = reactionApi(request, legacy);
    for (const res of [await legacyApi.settings(), await legacyApi.patch({ reactionAdult: true }), await legacyApi.settings({ token: '' })]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('legacy_card_locked');
    }

    const unknown = await call(request, 'GET', '/api/birthday/doesnotexist1/social', { ip: api.ip, token: card.editToken });
    expect(unknown.status).toBe(404);
    const malformed = await call(request, 'GET', '/api/birthday/x/social', { ip: api.ip, token: card.editToken });
    expect(malformed.status).toBe(404);
  });

  test('the card page the recipient fetches shows only what it needs', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    expect((await api.ask({ reactionMax: 3 })).body.social.reactionActive).toBe(true);
    const page = await call(request, 'GET', `/api/birthday/${card.id}`, { ip: api.ip });
    expect(page.status).toBe(200);
    expect(page.body.success).toBe(true);
    const text = page.text;
    expect(text).not.toContain(card.editToken);
    for (const secret of ['reactionAdultAt', 'reactionMax', 'partyOff', 'editToken', 'deleteToken', 'ticket']) {
      expect(text, secret).not.toContain(`"${secret}"`);
    }
    expect(page.body.page.reactionAsk).toBe(true);
    // Switch it off and the recipient is not asked.
    await api.patch({ reactionAsk: false });
    const after = await call(request, 'GET', `/api/birthday/${card.id}`, { ip: api.ip });
    expect(after.body.page.reactionAsk).toBeFalsy();
  });
});

// ── Tickets and uploads ──────────────────────────────────────────────────────

test.describe('reactions: tickets', () => {
  test('no ticket unless the card is asking, open, and has room', async ({ request, db, cards }) => {
    const ip = freshIp();
    const ticketOf = async (card) => reactionApi(request, card, ip).ticket();
    const asking = { reactionAsk: true, reactionAdultAt: new Date() };

    const free = await cardOn(cards, db, 'free', {}, asking);
    expect((await ticketOf(free)).body).toMatchObject({ success: false, code: 'plan' });
    const vip = await cardOn(cards, db, 'vip', {}, asking);
    expect((await ticketOf(vip)).body.code).toBe('plan');

    const silent = await cardOn(cards, db, 'premiere');
    expect((await ticketOf(silent)).body.code).toBe('off');
    const untickedAsk = await cardOn(cards, db, 'premiere', {}, { reactionAsk: true });
    expect((await ticketOf(untickedAsk)).body.code).toBe('off');
    const tickedNoAsk = await cardOn(cards, db, 'premiere', {}, { reactionAdultAt: new Date() });
    expect((await ticketOf(tickedNoAsk)).body.code).toBe('off');

    const kids = await cardOn(cards, db, 'premiere', {}, { ...asking, theme: 'space' });
    expect((await ticketOf(kids)).body.code).toBe('kids_look');
    const minor = await cardOn(cards, db, 'premiere', { age: 15 }, asking);
    expect((await ticketOf(minor)).body.code).toBe('under_18');

    const sealed = await cardOn(cards, db, 'premiere', {}, { ...asking, revealAt: new Date(Date.now() + 24 * HOUR) });
    const sealedRes = await ticketOf(sealed);
    expect(sealedRes.status).toBe(403);
    expect(sealedRes.body.code).toBe('sealed');
    // Once the reveal time has passed the card can be recorded on.
    await db.birthdayPage.update({ where: { id: sealed.id }, data: { revealAt: new Date(Date.now() - 1000) } });
    expect((await ticketOf(sealed)).status).toBe(200);

    for (const res of [await ticketOf(free), await ticketOf(sealed)]) {
      expect(res.headers['cache-control']).toContain('no-store');
    }
    const gone = await call(request, 'POST', '/api/birthday/doesnotexist1/reactions/ticket', { ip });
    expect(gone.status).toBe(404);
    const badId = await call(request, 'POST', '/api/birthday/x/reactions/ticket', { ip });
    expect(badId.status).toBe(404);
  });

  test('a ticket says how long and how big a clip may be, and for how long it is good', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask();
    const res = await api.ticket();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, maxMs: 15_000, maxBytes: 8 * 1024 * 1024 });
    expect(Date.parse(res.body.expiresAt) - Date.now()).toBeGreaterThan(44 * 60_000);
    expect(Date.parse(res.body.expiresAt) - Date.now()).toBeLessThanOrEqual(45 * 60_000);
    const claims = await signed.verifyToken(mediaSecret(), 'reaction.v1', res.body.ticket);
    expect(claims).toMatchObject({ c: card.id });
    expect(claims.n).toMatch(/^[a-f0-9]{32}$/);
    // Every ticket is new.
    const again = await api.ticket();
    expect(again.body.ticket).not.toBe(res.body.ticket);
  });
});

test.describe('reactions: uploading a clip', () => {
  test('a clip is stored by what it is, not what it says it is, and the delete token is shown once', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    expect((await api.ask({ reactionMax: 3 })).status).toBe(200);

    const mp4 = mp4Clip(6000);
    const sent = await api.send(mp4, { duration: 4200 });
    expect(sent.status).toBe(201);
    expect(sent.headers['cache-control']).toContain('no-store');
    expect(sent.body).toMatchObject({ success: true, reactionId: expect.any(String), deleteToken: expect.stringMatching(/^[a-f0-9]{48}$/) });
    expect(Date.parse(sent.body.expiresAt) - Date.now()).toBeGreaterThan(29 * 24 * HOUR);
    expect(Date.parse(sent.body.expiresAt) - Date.now()).toBeLessThanOrEqual(30 * 24 * HOUR);

    const row = await db.reaction.findUnique({ where: { id: sent.body.reactionId } });
    expect(row).toMatchObject({ pageId: card.id, mime: 'video/mp4', sizeBytes: mp4.length, durationMs: 4200, status: 'ready', consentVersion: 'rx-2026-12', deletedAt: null, watchedAt: null });
    expect(row.storageKey).toMatch(new RegExp(`^reactions/${card.id}/${row.id}-[a-f0-9]{32}\\.mp4$`));
    expect(row.deleteTokenHash).toBe(crypto.createHash('sha256').update(sent.body.deleteToken).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(sent.body.deleteToken);

    // A WebM, sent with a lying content type, is kept as WebM.
    const webm = await api.send(webmClip(), { duration: 2500, type: 'text/html' });
    expect(webm.status).toBe(201);
    expect((await db.reaction.findUnique({ where: { id: webm.body.reactionId } })).mime).toBe('video/webm');
    // An MP4 sent as text/plain is still an MP4; the declared type is never trusted.
    const lied = await api.send(mp4Clip(), { type: 'text/plain' });
    expect(lied.status).toBe(201);
    expect((await db.reaction.findUnique({ where: { id: lied.body.reactionId } })).mime).toBe('video/mp4');
    await removeAllClips(request, [card]);
  });

  test('every refusal leaves the ticket usable; one good upload uses it up', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask();
    const { body: { ticket } } = await api.ticket();
    const code = async (promise) => (await promise).body.code;

    // Not a usable ticket.
    expect(await code(api.upload('', mp4Clip()))).toBe('invalid_ticket');
    expect(await code(api.upload('garbage', mp4Clip()))).toBe('invalid_ticket');
    expect(await code(api.upload(`${ticket}x`, mp4Clip()))).toBe('invalid_ticket');
    const flipped = `${ticket.slice(0, 10)}${ticket[10] === 'A' ? 'B' : 'A'}${ticket.slice(11)}`;
    expect(await code(api.upload(flipped, mp4Clip()))).toBe('invalid_ticket');
    const expired = await reactions.signReactionTicket(mediaSecret(), card.id, Math.floor(Date.now() / 1000) - 46 * 60);
    expect(await code(api.upload(expired.token, mp4Clip()))).toBe('invalid_ticket');
    const foreign = await reactions.signReactionTicket(`${mediaSecret()}-not-ours`, card.id);
    expect(await code(api.upload(foreign.token, mp4Clip()))).toBe('invalid_ticket');
    const party = await signed.signToken(mediaSecret(), 'party.v1', { c: card.id, n: 'a'.repeat(32), e: Math.floor(Date.now() / 1000) + 600 });
    expect(await code(api.upload(party, mp4Clip()))).toBe('invalid_ticket');
    // A ticket for another card.
    const otherCard = await cardOn(cards, db, 'premiere');
    const otherApi = reactionApi(request, otherCard);
    await otherApi.ask();
    const { body: { ticket: otherTicket } } = await otherApi.ticket();
    expect(await code(api.upload(otherTicket, mp4Clip()))).toBe('invalid_ticket');

    // The clip itself.
    for (const duration of [0, 499, 20_001, 99_999, -5, 1.5, 'abc', null]) {
      const res = await api.upload(ticket, mp4Clip(), { duration });
      expect(res.status, `duration ${duration}`).toBe(400);
      expect(res.body.code).toBe('invalid_duration');
    }
    expect((await api.upload(ticket, Buffer.alloc(0))).body.code).toBe('empty');
    const html = await api.upload(ticket, HTML_BYTES);
    expect(html.status).toBe(415);
    expect(html.body.code).toBe('unsupported_type');
    const jpeg = await api.upload(ticket, JPEG_BYTES, { type: 'video/mp4' });
    expect(jpeg.status).toBe(415);
    const big = await api.upload(ticket, Buffer.alloc(8 * 1024 * 1024 + 1, 1));
    expect(big.status).toBe(413);
    expect(big.body.code).toBe('too_large');
    expect(await db.reaction.count({ where: { pageId: card.id } })).toBe(0);

    // Boundaries that are accepted: 500 ms and 20 s.
    const ok = await api.upload(ticket, mp4Clip(), { duration: 500 });
    expect(ok.status).toBe(201);
    expect((await db.reaction.findUnique({ where: { id: ok.body.reactionId } })).durationMs).toBe(500);

    // The same ticket again: "already sent", never a second clip.
    const replay = await api.upload(ticket, mp4Clip());
    expect(replay.status).toBe(409);
    expect(replay.body.code).toBe('ticket_used');
    expect(await db.reaction.count({ where: { pageId: card.id } })).toBe(1);
    await removeAllClips(request, [card]);
  });

  test('a card holds only as many reactions as its creator allowed', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask(); // one person

    // Two tickets are issued while there is room; only one clip gets in.
    const a = await api.ticket();
    const b = await api.ticket();
    expect((await api.upload(a.body.ticket, mp4Clip())).status).toBe(201);
    const full = await api.upload(b.body.ticket, mp4Clip());
    expect(full.status).toBe(409);
    expect(full.body.code).toBe('full');
    const noTicket = await api.ticket();
    expect(noTicket.status).toBe(409);
    expect(noTicket.body.code).toBe('full');

    // Making room (the owner deletes it) makes the card ask again.
    const [row] = await db.reaction.findMany({ where: { pageId: card.id } });
    expect((await api.remove(row.id)).status).toBe(200);
    expect((await api.ticket()).status).toBe(200);

    // Up to three when the owner allows it.
    await api.patch({ reactionMax: 3 });
    const sentIds = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await api.send(mp4Clip(), { duration: 1000 + i });
      expect(res.status, `clip ${i + 1}`).toBe(201);
      sentIds.push(res.body.reactionId);
    }
    expect((await api.ticket()).body.code).toBe('full');
    expect(await db.reaction.count({ where: { pageId: card.id, status: 'ready' } })).toBe(3);
    await removeAllClips(request, [card]);
  });

  test('ten clips over a card lifetime is the end of it, even if they were all deleted', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask({ reactionMax: 3 });
    for (let i = 0; i < 10; i += 1) await seedReaction(db, card.id, { status: 'deleted', deletedAt: new Date(), deleteReason: 'owner' });
    const res = await api.ticket();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('full');
  });

  test('a ticket issued before the owner switched it off no longer buys an upload', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask();
    const { body: { ticket } } = await api.ticket();
    expect((await api.patch({ reactionAsk: false })).status).toBe(200);
    const res = await api.upload(ticket, mp4Clip());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('off');
    expect(await db.reaction.count({ where: { pageId: card.id } })).toBe(0);
    // And a card that is sealed again takes nothing.
    await api.ask();
    await db.birthdayPage.update({ where: { id: card.id }, data: { revealAt: new Date(Date.now() + 6 * HOUR) } });
    const sealed = await api.upload(ticket, mp4Clip());
    expect(sealed.status).toBe(403);
    expect(sealed.body.code).toBe('sealed');
  });

  test('an abandoned half-upload does not hold the slot forever', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask();
    // A fresh `uploading` row holds the slot; one older than ten minutes does not.
    const fresh = await seedReaction(db, card.id, { status: 'uploading' });
    expect((await api.ticket()).body.code).toBe('full');
    await db.reaction.update({ where: { id: fresh.id }, data: { createdAt: new Date(Date.now() - 11 * 60_000) } });
    expect((await api.ticket()).status).toBe(200);
  });
});

// ── Owner-only viewing, and deleting ─────────────────────────────────────────

test.describe('reactions: the owner watches, nobody else can', () => {
  test('list and media need the owner token; the clip comes back byte for byte with strict headers', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const other = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask();
    const clip = mp4Clip(5000);
    const sent = await api.send(clip, { duration: 6000 });
    expect(sent.status).toBe(201);
    const rid = sent.body.reactionId;

    // Everyone who is not the owner is refused (the list and the bytes).
    for (const token of ['', 'wrong', other.editToken, sent.body.deleteToken]) {
      const list = await api.list({ token });
      expect(list.status, `list "${token.slice(0, 6)}"`).toBe(403);
      expect(list.body.code).toBe('not_owner');
      const media = await api.media(rid, { token });
      expect(media.status, `media "${token.slice(0, 6)}"`).toBe(403);
      expect(media.text).not.toContain('ftyp');
    }
    // A card made before editing links: nobody can list it.
    const legacy = await cardOn(cards, db, 'premiere', {}, { editToken: null });
    expect((await reactionApi(request, legacy).list()).body.code).toBe('legacy_card_locked');

    const list = await api.list();
    expect(list.status).toBe(200);
    expect(list.headers.vary).toContain('x-edit-token');
    expect(list.body.reactions).toHaveLength(1);
    expect(list.body.reactions[0]).toEqual({
      id: rid,
      createdAt: expect.any(String),
      expiresAt: expect.any(String),
      durationMs: 6000,
      sizeBytes: clip.length,
      mime: 'video/mp4',
      watchedAt: null,
    });
    // Nothing that identifies or lets anyone else reach the clip.
    const listText = JSON.stringify(list.body);
    for (const leak of ['storageKey', 'deleteTokenHash', 'ticketNonce', sent.body.deleteToken]) expect(listText).not.toContain(leak);

    const res = await request.fetch(`/api/birthday/${card.id}/reactions/${rid}/media`, {
      headers: { 'x-forwarded-for': api.ip, 'x-edit-token': card.editToken },
      failOnStatusCode: false,
    });
    expect(res.status()).toBe(200);
    const headers = res.headers();
    expect(headers['content-type']).toBe('video/mp4');
    expect(headers['cache-control']).toBe('private, no-store');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(headers.vary).toContain('x-edit-token');
    expect(Buffer.compare(await res.body(), clip)).toBe(0);

    // The id alone, under another card, finds nothing.
    const crossed = await call(request, 'GET', `/api/birthday/${other.id}/reactions/${rid}/media`, { ip: api.ip, token: other.editToken });
    expect(crossed.status).toBe(404);
    const unknown = await call(request, 'GET', `/api/birthday/${card.id}/reactions/nosuchclip123/media`, { ip: api.ip, token: card.editToken });
    expect(unknown.status).toBe(404);
    const badId = await call(request, 'GET', `/api/birthday/${card.id}/reactions/x/media`, { ip: api.ip, token: card.editToken });
    expect(badId.status).toBe(404);
    await removeAllClips(request, [card]);
  });

  test('expired, deleted and file-less rows are not offered to the owner', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    const expired = await seedReaction(db, card.id, { expiresAt: new Date(Date.now() - 1000) });
    const deleted = await seedReaction(db, card.id, { status: 'deleted', deletedAt: new Date() });
    const uploading = await seedReaction(db, card.id, { status: 'uploading' });
    const live = await seedReaction(db, card.id, { watchedAt: new Date() });

    const list = await api.list();
    expect(list.body.reactions.map((r) => r.id)).toEqual([live.id]);
    expect(list.body.reactions[0].watchedAt).toEqual(expect.any(String));
    for (const row of [expired, deleted, uploading]) {
      const res = await api.media(row.id);
      expect(res.status, row.status).toBe(404);
      expect(res.body.code).toBe('not_found');
    }
    // Ready in the database but no file in the store: a plain 404, not a crash.
    const missing = await api.media(live.id);
    expect(missing.status).toBe(404);
  });

  test('"watched" is stamped once and only by the owner', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask();
    const sent = await api.send(mp4Clip());
    const rid = sent.body.reactionId;
    expect((await api.watched(rid, { token: '' })).status).toBe(403);
    expect((await api.watched(rid, { token: sent.body.deleteToken })).status).toBe(403);
    expect((await db.reaction.findUnique({ where: { id: rid } })).watchedAt).toBeNull();

    const first = await api.watched(rid);
    expect(first.status).toBe(200);
    expect(first.body.watchedAt).toEqual(expect.any(String));
    const second = await api.watched(rid);
    expect(second.body.watchedAt).toBe(first.body.watchedAt);
    expect((await api.list()).body.reactions[0].watchedAt).toBe(first.body.watchedAt);

    const bad = await call(request, 'PATCH', `/api/birthday/${card.id}/reactions/${rid}`, { ip: api.ip, token: card.editToken, data: { watched: false } });
    expect(bad.status).toBe(400);
    expect((await api.watched('nosuchclip123')).status).toBe(404);
    await removeAllClips(request, [card]);
  });
});

test.describe('reactions: deleting', () => {
  test('the recipient deletes their own clip with the token shown at upload', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask({ reactionMax: 2 });
    const mine = await api.send(mp4Clip());
    const theirs = await api.send(mp4Clip());
    expect(mine.status).toBe(201);
    expect(theirs.status).toBe(201);

    // Not allowed: nothing, a wrong token, the other clip's token, a truncated or upper-cased one.
    const nope = [
      {},
      { deleteToken: 'f'.repeat(48) },
      { deleteToken: theirs.body.deleteToken },
      { deleteToken: mine.body.deleteToken.slice(0, 47) },
      { deleteToken: mine.body.deleteToken.toUpperCase() },
      { token: 'wrong-owner-token' },
    ];
    for (const attempt of nope) {
      const res = await api.remove(mine.body.reactionId, { token: '', ...attempt });
      expect(res.status, JSON.stringify(attempt)).toBe(403);
      expect(res.body.code).toBe('not_allowed');
    }
    expect((await db.reaction.findUnique({ where: { id: mine.body.reactionId } })).status).toBe('ready');

    const done = await api.remove(mine.body.reactionId, { deleteToken: mine.body.deleteToken });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ success: true, deleted: true });
    expect(await db.reaction.findUnique({ where: { id: mine.body.reactionId } })).toMatchObject({ status: 'deleted', deleteReason: 'recipient', deletedAt: expect.any(Date) });
    // The other clip is untouched, and the deleted one is gone for the owner.
    expect((await api.list()).body.reactions.map((r) => r.id)).toEqual([theirs.body.reactionId]);
    expect((await api.media(mine.body.reactionId)).status).toBe(404);
    // Deleting twice is fine.
    const again = await api.remove(mine.body.reactionId, { deleteToken: mine.body.deleteToken });
    expect(again.status).toBe(200);
    expect(again.body.deleted).toBe(false);
    await removeAllClips(request, [card]);
  });

  test('the owner deletes one clip, or all of them, even when the ask is off', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const other = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask({ reactionMax: 3 });
    const ids = [];
    for (let i = 0; i < 3; i += 1) ids.push((await api.send(mp4Clip())).body.reactionId);
    await api.patch({ reactionAsk: false });

    const one = await api.remove(ids[0]);
    expect(one.status).toBe(200);
    expect(await db.reaction.findUnique({ where: { id: ids[0] } })).toMatchObject({ status: 'deleted', deleteReason: 'owner' });

    // Not the owner: refused, nothing lost.
    expect((await api.removeAll({ token: other.editToken })).status).toBe(403);
    expect((await api.removeAll({ token: '' })).status).toBe(403);
    expect((await api.remove(ids[1], { token: other.editToken })).status).toBe(403);
    expect(await db.reaction.count({ where: { pageId: card.id, status: 'ready' } })).toBe(2);

    const all = await api.removeAll();
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ success: true, deleted: 2 });
    expect(await db.reaction.count({ where: { pageId: card.id, status: 'ready' } })).toBe(0);
    expect((await api.removeAll()).body.deleted).toBe(0);
    expect((await api.list()).body.reactions).toEqual([]);
    for (const id of ids) expect((await api.media(id)).status).toBe(404);
  });

  test('support can take a clip down with the cron secret, and a made-up secret never works', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask({ reactionMax: 2 });
    const a = await api.send(mp4Clip());
    const b = await api.send(mp4Clip());

    const fake = { authorization: 'Bearer qa-this-is-not-the-secret' };
    const refused = await call(request, 'DELETE', `/api/birthday/${card.id}/reactions/${a.body.reactionId}`, { ip: api.ip, headers: fake });
    expect(refused.status).toBe(403);
    const refusedAll = await call(request, 'DELETE', `/api/birthday/${card.id}/reactions`, { ip: api.ip, headers: fake });
    expect(refusedAll.status).toBe(403);
    expect(await db.reaction.count({ where: { pageId: card.id, status: 'ready' } })).toBe(2);

    const headers = cronHeaders();
    test.skip(!headers.authorization, 'No CRON_SECRET is known to this run, so a support takedown cannot be exercised.');
    const one = await call(request, 'DELETE', `/api/birthday/${card.id}/reactions/${a.body.reactionId}`, { ip: api.ip, headers });
    if (one.status === 403) test.skip(true, 'The QA server has a CRON_SECRET this run does not know.');
    expect(one.status).toBe(200);
    expect((await db.reaction.findUnique({ where: { id: a.body.reactionId } })).deleteReason).toBe('support');
    const all = await call(request, 'DELETE', `/api/birthday/${card.id}/reactions`, { ip: api.ip, headers });
    expect(all.status).toBe(200);
    expect(all.body.deleted).toBe(1);
    expect((await db.reaction.findUnique({ where: { id: b.body.reactionId } })).deleteReason).toBe('support');
  });

  test('deleting the card takes its clips with it (rows cascade)', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'premiere');
    const api = reactionApi(request, card);
    await api.ask();
    const sent = await api.send(mp4Clip());
    expect(sent.status).toBe(201);
    await removeAllClips(request, [card]);
    await db.birthdayPage.delete({ where: { id: card.id } });
    expect(await db.reaction.count({ where: { pageId: card.id } })).toBe(0);
  });
});

test.describe('reactions: retention', () => {
  test('the daily cleanup counts what would expire and, in a dry run, changes nothing', async ({ request, db, cards }) => {
    const headers = cronHeaders();
    const card = await cardOn(cards, db, 'premiere');
    const past = await seedReaction(db, card.id, { expiresAt: new Date(Date.now() - 60_000) });
    const future = await seedReaction(db, card.id, { expiresAt: new Date(Date.now() + 10 * 24 * HOUR) });
    const res = await call(request, 'GET', '/api/cron/cleanup?dryRun=1', { ip: freshIp(), headers });
    test.skip(res.status === 401, 'The QA server has a CRON_SECRET this run does not know.');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, dryRun: true });
    expect(res.body.reactions.errors).toEqual([]);
    expect(res.body.reactions.expired).toBeGreaterThanOrEqual(1);
    // Nothing was touched.
    expect((await db.reaction.findUnique({ where: { id: past.id } })).status).toBe('ready');
    expect((await db.reaction.findUnique({ where: { id: future.id } })).status).toBe('ready');
  });
});

// ── Party: join and status ───────────────────────────────────────────────────

const WS_URL = /^wss?:\/\/[^/]+\/api\/party\/[A-Za-z0-9_-]+\/ws$/;

test.describe('party room: joining', () => {
  test('only an open Group card with the party on has a room', async ({ request, db, cards }) => {
    const ip = freshIp();
    const joinOf = (card, data = { nickname: 'Meera' }) => partyApi(request, card, ip).join(data);
    for (const plan of ['free', 'vip', 'premiere']) {
      const card = await cardOn(cards, db, plan, { birthdayDate: todayUtc() });
      const res = await joinOf(card);
      expect(res.status, plan).toBe(403);
      expect(res.body).toMatchObject({ success: false, code: 'off' });
    }
    const switchedOff = await cardOn(cards, db, 'group', { birthdayDate: todayUtc() }, { partyOff: true });
    expect((await joinOf(switchedOff)).body.code).toBe('off');

    // Too early: told when it opens.
    const early = await cardOn(cards, db, 'group', { birthdayDate: todayUtc(30) });
    const earlyRes = await joinOf(early);
    expect(earlyRes.status).toBe(403);
    expect(earlyRes.body.code).toBe('closed');
    expect(Date.parse(earlyRes.body.opensAt)).toBe(Date.parse(`${todayUtc(30)}T00:00:00Z`) - 14 * HOUR);
    expect(earlyRes.body.closesAt).toEqual(expect.any(String));
    // Too late: no opening time to wait for.
    const late = await cardOn(cards, db, 'group', { birthdayDate: todayUtc(-10) });
    const lateRes = await joinOf(late);
    expect(lateRes.body).toMatchObject({ code: 'closed', opensAt: null });
    expect(lateRes.body.closesAt).toEqual(expect.any(String));
    // A Premiere time wins over the date: open from two hours before.
    const soon = await cardOn(cards, db, 'group', { birthdayDate: todayUtc(30) }, { revealAt: new Date(Date.now() + 1.5 * HOUR) });
    expect((await joinOf(soon)).status).toBe(200);
    const farReveal = await cardOn(cards, db, 'group', { birthdayDate: todayUtc() }, { revealAt: new Date(Date.now() + 3 * HOUR) });
    expect((await joinOf(farReveal)).body.code).toBe('closed');

    expect((await call(request, 'POST', '/api/party/doesnotexist1/join', { ip, data: { nickname: 'Meera' } })).status).toBe(404);
    expect((await call(request, 'POST', '/api/party/x/join', { ip, data: { nickname: 'Meera' } })).status).toBe(404);
  });

  test('a guest needs a clean name; the room never gets a rude, short or contact-like one', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'group', { birthdayDate: todayUtc() });
    const api = partyApi(request, card);
    const cases = [
      [undefined, 'length'],
      ['', 'length'],
      ['   ', 'length'],
      ['x', 'length'],
      ['a'.repeat(21), 'length'],
      ['fuck', 'blocked'],
      ['मादरचोद', 'blocked'],
      ['visit foo.com', 'chars'],
      ['call 9876543210', 'chars'],
      ['<b>x</b>', 'chars'],
    ];
    for (const [name, reason] of cases) {
      const res = await api.join(name === undefined ? {} : { nickname: name });
      expect(res.status, String(name)).toBe(400);
      expect(res.body).toMatchObject({ success: false, code: 'nickname', reason });
    }
    // Not an object at all.
    const junk = await call(request, 'POST', `/api/party/${card.id}/join`, { ip: api.ip, data: 'nope', headers: { 'content-type': 'application/json' } });
    expect(junk.status).toBe(400);
    expect(junk.body.code).toBe('nickname');
  });

  test('a guest gets a short-lived token for exactly this card, never in the URL', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'group', { birthdayDate: todayUtc() });
    const api = partyApi(request, card);
    const res = await api.join({ nickname: '  Meera   Sharma ', sid: 'device-abc-123' });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.body).toMatchObject({
      success: true,
      sid: 'device-abc-123',
      role: 'g',
      star: false,
      nickname: 'Meera Sharma',
      color: expect.any(Number),
    });
    expect(res.body.color).toBeGreaterThanOrEqual(0);
    expect(res.body.color).toBeLessThan(12);
    expect(res.body.wsUrl).toMatch(WS_URL);
    expect(res.body.wsUrl).toContain(`/api/party/${card.id}/ws`);
    expect(res.body.wsUrl).not.toContain(res.body.token);
    expect(res.body.wsUrl).not.toContain('?');
    const midnight = Date.parse(`${todayUtc()}T00:00:00Z`);
    expect(Date.parse(res.body.closesAt)).toBe(midnight + 38 * HOUR);

    const claims = await signed.verifyToken(mediaSecret(), 'party.v1', res.body.token);
    expect(claims).toMatchObject({ c: card.id, s: 'device-abc-123', n: 'Meera Sharma', r: 'g', st: 0, k: res.body.color });
    const nowSec = Math.floor(Date.now() / 1000);
    expect(claims.e).toBeGreaterThan(nowSec);
    expect(claims.e).toBeLessThanOrEqual(nowSec + 121);
    expect(claims.cl).toBe(Math.floor((midnight + 38 * HOUR) / 1000));
    // The room is told a network tag, never the address.
    expect(typeof claims.ip).toBe('string');
    expect(JSON.stringify(claims)).not.toContain(api.ip);
    // The token is no good for another card or as a reaction ticket.
    expect(await signed.verifyToken(mediaSecret(), 'reaction.v1', res.body.token)).toBeNull();
    expect(await reactions.verifyReactionTicket(mediaSecret(), res.body.token, card.id)).toBeNull();

    // The same device keeps its colour; a bad sid is replaced, never echoed.
    const again = await api.join({ nickname: 'Meera', sid: 'device-abc-123' });
    expect(again.body.color).toBe(res.body.color);
    for (const sid of ['short', 'has space inside', 'x'.repeat(41), 42]) {
      const minted = await api.join({ nickname: 'Meera', sid });
      expect(minted.status).toBe(200);
      expect(protocol.isValidSid(minted.body.sid)).toBe(true);
      expect(minted.body.sid).not.toBe(sid);
    }
    const none = await api.join({ nickname: 'Meera' });
    const other = await api.join({ nickname: 'Meera' });
    expect(none.body.sid).not.toBe(other.body.sid);
  });

  test('the creator joins as host with their own name; only the recipient asks for the crown seat', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'group', { birthdayDate: todayUtc(), senderName: 'Kabir', recipientName: 'Anya' });
    const api = partyApi(request, card);

    const host = await api.host({});
    expect(host.status).toBe(200);
    expect(host.body).toMatchObject({ role: 'h', star: false, nickname: 'Kabir' });
    expect(await signed.verifyToken(mediaSecret(), 'party.v1', host.body.token)).toMatchObject({ r: 'h', st: 0, n: 'Kabir' });
    // Hosts choose their name too (and it is filtered like everyone's), but never take the crown.
    const named = await api.host({ nickname: 'Papa', star: true });
    expect(named.body).toMatchObject({ role: 'h', nickname: 'Papa', star: false });
    expect((await api.host({ nickname: 'fuck' })).body.code).toBe('nickname');

    // A wrong edit token is just a guest.
    const imposter = await api.join({}, { token: 'not-the-token' });
    expect(imposter.status).toBe(400);
    const guest = await api.join({ nickname: 'Meera' }, { token: 'not-the-token' });
    expect(guest.body.role).toBe('g');

    // The recipient needs no name to take the seat: the card's own recipient name is used.
    const star = await api.join({ star: true });
    expect(star.status).toBe(200);
    expect(star.body).toMatchObject({ role: 'g', star: true, nickname: 'Anya' });
    expect(await signed.verifyToken(mediaSecret(), 'party.v1', star.body.token)).toMatchObject({ r: 'g', st: 1 });
    // A star who types a bad name is refused like anybody.
    expect((await api.join({ star: true, nickname: 'fuck' })).body.code).toBe('nickname');
    // A card made for a name the filter would not show falls back to a friendly one.
    const rude = await cardOn(cards, db, 'group', { birthdayDate: todayUtc(), recipientName: 'x' });
    const fallback = await partyApi(request, rude).join({ star: true });
    expect(fallback.body.nickname).toBe('Guest of honour');
  });

  test('joining is rate-limited per network, not per card', async ({ request, db, cards }) => {
    const card = await cardOn(cards, db, 'group', { birthdayDate: todayUtc() });
    const api = partyApi(request, card, freshIp());
    const answers = [];
    for (let i = 0; i < 33; i += 1) answers.push((await api.join({ nickname: 'Meera' })).status);
    expect(answers.slice(0, 30).every((status) => status === 200)).toBe(true);
    expect(answers.slice(30)).toContain(429);
    // Another network is unaffected.
    expect((await partyApi(request, card, freshIp()).join({ nickname: 'Meera' })).status).toBe(200);
  });
});

test.describe('party room: status', () => {
  test('a card with no open party always reads as an empty room, without waking one', async ({ request, db, cards }) => {
    const ip = freshIp();
    const empty = { success: true, live: false, count: 0, names: [], star: false };
    for (const [plan, extra, row] of [
      ['free', { birthdayDate: todayUtc() }, {}],
      ['premiere', { birthdayDate: todayUtc() }, {}],
      ['group', { birthdayDate: todayUtc(30) }, {}],
      ['group', { birthdayDate: todayUtc() }, { partyOff: true }],
    ]) {
      const card = await cardOn(cards, db, plan, extra, row);
      const res = await partyApi(request, card, ip).status();
      expect(res.status, `${plan} ${JSON.stringify(row)}`).toBe(200);
      expect(res.body).toEqual(empty);
      expect(res.headers['cache-control']).toContain('no-store');
    }
    expect((await call(request, 'GET', '/api/party/doesnotexist1/status', { ip })).status).toBe(404);
    expect((await call(request, 'GET', '/api/party/x/status', { ip })).status).toBe(404);
  });

  test('an open Group card with nobody there reads as not live', async ({ request, db, cards }) => {
    test.skip(!(await partyWorkerUp()), 'The QA party worker is not running (QA_SKIP_PARTY=1).');
    const card = await cardOn(cards, db, 'group', { birthdayDate: todayUtc() });
    const res = await partyApi(request, card).status();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, live: false, count: 0, names: [], star: false });
  });
});
