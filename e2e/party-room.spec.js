/**
 * @party The live party room, over a real WebSocket against the real
 * PartyRoom Durable Object (party/dev-worker.js under `wrangler dev`, the
 * second Playwright webServer on :8788). Skipped with QA_SKIP_PARTY=1, and
 * whenever the worker does not answer.
 *
 * Sockets are opened from a page of the app (page.evaluate), because the edge
 * checks the Origin a browser sends. Each participant is a normal /join call
 * (its own x-forwarded-for network) followed by a socket opened the way the
 * card opens it: subprotocols ['bgen-party.v1', 'tk.<token>'].
 *
 * The room's rules are in party/PartyRoom.js and party/protocol.js; the
 * pure parts of the protocol are covered in social-api.spec.js.
 */
const { test, expect } = require('../qa/fixtures/test');
const {
  setPlan,
  mediaSecret,
  partyApi,
  partyHttpOrigin,
  partyWorkerUp,
  socketUrl,
  todayUtc,
  openSocket,
  sendFrame,
  framesOf,
  closeSocket,
  closeAll,
} = require('../qa/helpers/social');
const { call, freshIp } = require('../qa/helpers/songs');
const signed = require('../src/lib/signedToken');

const CLOSE = { ENDED: 4000, REPLACED: 4001, REMOVED: 4003, POLICY: 4008, FULL: 4009 };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ALLOWED_PAGE = '/terms';

test.describe('@party party room', () => {
  test.beforeEach(async () => {
    test.skip(process.env.QA_SKIP_PARTY === '1', 'QA_SKIP_PARTY=1: the party worker is not running.');
    test.skip(!(await partyWorkerUp()), 'The QA party worker is not answering on its port.');
  });

  /** A Group card whose party window is open now (the birthday is today, UTC). */
  async function groupCard(cards, db, overrides = {}, row = {}) {
    const card = await cards.create({ senderName: 'Kabir', recipientName: 'Anya', ...overrides });
    await setPlan(db, card.id, 'group', { birthdayDate: new Date(`${todayUtc()}T00:00:00Z`), ...row });
    return card;
  }

  /**
   * Join through the real route, then open the socket. → a handle with the
   * answer of /join, the first outcome of the socket ({ opened, closed }) and
   * helpers to send and to read what arrived.
   */
  async function enter(page, request, card, name, { host = false, star = false, sid, ip = freshIp(), nickname, token } = {}) {
    const api = partyApi(request, card, ip);
    const data = { ...(nickname !== undefined ? { nickname } : host || star ? {} : { nickname: name }), ...(sid ? { sid } : {}), ...(star ? { star: true } : {}) };
    const join = host ? await api.host(data) : await api.join(data);
    expect(join.status, `${name} join: ${join.text}`).toBe(200);
    const result = await page.evaluate(openSocket, { name, url: socketUrl(join.body), token: token || join.body.token });
    const view = () => page.evaluate(framesOf, { name });
    return {
      name,
      ip,
      join: join.body,
      sid: join.body.sid,
      result,
      view,
      send: (frame) => page.evaluate(sendFrame, { name, frame }),
      sendRaw: (raw) => page.evaluate(sendFrame, { name, raw }),
      sendBinary: () => page.evaluate(sendFrame, { name, binary: true }),
      close: () => page.evaluate(closeSocket, { name }),
      /** The `hi` frame (the room's welcome). */
      async hi() {
        return (await view()).frames.find((f) => f.t === 'hi');
      },
      /** Frames of one type received so far. */
      async got(type) {
        return (await view()).frames.filter((f) => f.t === type);
      },
      /** Wait for a frame of this type (optionally matching), up to `timeout` ms. */
      async next(type, match = () => true, timeout = 6000) {
        const end = Date.now() + timeout;
        for (;;) {
          const hit = (await view()).frames.find((f) => f.t === type && match(f));
          if (hit) return hit;
          if (Date.now() > end) throw new Error(`${name}: no "${type}" frame within ${timeout} ms; saw ${JSON.stringify((await view()).frames.map((f) => f.t))}`);
          await sleep(40);
        }
      },
      /** Wait until the socket is closed; → { code, reason }. */
      async closed(timeout = 6000) {
        const end = Date.now() + timeout;
        for (;;) {
          const v = await view();
          if (v && v.closed) return v.closed;
          if (Date.now() > end) throw new Error(`${name}: the socket did not close within ${timeout} ms`);
          await sleep(40);
        }
      },
      /** Assert that no frame of this type shows up in the next `ms`. */
      async never(type, ms = 500, match = () => true) {
        await sleep(ms);
        expect((await view()).frames.filter((f) => f.t === type && match(f)), `${name} should not get "${type}"`).toEqual([]);
      },
    };
  }

  async function openPage(page) {
    await page.goto(ALLOWED_PAGE);
  }

  test('the first frame is hi: who you are, who is here, the clock and the closing time', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const host = await enter(page, request, card, 'host', { host: true });
    expect(host.result).toMatchObject({ opened: true, closed: null });
    const view = await host.view();
    expect(view.protocol).toBe('bgen-party.v1');
    expect(view.raw[0].length).toBeLessThan(4096);
    const hi = await host.hi();
    expect(hi).toMatchObject({
      t: 'hi',
      me: { p: 1, n: 'Kabir', r: 'h', s: 0, k: host.join.color },
      peers: [],
      opened: false,
      blown: false,
      sing: null,
    });
    expect(Math.abs(hi.now - Date.now())).toBeLessThan(10_000);
    const midnight = Date.parse(`${todayUtc()}T00:00:00Z`);
    expect(hi.cl).toBe(midnight + 38 * 3_600_000);

    const guest = await enter(page, request, card, 'guest', { nickname: 'Meera' });
    const ghi = await guest.hi();
    expect(ghi.me).toMatchObject({ p: 2, n: 'Meera', r: 'g', s: 0 });
    expect(ghi.peers).toEqual([{ p: 1, n: 'Kabir', r: 'h', s: 0, k: host.join.color }]);
    // The host sees the newcomer; the newcomer is not told about themself.
    const joined = await host.next('j');
    expect(joined.u).toEqual({ p: 2, n: 'Meera', r: 'g', s: 0, k: guest.join.color });
    expect(await guest.got('j')).toEqual([]);
  });

  test('people arriving and leaving are announced; pointers, emoji and confetti reach everyone but the sender', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const host = await enter(page, request, card, 'host', { host: true });
    const meera = await enter(page, request, card, 'meera', { nickname: 'Meera' });
    const kabir = await enter(page, request, card, 'kabir', { nickname: 'Kabir Jr' });
    await host.next('j', (f) => f.u.n === 'Kabir Jr');
    const meeraId = (await meera.hi()).me.p;

    await meera.send({ t: 'e', k: 3 });
    expect(await host.next('E')).toEqual({ t: 'E', p: meeraId, k: 3 });
    await kabir.next('E');
    await meera.send({ t: 'f' });
    expect(await host.next('F')).toEqual({ t: 'F', p: meeraId });
    await kabir.next('F');
    await meera.never('E');
    await meera.never('F', 100);

    await meera.send({ t: 'c', x: 0.25, y: 0.75 });
    const batch = await host.next('C');
    expect(batch.u).toEqual([[meeraId, 0.25, 0.75]]);
    await meera.never('C', 300);

    await meera.close();
    expect(await host.next('l')).toEqual({ t: 'l', p: meeraId });
    await kabir.next('l');
    // The id is not reused while the room lives.
    const late = await enter(page, request, card, 'late', { nickname: 'Late Joiner' });
    expect((await late.hi()).me.p).toBeGreaterThan(3);
    expect((await late.hi()).peers.map((peer) => peer.n).sort()).toEqual(['Kabir', 'Kabir Jr']);
  });

  test('a clock ping is answered with the server time, five times per socket', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const guest = await enter(page, request, card, 'guest', { nickname: 'Meera' });
    for (let i = 0; i < 7; i += 1) await guest.send({ t: 'p', c: 1000 + i });
    await guest.next('P', (f) => f.c === 1004);
    await sleep(300);
    const pongs = await guest.got('P');
    expect(pongs).toHaveLength(5);
    expect(pongs.map((p) => p.c)).toEqual([1000, 1001, 1002, 1003, 1004]);
    expect(Math.abs(pongs[0].s - Date.now())).toBeLessThan(10_000);
    // The text keepalive is answered by the runtime itself.
    await guest.sendRaw('ping');
    const end = Date.now() + 4000;
    while (!(await guest.view()).raw.includes('pong') && Date.now() < end) await sleep(40);
    expect((await guest.view()).raw).toContain('pong');
  });

  test('the crown seat: first to ask keeps it, only it opens the gift and blows the candles, once', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const host = await enter(page, request, card, 'host', { host: true });
    const star = await enter(page, request, card, 'star', { star: true });
    const second = await enter(page, request, card, 'second', { star: true });
    const starHi = await star.hi();
    expect(starHi.me).toMatchObject({ n: 'Anya', r: 'g', s: 1 });
    expect((await second.hi()).me.s).toBe(0);
    const starId = starHi.me.p;

    // A guest cannot open the gift or blow the candles.
    await second.send({ t: 'o' });
    await second.send({ t: 'b' });
    await host.never('O', 400);
    await host.never('B', 100);

    await star.send({ t: 'o' });
    expect(await host.next('O')).toEqual({ t: 'O', p: starId });
    await second.next('O');
    await star.send({ t: 'o' });
    await star.send({ t: 'b' });
    expect(await host.next('B')).toEqual({ t: 'B', p: starId });
    await star.send({ t: 'b' });
    await sleep(400);
    expect(await host.got('O')).toHaveLength(1);
    expect(await host.got('B')).toHaveLength(1);
    await star.never('O', 50);

    // Someone arriving later is told it all happened.
    const late = await enter(page, request, card, 'late', { nickname: 'Late' });
    expect(await late.hi()).toMatchObject({ opened: true, blown: true });

    // The crown seat is not counted as a guest in the room's status; the seat is taken.
    const status = await call(request, 'GET', `${partyHttpOrigin()}/__dev/status/${card.id}`);
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ live: true, star: true });
    // Counted: the host, the second person who asked for the seat (a plain guest) and the latecomer.
    expect(status.body.count).toBe(3);
    expect([...status.body.names].sort()).toEqual(['Anya', 'Kabir', 'Late']);
  });

  test('the host starts the song for everyone, once a minute, and latecomers join in', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const host = await enter(page, request, card, 'host', { host: true });
    const guest = await enter(page, request, card, 'guest', { nickname: 'Meera' });

    // A guest asking for it is a strike, not a song.
    await guest.send({ t: 's' });
    await host.never('S', 300);

    await host.send({ t: 's' });
    const hostSong = await host.next('S');
    const guestSong = await guest.next('S');
    expect(guestSong.at).toBe(hostSong.at);
    expect(hostSong.at - Date.now()).toBeGreaterThan(0);
    expect(hostSong.at - Date.now()).toBeLessThanOrEqual(3100);
    await host.send({ t: 's' });
    await sleep(400);
    expect(await guest.got('S')).toHaveLength(1);

    const late = await enter(page, request, card, 'late', { nickname: 'Late' });
    expect((await late.hi()).sing).toEqual({ at: hostSong.at });
  });

  test('the host mutes a guest (seat kept, nothing they do reaches anyone) and unmutes them', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const host = await enter(page, request, card, 'host', { host: true });
    const guest = await enter(page, request, card, 'guest', { nickname: 'Meera' });
    const other = await enter(page, request, card, 'other', { nickname: 'Dev' });
    const guestId = (await guest.hi()).me.p;
    const hostId = (await host.hi()).me.p;

    await host.send({ t: 'm', p: guestId, on: true });
    expect(await guest.next('M')).toEqual({ t: 'M', on: true });
    await guest.send({ t: 'e', k: 1 });
    await guest.send({ t: 'f' });
    await guest.send({ t: 'c', x: 0.5, y: 0.5 });
    await other.never('E', 300);
    await other.never('F', 50);
    await other.never('C', 50);
    // Still in the room, and a late joiner sees them muted.
    const late = await enter(page, request, card, 'late', { nickname: 'Late' });
    expect((await late.hi()).peers.find((peer) => peer.p === guestId)).toMatchObject({ n: 'Meera', m: 1 });

    await host.send({ t: 'm', p: guestId, on: false });
    expect(await guest.next('M', (f) => f.on === false)).toEqual({ t: 'M', on: false });
    await guest.send({ t: 'e', k: 2 });
    expect(await other.next('E')).toMatchObject({ p: guestId, k: 2 });

    // The host cannot be muted, and a guest cannot mute anyone.
    await host.send({ t: 'm', p: hostId, on: true });
    await host.never('M', 200);
    await other.send({ t: 'm', p: guestId, on: true });
    await sleep(400);
    expect((await guest.got('M')).filter((f) => f.on === true)).toHaveLength(1);
  });

  test('removing a guest closes them, bans their device and network, and never locks out the host', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const sharedIp = freshIp();
    const host = await enter(page, request, card, 'host', { host: true, ip: sharedIp });
    const guest = await enter(page, request, card, 'guest', { nickname: 'Meera', sid: 'meera-device-1', ip: sharedIp });
    const bystander = await enter(page, request, card, 'bystander', { nickname: 'Dev' });
    const guestId = (await guest.hi()).me.p;

    await host.send({ t: 'k', p: guestId });
    expect(await guest.next('K')).toEqual({ t: 'K' });
    expect(await guest.closed()).toMatchObject({ code: CLOSE.REMOVED });
    expect(await host.next('l')).toEqual({ t: 'l', p: guestId });
    await bystander.next('l');

    // Same device, same network, another device on that network: turned away at the door.
    const again = await enter(page, request, card, 'again', { nickname: 'Meera', sid: 'meera-device-1' });
    expect((await again.closed()).code).toBe(CLOSE.REMOVED);
    expect(await again.got('hi')).toEqual([]);
    const sameNet = await enter(page, request, card, 'samenet', { nickname: 'Meera Two', ip: sharedIp });
    expect((await sameNet.closed()).code).toBe(CLOSE.REMOVED);
    // Someone else, elsewhere, is welcome; the host (on the removed guest's network) can reconnect.
    const fresh = await enter(page, request, card, 'fresh', { nickname: 'Fresh' });
    expect(await fresh.hi()).toBeTruthy();
    const hostAgain = await enter(page, request, card, 'hostagain', { host: true, ip: sharedIp, sid: host.sid });
    expect(await hostAgain.hi()).toMatchObject({ me: { r: 'h' } });
    expect((await host.closed()).code).toBe(CLOSE.REPLACED);

    // The host cannot remove themself, and guests cannot remove anyone.
    const hostId = (await hostAgain.hi()).me.p;
    await hostAgain.send({ t: 'k', p: hostId });
    await bystander.send({ t: 'k', p: (await fresh.hi()).me.p });
    await sleep(300);
    expect((await hostAgain.view()).closed).toBeNull();
    expect((await fresh.view()).closed).toBeNull();
  });

  test('ending the party tells everyone, closes every socket, and the same links cannot reopen it', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const host = await enter(page, request, card, 'host', { host: true });
    const guest = await enter(page, request, card, 'guest', { nickname: 'Meera' });
    const star = await enter(page, request, card, 'star', { star: true });

    // A guest cannot end it.
    await guest.send({ t: 'x' });
    await sleep(300);
    expect((await host.view()).closed).toBeNull();

    await host.send({ t: 'x' });
    for (const who of [guest, star, host]) {
      expect(await who.next('X')).toEqual({ t: 'X', why: 'host' });
      expect((await who.closed()).code).toBe(CLOSE.ENDED);
    }
    // A new socket, even from a brand new device, is told it is over.
    const newcomer = await enter(page, request, card, 'newcomer', { nickname: 'Dev' });
    expect(await newcomer.next('X')).toEqual({ t: 'X', why: 'host' });
    expect((await newcomer.closed()).code).toBe(CLOSE.ENDED);
    expect(await newcomer.got('hi')).toEqual([]);
    const status = await call(request, 'GET', `${partyHttpOrigin()}/__dev/status/${card.id}`);
    expect(status.body).toMatchObject({ live: false, count: 0 });
  });

  test('a token whose closing time has passed gets "the party is over", not a seat', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const probe = partyApi(request, card);
    const join = await probe.join({ nickname: 'Meera' });
    const claims = await signed.verifyToken(mediaSecret(), 'party.v1', join.body.token);
    const stale = await signed.signToken(mediaSecret(), 'party.v1', { ...claims, cl: Math.floor(Date.now() / 1000) - 30 });
    const guest = await enter(page, request, card, 'guest', { nickname: 'Meera', token: stale });
    expect(await guest.next('X')).toEqual({ t: 'X', why: 'time' });
    expect((await guest.closed()).code).toBe(CLOSE.ENDED);
  });

  test('a newer socket of the same device replaces the old one quietly', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const host = await enter(page, request, card, 'host', { host: true });
    const first = await enter(page, request, card, 'first', { nickname: 'Meera', sid: 'meera-phone-01' });
    const firstId = (await first.hi()).me.p;
    await host.next('j');
    const hostJoins = (await host.got('j')).length;

    const second = await enter(page, request, card, 'second', { nickname: 'Meera', sid: 'meera-phone-01' });
    expect((await first.closed()).code).toBe(CLOSE.REPLACED);
    // Same seat: same id, no leave and no second join for the others.
    expect((await second.hi()).me.p).toBe(firstId);
    expect((await second.hi()).peers.map((peer) => peer.r)).toEqual(['h']);
    await sleep(400);
    expect((await host.got('j')).length).toBe(hostJoins);
    expect(await host.got('l')).toEqual([]);
    // Only the new socket is the participant now: its emoji is relayed, once.
    await second.send({ t: 'e', k: 5 });
    expect(await host.next('E')).toMatchObject({ p: firstId, k: 5 });
    await sleep(200);
    expect(await host.got('E')).toHaveLength(1);
  });

  test('misbehaving sockets are closed: oversize, binary, three strikes, emoji floods', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const host = await enter(page, request, card, 'host', { host: true });

    const big = await enter(page, request, card, 'big', { nickname: 'Big Frame' });
    await big.sendRaw(JSON.stringify({ t: 'f', pad: 'x'.repeat(300) }));
    expect((await big.closed()).code).toBe(CLOSE.POLICY);

    const bin = await enter(page, request, card, 'bin', { nickname: 'Binary' });
    await bin.sendBinary();
    expect((await bin.closed()).code).toBe(CLOSE.POLICY);

    // Malformed, wrong type, out of range: each is a strike; the third closes the socket.
    const junk = await enter(page, request, card, 'junk', { nickname: 'Junk' });
    await junk.sendRaw('not json');
    await junk.sendRaw(JSON.stringify({ t: 'zzz' }));
    await sleep(300);
    expect((await junk.view()).closed).toBeNull();
    await junk.send({ t: 'e', k: 99 });
    expect((await junk.closed()).code).toBe(CLOSE.POLICY);

    // Host-only frames from a guest are strikes too.
    const sneaky = await enter(page, request, card, 'sneaky', { nickname: 'Sneaky' });
    await sneaky.send({ t: 'x' });
    await sneaky.send({ t: 's' });
    await sneaky.send({ t: 'k', p: 1 });
    expect((await sneaky.closed()).code).toBe(CLOSE.POLICY);
    expect((await host.view()).closed).toBeNull();
    await host.never('S', 100);

    // More emoji than the burst allows, faster than they refill.
    const flood = await enter(page, request, card, 'flood', { nickname: 'Flooder' });
    for (let i = 0; i < 12; i += 1) await flood.send({ t: 'e', k: i % 8 });
    expect((await flood.closed()).code).toBe(CLOSE.POLICY);
    const delivered = (await host.got('E')).length;
    expect(delivered).toBeGreaterThanOrEqual(1);
    expect(delivered).toBeLessThanOrEqual(5);

    // Pointer floods are quietly dropped (clients throttle themselves); nobody is closed for them.
    const jittery = await enter(page, request, card, 'jittery', { nickname: 'Jitter' });
    for (let i = 0; i < 60; i += 1) await jittery.send({ t: 'c', x: (i % 100) / 100, y: 0.5 });
    await jittery.send({ t: 'p', c: 7 });
    await jittery.next('P');
    expect((await jittery.view()).closed).toBeNull();
    await sleep(400);
    const pointerFrames = (await host.got('C')).reduce((n, f) => n + f.u.length, 0);
    expect(pointerFrames).toBeGreaterThan(0);
    expect(pointerFrames).toBeLessThan(60);
  });

  test('20 sockets fill a room (the 21st is told it is full), and a device can always reconnect into its own seat', async ({ page, request, db, cards }) => {
    test.setTimeout(120_000);
    await openPage(page);
    const card = await groupCard(cards, db);
    const ips = Array.from({ length: 7 }, () => freshIp());
    const people = [];
    people.push(await enter(page, request, card, 'p0', { host: true, ip: ips[0] }));
    for (let i = 1; i < 20; i += 1) {
      people.push(await enter(page, request, card, `p${i}`, { nickname: `Guest ${i}`, ip: ips[i % 7] }));
    }
    for (const person of people) expect(person.result.opened, person.name).toBe(true);
    expect((await people[19].hi()).peers).toHaveLength(19);

    const status = await call(request, 'GET', `${partyHttpOrigin()}/__dev/status/${card.id}`);
    expect(status.body.count).toBe(20);
    expect(status.body.names).toHaveLength(3);

    const extra = await enter(page, request, card, 'extra', { nickname: 'One Too Many', ip: ips[6] });
    expect((await extra.closed()).code).toBe(CLOSE.FULL);
    expect(await extra.got('hi')).toEqual([]);

    // A reconnect of someone already in is not "one more".
    const back = await enter(page, request, card, 'back', { nickname: 'Guest 5', sid: people[5].sid, ip: ips[5 % 7] });
    expect(await back.hi()).toBeTruthy();
    expect((await people[5].closed()).code).toBe(CLOSE.REPLACED);
    // Somebody leaving makes room.
    await people[7].close();
    await people[0].next('l');
    const room = await enter(page, request, card, 'room', { nickname: 'Now There Is', ip: ips[0] });
    expect(await room.hi()).toBeTruthy();
    await page.evaluate(closeAll);
  });

  test('no more than three sockets from one network', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const home = freshIp();
    const a = await enter(page, request, card, 'a', { nickname: 'Anna', ip: home });
    const b = await enter(page, request, card, 'b', { nickname: 'Ben', ip: home });
    const c = await enter(page, request, card, 'c', { nickname: 'Cara', ip: home });
    for (const person of [a, b, c]) expect(await person.hi()).toBeTruthy();
    const d = await enter(page, request, card, 'd', { nickname: 'Dev', ip: home });
    expect((await d.closed()).code).toBe(CLOSE.POLICY);
    expect(await d.got('hi')).toEqual([]);
    // Another network is fine; a reconnect of someone on the busy network is too.
    const elsewhere = await enter(page, request, card, 'elsewhere', { nickname: 'Else', ip: freshIp() });
    expect(await elsewhere.hi()).toBeTruthy();
    const again = await enter(page, request, card, 'again', { nickname: 'Anna', sid: a.sid, ip: home });
    expect(await again.hi()).toBeTruthy();
    expect((await a.closed()).code).toBe(CLOSE.REPLACED);
  });

  test('rooms are separate: nothing said in one card reaches another', async ({ page, request, db, cards }) => {
    await openPage(page);
    const one = await groupCard(cards, db);
    const two = await groupCard(cards, db);
    const aHost = await enter(page, request, one, 'a_host', { host: true });
    const aGuest = await enter(page, request, one, 'a_guest', { nickname: 'Meera' });
    const bHost = await enter(page, request, two, 'b_host', { host: true });
    expect((await bHost.hi()).peers).toEqual([]);
    await aGuest.send({ t: 'e', k: 0 });
    await aHost.next('E');
    await bHost.never('E', 400);
    await aHost.send({ t: 'x' });
    await aGuest.next('X');
    await sleep(300);
    expect((await bHost.view()).closed).toBeNull();
    // The other card's room is still open for business.
    const bGuest = await enter(page, request, two, 'b_guest', { nickname: 'Dev' });
    expect(await bGuest.hi()).toBeTruthy();
  });

  test('the room status lists up to three guests and whether the crown seat is taken', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const empty = await call(request, 'GET', `${partyHttpOrigin()}/__dev/status/${card.id}`);
    expect(empty.body).toEqual({ live: false, count: 0, names: [], star: false });

    const host = await enter(page, request, card, 'host', { host: true });
    const a = await enter(page, request, card, 'a', { nickname: 'Anna' });
    await enter(page, request, card, 'b', { nickname: 'Ben' });
    await enter(page, request, card, 'c', { nickname: 'Cara' });
    await enter(page, request, card, 'd', { nickname: 'Dev' });
    const live = await call(request, 'GET', `${partyHttpOrigin()}/__dev/status/${card.id}`);
    expect(live.body).toMatchObject({ live: true, count: 5, star: false });
    // At most three names, whoever they are.
    expect(live.body.names).toHaveLength(3);
    for (const shown of live.body.names) expect(['Kabir', 'Anna', 'Ben', 'Cara', 'Dev']).toContain(shown);
    await enter(page, request, card, 'star', { star: true });
    const withStar = await call(request, 'GET', `${partyHttpOrigin()}/__dev/status/${card.id}`);
    expect(withStar.body).toMatchObject({ count: 5, star: true });
    await a.close();
    await host.next('l');
    expect((await call(request, 'GET', `${partyHttpOrigin()}/__dev/status/${card.id}`)).body.count).toBe(4);
  });

  test('the app route /api/party/[id]/status shows the same room', async ({ page, request, db, cards }) => {
    await openPage(page);
    const card = await groupCard(cards, db);
    const api = partyApi(request, card);
    expect((await api.status()).body).toEqual({ success: true, live: false, count: 0, names: [], star: false });
    await enter(page, request, card, 'host', { host: true });
    await enter(page, request, card, 'guest', { nickname: 'Meera' });
    await enter(page, request, card, 'star', { star: true });
    const res = await api.status();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, live: true, count: 2, star: true });
    expect([...res.body.names].sort()).toEqual(['Kabir', 'Meera']);
    // A card switched off reads empty, whoever is in the room.
    await db.birthdayPage.update({ where: { id: card.id }, data: { partyOff: true } });
    expect((await api.status()).body).toEqual({ success: true, live: false, count: 0, names: [], star: false });
  });
});

// ── The edge: who is let in ──────────────────────────────────────────────────

test.describe('@party party edge checks', () => {
  test.beforeEach(async () => {
    test.skip(process.env.QA_SKIP_PARTY === '1', 'QA_SKIP_PARTY=1: the party worker is not running.');
    test.skip(!(await partyWorkerUp()), 'The QA party worker is not answering on its port.');
  });

  const upgrade = (request, cardId, headers = {}) =>
    request.fetch(`${partyHttpOrigin()}/api/party/${cardId}/ws`, {
      method: 'GET',
      headers: {
        Upgrade: 'websocket',
        Connection: 'Upgrade',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': Buffer.from('0123456789abcdef').toString('base64'),
        ...headers,
      },
      failOnStatusCode: false,
      maxRedirects: 0,
    });

  test('a plain request is told to upgrade; a script without an Origin, or from another site, is refused', async ({ request, db, cards }) => {
    const card = await cards.create();
    await setPlan(db, card.id, 'group', { birthdayDate: new Date(`${todayUtc()}T00:00:00Z`) });
    const join = await partyApi(request, card).join({ nickname: 'Meera' });
    const protocols = `bgen-party.v1, tk.${join.body.token}`;
    const pageOrigin = new URL(process.env.QA_BASE_URL || 'http://127.0.0.1:3100').origin;

    const plain = await request.fetch(`${partyHttpOrigin()}/api/party/${card.id}/ws`, { failOnStatusCode: false });
    expect(plain.status()).toBe(426);

    const noOrigin = await upgrade(request, card.id, { 'Sec-WebSocket-Protocol': protocols });
    expect(noOrigin.status()).toBe(403);
    const evil = await upgrade(request, card.id, { Origin: 'https://evil.example', 'Sec-WebSocket-Protocol': protocols });
    expect(evil.status()).toBe(403);
    const lookalike = await upgrade(request, card.id, { Origin: `${pageOrigin}.evil.example`, 'Sec-WebSocket-Protocol': protocols });
    expect(lookalike.status()).toBe(403);
    // Nothing leaked into the refusal.
    expect(await evil.text()).not.toContain(join.body.token);
  });

  test('without a good token for this card there is no socket', async ({ request, db, cards }) => {
    const card = await cards.create();
    const other = await cards.create();
    for (const c of [card, other]) await setPlan(db, c.id, 'group', { birthdayDate: new Date(`${todayUtc()}T00:00:00Z`) });
    const mine = await partyApi(request, card).join({ nickname: 'Meera' });
    const theirs = await partyApi(request, other).join({ nickname: 'Meera' });
    const origin = new URL(process.env.QA_BASE_URL || 'http://127.0.0.1:3100').origin;
    const attempt = (protocols) => upgrade(request, card.id, { Origin: origin, ...(protocols ? { 'Sec-WebSocket-Protocol': protocols } : {}) });

    expect((await attempt('')).status()).toBe(401);
    expect((await attempt('bgen-party.v1')).status()).toBe(401);
    expect((await attempt(`tk.${mine.body.token}`)).status()).toBe(401);
    expect((await attempt(`bgen-party.v1, tk.${mine.body.token}, tk.${mine.body.token}`)).status()).toBe(401);
    expect((await attempt('bgen-party.v1, tk.garbage')).status()).toBe(401);
    // A token for another card, and one nobody here signed, are no good.
    expect((await attempt(`bgen-party.v1, tk.${theirs.body.token}`)).status()).toBe(401);
    const claims = await signed.verifyToken(mediaSecret(), 'party.v1', mine.body.token);
    const forged = await signed.signToken(`${mediaSecret()}-forged`, 'party.v1', claims);
    expect((await attempt(`bgen-party.v1, tk.${forged}`)).status()).toBe(401);
    const expired = await signed.signToken(mediaSecret(), 'party.v1', { ...claims, e: Math.floor(Date.now() / 1000) - 5 });
    expect((await attempt(`bgen-party.v1, tk.${expired}`)).status()).toBe(401);
    // A reaction ticket is not a party token.
    const ticket = await signed.signToken(mediaSecret(), 'reaction.v1', { ...claims });
    expect((await attempt(`bgen-party.v1, tk.${ticket}`)).status()).toBe(401);
  });

  test('a browser that offers a bad token never gets a socket', async ({ page, request, db, cards }) => {
    await page.goto(ALLOWED_PAGE);
    const card = await cards.create();
    await setPlan(db, card.id, 'group', { birthdayDate: new Date(`${todayUtc()}T00:00:00Z`) });
    const join = await partyApi(request, card).join({ nickname: 'Meera' });
    const url = socketUrl(join.body);
    const bad = await page.evaluate(openSocket, { name: 'bad', url, token: `${join.body.token.slice(0, -3)}AAA` });
    expect(bad.opened).toBe(false);
    expect((await page.evaluate(framesOf, { name: 'bad' })).frames).toEqual([]);
    const good = await page.evaluate(openSocket, { name: 'good', url, token: join.body.token });
    expect(good).toMatchObject({ opened: true, closed: null });
    await page.evaluate(closeAll);
  });
});
