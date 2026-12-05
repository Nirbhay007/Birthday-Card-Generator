const { expect } = require('../qa/fixtures/test');
const { testGrant } = require('../qa/helpers/api');
const {
  BRIEF,
  briefOf,
  freshIp,
  cronHeaders,
  call,
  takeOf,
  pollSong,
  songTest: test,
  seedQueuedTake,
  withUsageShift,
  webhookSecret,
  postWebhook,
} = require('../qa/helpers/songs');
const { RAZORPAY_ENABLED } = require('../qa/env');
const { priceOf } = require('../src/lib/pricing.js');

/**
 * "Their song" API (.revamp/v3/plan-song.md S8, "songs-api"). Real routes, the
 * mock music and lyric providers (qa/env.js), no browser. A take is a 20 second
 * WAV that takes about 1.5 s to "record"; `next dev` runs it right after the
 * response, so a test that waits for take 1 waits a few seconds.
 *
 * Budgets: RL_SONG allows 6 song writes per minute per network (draft, rewrite,
 * PATCH and take share it), so each test keeps to that or uses its own `ip`. The
 * two caps that read SongUsage (daily drafts, fully booked) are global to the QA
 * database: they shift the counter for the length of one request, then put it
 * back, and a draft another worker writes in that instant would be refused.
 *
 * Not covered here: the real ElevenLabs / MiniMax / Claude calls (songs-unit
 * stubs them), the Razorpay checkout itself (needs a test key pair) and the
 * signed webhook unless QA's server has RAZORPAY_WEBHOOK_SECRET.
 */

const AUDIO_URL = /^\/api\/songs\/audio\/\d{13}-[a-f0-9]{48}\.wav$/;
const TIMING_URL = /^\/api\/songs\/audio\/\d{13}-[a-f0-9]{48}\.json$/;
const FAKE_ID = 'c' + 'x'.repeat(24); // shaped like a row id, matches nothing
const futureIso = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

test.describe('songs API: the owner, the free draft and the lyrics', () => {
  test('GET /api/songs is owner-only, never cached, and prefills from the card @smoke', async ({ song }) => {
    const card = await song.card();
    const { api } = song;

    const anon = await api.list(card, { token: null });
    expect(anon.status).toBe(403);
    expect(anon.body).toMatchObject({ success: false, code: 'not_owner' });
    expect(anon.headers['cache-control']).toContain('no-store');
    expect((await api.list(card, { token: 'f'.repeat(48) })).status).toBe(403);

    const unknown = await api.list({ id: FAKE_ID, editToken: card.editToken });
    expect(unknown.status).toBe(404);
    expect(unknown.body.code).toBe('not_found');
    expect((await api.list({ id: 'a', editToken: card.editToken })).status).toBe(404);

    const ok = await api.list(card);
    expect(ok.status).toBe(200);
    expect(ok.headers['cache-control']).toContain('no-store');
    expect(ok.body).toMatchObject({ success: true, song: null });
    expect(ok.body.card).toMatchObject({ id: card.id, senderName: 'QA Bot', relationship: 'Friend', suggestedRelationship: 'friend', age: 29, hasSong: false });
    expect(ok.body.card.recipientName).toBe(card.payload.recipientName);
    expect(ok.body.languages).toEqual(expect.arrayContaining(['en', 'hinglish', 'hi']));
    expect(ok.body.limits).toEqual({ freeDrafts: 3, paidDrafts: 3, takes: 2, lengthSec: 90 });
    expect(ok.body.availability).toHaveProperty('ok');
    expect(JSON.stringify(ok.body)).not.toContain(card.editToken);
  });

  test('POST /api/songs refuses a bad brief with field codes and stores nothing', async ({ song, db }) => {
    const card = await song.card();
    const { api } = song;

    const bad = await api.draft(card, { name: '', relationship: 'x', age: 200, facts: ['a', 'b', 'c', 'd'], genre: 'jazz', tone: 'sweet', voice: 'female', language: 'fr' });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('invalid_brief');
    expect(bad.body.errors).toMatchObject({ name: 'required', relationship: 'required', age: 'invalid', facts: 'too_many', genre: 'required', language: 'required' });

    const lofi = await api.draft(card, briefOf({ age: 12, genre: 'lofi' }));
    expect(lofi.status).toBe(400);
    expect(lofi.body.errors.genre).toBe('minor_genre');
    const partner = await api.draft(card, briefOf({ age: 12, genre: 'kids', relationship: 'partner' }));
    expect(partner.status).toBe(400);
    expect(partner.body.errors.relationship).toBe('minor_romantic');

    const noCard = await api.draft({ id: '', editToken: card.editToken }, BRIEF);
    expect(noCard.status).toBe(404);
    expect(await db.song.count({ where: { pageId: card.id } })).toBe(0);
  });

  test('a draft: lyrics written free, server-only fields stay server-side, a restart reuses it @smoke', async ({ song, db, request, ip }) => {
    const card = await song.card();
    const { api } = song;

    // The token may ride in the body (some clients cannot set headers).
    const created = await call(request, 'POST', '/api/songs', { ip, data: { cardId: card.id, brief: BRIEF, editToken: card.editToken } });
    expect(created.status).toBe(200);
    const view = created.body.song;
    expect(view).toMatchObject({ cardId: card.id, status: 'draft', paid: false, consent: false, lyricsVersion: 1, draftsLeft: 2, takesLeft: 2, publishedTakeId: null, takes: [] });
    expect(view.brief).toMatchObject({ name: 'Saanvi', sayAs: 'Saan-vee', relationship: 'friend', age: 29, facts: ['loves chai', 'always late'], genre: 'pop', tone: 'sweet', voice: 'female', language: 'en' });
    const lines = view.lyrics.sections.flatMap((s) => s.lines);
    expect(lines).toHaveLength(18);
    expect(view.lyrics.sungName).toBe('Saan-vee');
    const chorus = view.lyrics.sections.find((s) => s.kind === 'chorus');
    expect(chorus.lines.some((l) => l.text.includes('Saanvi'))).toBe(true);
    expect(chorus.lines.some((l) => l.sing.includes('Saan-vee'))).toBe(true);
    const raw = JSON.stringify(created.body);
    for (const secret of ['"spec"', 'ipHash', 'orderId', 'editToken', card.editToken, ip]) expect(raw, `leaks ${secret}`).not.toContain(secret);

    const row = await db.song.findUnique({ where: { id: view.id } });
    expect(row).toMatchObject({ status: 'draft', draftsUsed: 1, consentAt: null, orderId: null });
    expect(row.ipHash).toMatch(/^[a-f0-9]{64}$/);

    const listed = await api.list(card);
    expect(listed.body.song.id).toBe(view.id);
    expect(listed.body.song.draftsLeft).toBe(2);

    // Sending the five answers again rewrites the same song and uses a draft.
    const again = await api.draft(card, briefOf({ tone: 'funny' }));
    expect(again.status).toBe(200);
    expect(again.body.song.id).toBe(view.id);
    expect(again.body.song).toMatchObject({ lyricsVersion: 2, draftsLeft: 1 });
    expect(again.body.song.brief.tone).toBe('funny');
    expect(await db.song.count({ where: { pageId: card.id } })).toBe(1);
  });

  test('a brief the writer will not sing is refused (422) and nothing of it is kept', async ({ song, db }) => {
    const card = await song.card();
    const res = await song.api.draft(card, briefOf({ facts: ['loves porn'] }));
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ success: false, code: 'brief_rejected' });
    const rows = await db.song.findMany({ where: { pageId: card.id } });
    for (const row of rows) {
      expect(row.status).toBe('deleted');
      expect(row.brief).toBeNull();
    }
    const listed = await song.api.list(card);
    expect(listed.body.song).toBeNull();
  });

  test('a rewrite takes a nudge, uses a draft, and only the owner may ask', async ({ song }) => {
    const card = await song.card();
    const { api } = song;
    const first = await song.draft(card);
    const before = JSON.stringify(first.lyrics.sections[0]);

    expect((await api.rewrite(card, first.id, 'louder')).status).toBe(400);
    expect((await api.rewrite(card, first.id, 'louder')).body.code).toBe('invalid_nudge');
    const stranger = await api.rewrite(card, first.id, 'funnier', { token: 'f'.repeat(48) });
    expect(stranger.status).toBe(403);
    expect(stranger.body.code).toBe('not_owner');

    const funnier = await api.rewrite(card, first.id, 'funnier');
    expect(funnier.status).toBe(200);
    expect(funnier.body.song).toMatchObject({ id: first.id, lyricsVersion: 2, draftsLeft: 1 });
    expect(JSON.stringify(funnier.body.song.lyrics.sections[0])).not.toBe(before);
  });

  test('three free drafts, then draft_limit; the words stay and can still be edited by hand', async ({ song }) => {
    const card = await song.card();
    const { api } = song;
    const first = await song.draft(card);
    expect((await api.rewrite(card, first.id, 'funnier')).status).toBe(200);
    expect((await api.rewrite(card, first.id, 'emotional')).status).toBe(200);

    const over = await api.rewrite(card, first.id, 'simpler');
    expect(over.status).toBe(429);
    expect(over.body).toMatchObject({ success: false, code: 'draft_limit' });

    const read = await api.get(card, first.id);
    expect(read.body.song.draftsLeft).toBe(0);
    expect(read.body.song.lyrics.sections.length).toBeGreaterThan(1);

    const doc = read.body.song.lyrics;
    doc.title = 'Edited by hand';
    const edit = await api.patch(card, first.id, { lyrics: doc });
    expect(edit.status).toBe(200);
    expect(edit.body.song.lyrics.title).toBe('Edited by hand');
  });

  test('editing lyrics saves the display text and derives what is sung on the server @smoke', async ({ song }) => {
    const card = await song.card();
    const { api } = song;
    const first = await song.draft(card);
    const doc = JSON.parse(JSON.stringify(first.lyrics));
    doc.title = 'My new title';
    doc.sections[0].lines[0] = { text: 'A brand new line for Saanvi', sing: 'SECRET HIDDEN WORDS' };
    doc.sungName = 'Evil';
    doc.nameInLyrics = 'Evil';

    const saved = await api.patch(card, first.id, { lyrics: doc });
    expect(saved.status).toBe(200);
    const lyrics = saved.body.song.lyrics;
    expect(lyrics.title).toBe('My new title');
    expect(lyrics.sections[0].lines[0]).toEqual({ text: 'A brand new line for Saanvi', sing: 'A brand new line for Saan-vee' });
    expect(lyrics.sungName).toBe('Saan-vee');
    expect(lyrics.nameInLyrics).toBe('Saanvi');
    expect(JSON.stringify(saved.body)).not.toContain('SECRET HIDDEN WORDS');
    expect(saved.body.song.lyricsVersion).toBe(first.lyricsVersion + 1);

    // Sending the saved words back keeps them as they are.
    const same = await api.patch(card, first.id, { lyrics });
    expect(same.status).toBe(200);
    expect(same.body.song.lyrics).toEqual(lyrics);
    const read = await api.get(card, first.id);
    expect(read.body.song.lyrics.sections[0].lines[0].text).toBe('A brand new line for Saanvi');
  });

  test('edits that cannot go in a song are refused and nothing is saved', async ({ song }) => {
    const card = await song.card();
    const { api } = song;
    const first = await song.draft(card);
    const clone = () => JSON.parse(JSON.stringify(first.lyrics));

    // A phone number: the safety check names the line.
    let doc = clone();
    doc.sections[0].lines[2] = { text: 'WhatsApp me 9876543210' };
    let res = await api.patch(card, first.id, { lyrics: doc });
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ success: false, code: 'lyrics_rejected', verdict: 'contact_info', line: 3 });

    // A word the writer will not sing.
    doc = clone();
    doc.sections[2].lines[1] = { text: 'you sexy thing' };
    res = await api.patch(card, first.id, { lyrics: doc });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('lyrics_rejected');
    expect(res.body.line).toBe(10);

    // A chorus that never says the name.
    doc = clone();
    const chorus = doc.sections.findIndex((s) => s.kind === 'chorus');
    doc.sections[chorus].lines = doc.sections[chorus].lines.map(() => ({ text: 'La la la la la' }));
    res = await api.patch(card, first.id, { lyrics: doc });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('invalid_lyrics');
    expect(res.body.errors.some((e) => e.code === 'name_in_chorus')).toBe(true);

    // Too much text.
    doc = clone();
    doc.title = 'x'.repeat(9000);
    res = await api.patch(card, first.id, { lyrics: doc });
    expect(res.status).toBe(413);
    expect(res.body.code).toBe('too_large');

    const read = await api.get(card, first.id);
    expect(read.body.song.lyrics).toEqual(first.lyrics);
    expect(read.body.song.lyricsVersion).toBe(first.lyricsVersion);
  });

  test('consent and the sound are saved without a rewrite; a style the brief forbids is refused', async ({ song }) => {
    const card = await song.card();
    const { api } = song;
    const first = await song.draft(card);

    const ticked = await api.patch(card, first.id, { consent: true });
    expect(ticked.body.song.consent).toBe(true);

    const sound = await api.patch(card, first.id, { style: { genre: 'lofi', voice: 'male' } });
    expect(sound.status).toBe(200);
    expect(sound.body.song.brief).toMatchObject({ genre: 'lofi', voice: 'male' });
    expect(sound.body.song.lyricsVersion).toBe(first.lyricsVersion);
    expect(sound.body.song.draftsLeft).toBe(first.draftsLeft);

    const bad = await api.patch(card, first.id, { style: { genre: 'jazz' } });
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('invalid_brief');
    expect(bad.body.errors.genre).toBe('required');

    const off = await api.patch(card, first.id, { consent: false });
    expect(off.body.song.consent).toBe(false);
  });
});

test.describe('songs API: paying, the first take and the audio', () => {
  test('a test purchase needs the owner, a finished draft and the consent tick; it works once @critical', async ({ song, db }) => {
    const card = await song.card();
    const other = await song.card();
    const { api } = song;
    const first = await song.draft(card);

    // No consent yet.
    const early = await api.pay(card, first.id);
    expect(early.status).toBe(409);
    expect(early.body.code).toBe('song_not_ready');

    // Nobody else may buy it.
    expect((await api.pay(card, first.id, {}, { token: null })).status).toBe(403);
    const stranger = await api.pay(card, first.id, {}, { token: other.editToken });
    expect(stranger.status).toBe(403);
    expect(stranger.body.code).toBe('not_owner');
    expect((await api.pay(card, FAKE_ID)).status).toBe(404);

    // A take before payment is refused.
    const takeEarly = await api.takes(card, first.id);
    expect(takeEarly.status).toBe(402);
    expect(takeEarly.body.code).toBe('not_paid');

    await song.consent(card, first.id);
    const paid = await api.pay(card, first.id);
    expect(paid.status).toBe(200);
    expect(paid.body).toMatchObject({ success: true, testMode: true, isVip: false, tier: 'song', plan: null, songId: first.id, pageId: card.id });
    expect(paid.body.orderId).toMatch(/^test_song_[a-f0-9]{16}$/);

    const row = await db.song.findUnique({ where: { id: first.id } });
    expect(row).toMatchObject({ status: 'paid', orderId: paid.body.orderId });
    expect(row.paidAt).toBeTruthy();
    const order = await db.premiumOrder.findUnique({ where: { orderId: paid.body.orderId } });
    const price = priceOf('song', 'IN');
    expect(order).toMatchObject({ provider: 'test', tier: 'song', status: 'paid', songId: first.id, pageId: card.id, amount: price.minor, currency: price.currency });
    expect(order.receiptSentAt).toBeTruthy();

    const again = await api.pay(card, first.id);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('already_paid');
    expect((await db.premiumOrder.count({ where: { songId: first.id } }))).toBe(1);

    // The card already has its song: a new draft is refused.
    const redraft = await api.draft(card, BRIEF);
    expect(redraft.status).toBe(409);
    expect(redraft.body.code).toBe('song_exists');

    const view = await pollSong(api, card, first.id, (s) => s.takes.length === 1);
    expect(view).toMatchObject({ status: 'paid', paid: true });
    expect(view.takes[0].n).toBe(1);
  });

  test('take 1 renders on the mock provider, puts itself on the card, and the audio route serves it @critical', async ({ song, db, request }) => {
    const card = await song.card();
    const { api } = song;
    const { take, song: ready } = await song.paid(card);

    expect(take).toMatchObject({ n: 1, status: 'ready', durationMs: 20000, timing: 'word', errorCode: null });
    expect(take.audioUrl).toMatch(AUDIO_URL);
    expect(take.lyricsUrl).toMatch(TIMING_URL);
    expect(ready.takesLeft).toBe(1);

    const published = await pollSong(api, card, ready.id, (s) => !!s.publishedTakeId && !!s.readyAt);
    expect(published.publishedTakeId).toBe(take.id);

    const row = await db.birthdayPage.findUnique({ where: { id: card.id } });
    expect(row.songUrl).toBe(take.audioUrl);
    expect(row.songInfo).toMatchObject({ durationMs: 20000, timing: 'word', language: 'en', lyricsUrl: take.lyricsUrl });
    expect(typeof row.songInfo.title).toBe('string');

    // What a recipient's card receives: the song, never the brief or the order.
    const pub = await request.get(`/api/birthday/${card.id}`, { headers: { 'x-forwarded-for': song.ip } });
    const pubBody = await pub.json();
    expect(pubBody.page.song).toEqual({ url: take.audioUrl, title: row.songInfo.title, lyricsUrl: take.lyricsUrl, durationMs: 20000, timing: 'word', language: 'en' });
    expect(pubBody.page).not.toHaveProperty('brief');
    expect(JSON.stringify(pubBody)).not.toContain('orderId');

    // The audio file: public, same origin, ranges work.
    const full = await request.get(take.audioUrl);
    expect(full.status()).toBe(200);
    const bytes = await full.body();
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(full.headers()['content-type']).toBe('audio/wav');
    expect(full.headers()['accept-ranges']).toBe('bytes');
    expect(full.headers()['cache-control']).toContain('immutable');
    expect(full.headers()['x-content-type-options']).toBe('nosniff');
    // (A compressing server may drop Content-Length; when it is there it must be the real size.)
    if (full.headers()['content-length']) expect(Number(full.headers()['content-length'])).toBe(bytes.length);
    expect(full.headers()['content-disposition']).toBeUndefined();

    const head = await request.get(take.audioUrl, { headers: { range: 'bytes=0-99' } });
    expect(head.status()).toBe(206);
    expect(head.headers()['content-range']).toBe(`bytes 0-99/${bytes.length}`);
    expect((await head.body()).length).toBe(100);
    const tail = await request.get(take.audioUrl, { headers: { range: 'bytes=-10' } });
    expect(tail.status()).toBe(206);
    expect(Buffer.compare(await tail.body(), bytes.subarray(bytes.length - 10))).toBe(0);
    const past = await request.get(take.audioUrl, { headers: { range: `bytes=${bytes.length + 5}-` } });
    expect(past.status()).toBe(416);
    expect(past.headers()['content-range']).toBe(`bytes */${bytes.length}`);

    const download = await request.get(`${take.audioUrl}?dl=1`);
    expect(download.headers()['content-disposition']).toBe('attachment; filename="birthday-song.wav"');

    // Anything that is not a song file name is a 404 before storage is touched.
    for (const bad of ['/api/songs/audio/1-abc.wav', '/api/songs/audio/not-a-song.mp3']) {
      expect((await request.get(bad)).status(), bad).toBe(404);
    }

    // The lyrics with their times.
    const timing = await request.get(take.lyricsUrl);
    expect(timing.status()).toBe(200);
    expect(timing.headers()['content-type']).toContain('application/json');
    const doc = await timing.json();
    expect(doc).toMatchObject({ v: 1, timing: 'word' });
    expect(doc.lines).toHaveLength(18);
    expect(doc.lines[0]).toMatchObject({ k: 'verse' });
    expect(doc.lines.every((l, i, all) => i === 0 || l.s >= all[i - 1].s)).toBe(true);
  });

  test('a second take: simultaneous starts make one, take 2 does not replace take 1 until published', async ({ song, db }) => {
    const card = await song.card();
    const other = await song.card();
    const { api } = song;
    const { song: ready, take: one } = await song.paid(card);
    await pollSong(api, card, ready.id, (s) => !!s.publishedTakeId);

    const [a, b] = await Promise.all([api.takes(card, ready.id), api.takes(card, ready.id)]);
    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([202, 409]);
    const accepted = a.status === 202 ? a : b;
    const refused = a.status === 202 ? b : a;
    expect(refused.body).toMatchObject({ success: false, code: 'take_in_progress' });
    expect(accepted.body.take).toMatchObject({ n: 2, status: 'queued' });
    expect(accepted.body.song.takesLeft).toBe(0);

    const both = await song.untilReady(card, ready, 2);
    const two = takeOf(both, 2);
    expect(two.audioUrl).toMatch(AUDIO_URL);
    expect(two.audioUrl).not.toBe(one.audioUrl);
    // Take 2 is a new option, never a silent swap.
    expect(both.publishedTakeId).toBe(one.id);
    expect(both.takesLeft).toBe(0);

    const none = await api.takes(card, ready.id);
    expect(none.status).toBe(409);
    expect(none.body.code).toBe('no_takes_left');

    // Publishing: the owner only, a real take only, and the edge is told to purge.
    expect((await api.publish(card, ready.id, 'abc')).status).toBe(400);
    expect((await api.publish(card, ready.id, 'abc')).body.code).toBe('invalid_take');
    const missing = await api.publish(card, ready.id, FAKE_ID);
    expect(missing.status).toBe(409);
    expect(missing.body.code).toBe('take_not_ready');
    expect((await api.publish(card, ready.id, two.id, { token: other.editToken })).status).toBe(403);

    const switched = await api.publish(card, ready.id, two.id);
    expect(switched.status).toBe(200);
    expect(switched.headers['x-bgen-purge-card']).toBe(card.id);
    expect(switched.body.song.publishedTakeId).toBe(two.id);
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).songUrl).toBe(two.audioUrl);

    const back = await api.publish(card, ready.id, one.id);
    expect(back.status).toBe(200);
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).songUrl).toBe(one.audioUrl);
  });

  test('deleting a song removes its files, words and card link for good, and the card can start over', async ({ song, db, request }) => {
    const card = await song.card();
    const { api } = song;
    const { song: ready, take } = await song.paid(card);
    await pollSong(api, card, ready.id, (s) => !!s.publishedTakeId);

    expect((await api.remove(card, ready.id, { token: null })).status).toBe(403);
    const gone = await api.remove(card, ready.id);
    expect(gone.status).toBe(200);
    expect(gone.body).toMatchObject({ success: true, deleted: true });
    expect(gone.headers['x-bgen-purge-card']).toBe(card.id);

    const row = await db.song.findUnique({ where: { id: ready.id } });
    expect(row).toMatchObject({ status: 'deleted', brief: null, lyrics: null, publishedTakeId: null });
    expect(row.deletedAt).toBeTruthy();
    const takes = await db.songTake.findMany({ where: { songId: ready.id } });
    expect(takes.length).toBeGreaterThan(0);
    for (const t of takes) expect(t).toMatchObject({ status: 'deleted', spec: null, audioKey: null, lyricsKey: null });
    const page = await db.birthdayPage.findUnique({ where: { id: card.id } });
    expect(page.songUrl).toBeNull();
    expect(page.songInfo).toBeNull();

    expect((await request.get(take.audioUrl)).status()).toBe(404);
    expect((await request.get(take.lyricsUrl)).status()).toBe(404);
    expect((await api.get(card, ready.id)).status).toBe(404);
    expect((await api.remove(card, ready.id)).status).toBe(404);
    const listed = await api.list(card);
    expect(listed.body.song).toBeNull();

    // A deleted song frees the card: a new draft is a new song.
    const fresh = await api.draft(card, BRIEF);
    expect(fresh.status).toBe(200);
    expect(fresh.body.song.id).not.toBe(ready.id);
  });

  test('a card sealed for its Premiere withholds the song until the owner or the reveal', async ({ song, request, ip }) => {
    const card = await song.card({ revealAt: futureIso(3) });
    await testGrant(request, ip, card.id, 'card_premiere');
    const { api } = song;
    const { song: ready } = await song.paid(card);
    await pollSong(api, card, ready.id, (s) => !!s.publishedTakeId);

    const sealed = (await api.card(card)).body;
    expect(sealed.page.sealed).toBe(true);
    expect(sealed.page.song).toBeNull();
    expect(JSON.stringify(sealed)).not.toContain('/api/songs/audio/');

    const owner = (await api.card(card, { token: card.editToken })).body;
    expect(owner.page.sealed).toBe(false);
    expect(owner.page.song.url).toMatch(AUDIO_URL);
  });
});

test.describe('songs API: the internal runner and the cron', () => {
  test('/api/songs/run: simultaneous calls render a take once, repeats are no-ops', async ({ song, db, request }) => {
    const card = await song.card();
    const first = await song.draft(card);
    const { song: seeded, take } = await seedQueuedTake(db, first);
    const run = (takeId) => call(request, 'POST', '/api/songs/run', { headers: cronHeaders(), data: { takeId } });

    const invalid = await run('x');
    test.skip(invalid.status === 401, 'The QA server has a CRON_SECRET this run does not know.');
    expect(invalid.status).toBe(400);
    expect(invalid.body.status).toBe('invalid');
    const unknown = await run(FAKE_ID);
    expect(unknown.status).toBe(410);
    expect(unknown.body.status).toBe('gone');

    const [x, y] = await Promise.all([run(take.id), run(take.id)]);
    for (const r of [x, y]) expect([200, 409]).toContain(r.status);
    const ready = [x, y].filter((r) => r.body.status === 'ready');
    expect(ready).toHaveLength(1);
    expect(ready[0].body.purgeCardId).toBe(card.id);
    for (const r of [x, y].filter((r) => r !== ready[0])) expect(['in_progress', 'already_done']).toContain(r.body.status);

    const row = await db.songTake.findUnique({ where: { id: take.id } });
    expect(row).toMatchObject({ status: 'ready', provider: 'mock', attempts: 1, durationMs: 20000, timing: 'word', costMicros: 0 });
    expect(row.audioKey).toMatch(/^songs\/\d{13}-[a-f0-9]{48}\.wav$/);
    expect(row.lyricsKey).toMatch(/^songs\/\d{13}-[a-f0-9]{48}\.json$/);
    const parent = await db.song.findUnique({ where: { id: seeded.id } });
    expect(parent.readyAt).toBeTruthy();
    expect(parent.publishedTakeId).toBe(take.id);

    const again = await run(take.id);
    expect(again.status).toBe(200);
    expect(again.body.status).toBe('already_done');
    expect((await db.songTake.findUnique({ where: { id: take.id } })).attempts).toBe(1);

    // A deleted song's take is gone for good (the queue acknowledges 410 and drops it).
    await song.api.remove(card, parent.id);
    expect((await run(take.id)).status).toBe(410);
  });

  test('/api/songs/run and /api/cron/songs refuse a wrong secret when one is set, and the sweep answers', async ({ request }) => {
    const secret = (process.env.CRON_SECRET || '').trim();
    if (secret) {
      const wrong = await call(request, 'GET', '/api/cron/songs', { headers: { authorization: 'Bearer not-the-secret' } });
      expect(wrong.status).toBe(401);
      const wrongRun = await call(request, 'POST', '/api/songs/run', { headers: { authorization: 'Bearer not-the-secret' }, data: { takeId: FAKE_ID } });
      expect(wrongRun.status).toBe(401);
    }
    const sweep = await call(request, 'GET', '/api/cron/songs', { headers: cronHeaders() });
    test.skip(sweep.status === 401, 'The QA server has a CRON_SECRET this run does not know.');
    expect(sweep.status).toBe(200);
    expect(sweep.body.success).toBe(true);
    expect(sweep.body).toHaveProperty('requeue');
    expect(sweep.body).toHaveProperty('retention');
  });
});

test.describe('songs API: limits', () => {
  test('five songs a day per network, then ip_limit', async ({ song, db }) => {
    const cardsMade = [];
    for (let i = 0; i < 5; i += 1) {
      const card = await song.card();
      cardsMade.push(card);
      const view = await song.draft(card);
      expect(view.status).toBe('draft');
    }
    const sixth = await song.card();
    const refused = await song.api.draft(sixth, BRIEF);
    expect(refused.status).toBe(429);
    expect(refused.body).toMatchObject({ success: false, code: 'ip_limit' });
    expect(await db.song.count({ where: { pageId: sixth.id } })).toBe(0);
    // Another network is not affected.
    const elsewhere = await song.api.draft(sixth, BRIEF, { ip: freshIp() });
    expect(elsewhere.status).toBe(200);
  });

  test.describe('shared counters', () => {
    test.describe.configure({ mode: 'serial' });

    test('the daily draft cap answers daily_cap, then drafting resumes when the counter is back', async ({ song, db }) => {
      const card = await song.card();
      const refused = await withUsageShift(db, 'drafts', 1_000_000, () => song.api.draft(card, BRIEF));
      expect(refused.status).toBe(429);
      expect(refused.body).toMatchObject({ success: false, code: 'daily_cap' });
      expect(await db.song.count({ where: { pageId: card.id } })).toBe(0);
      const ok = await song.api.draft(card, BRIEF);
      expect(ok.status).toBe(200);
    });

    test('"fully booked" stops sales but never the free lyrics', async ({ song, db }) => {
      const card = await song.card();
      const first = await song.draft(card);
      await song.consent(card, first.id);
      const booked = await withUsageShift(db, 'orders', 1_000_000, async () => {
        const listed = await song.api.list(card);
        const order = RAZORPAY_ENABLED ? await song.api.order(card, first.id) : null;
        return { listed, order };
      });
      expect(booked.listed.body.availability).toMatchObject({ ok: false, reason: 'fully_booked' });
      if (booked.order) {
        expect(booked.order.status).toBe(503);
        expect(booked.order.body.code).toBe('fully_booked');
      }
      // Writing lyrics is still open.
      const again = await song.api.rewrite(card, first.id, 'simpler');
      expect(again.status).toBe(200);
    });
  });
});

test.describe('songs API: checkout contract', () => {
  test('keyless, the order route answers 503 testMode so the studio falls back to the test purchase', async ({ song }) => {
    test.skip(RAZORPAY_ENABLED, 'Keyed run: the order route reaches Razorpay, covered below.');
    const card = await song.card();
    const first = await song.draft(card);
    const res = await song.api.order(card, first.id);
    expect(res.status).toBe(503);
    expect(res.body.testMode).toBe(true);
  });

  test('with test keys, a song order is refused before Razorpay is called unless the owner has a finished draft', async ({ song }) => {
    test.skip(!RAZORPAY_ENABLED, 'Needs Razorpay test keys: keyless, the order route answers 503 testMode before it reads the body.');
    const card = await song.card();
    const other = await song.card();
    const first = await song.draft(card);

    const notReady = await song.api.order(card, first.id);
    expect(notReady.status).toBe(400);
    expect(notReady.body.code).toBe('song_not_ready');
    const stranger = await song.api.order(card, first.id, {}, { token: other.editToken });
    expect(stranger.status).toBe(403);
    expect(stranger.body.code).toBe('not_owner');
    const missing = await song.api.order(card, FAKE_ID);
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('not_found');
  });
});

test.describe('songs API: the signed Razorpay webhook', () => {
  test.skip(!webhookSecret(), 'QA starts the server without RAZORPAY_WEBHOOK_SECRET (the route then answers "unconfigured"). Add it to serverEnv() in qa/env.js and export WEBHOOK_SECRET to run these.');

  test('a captured payment starts the take once; a full refund takes the song off the card', async ({ song, db, request }) => {
    const card = await song.card();
    const { api } = song;
    const first = await song.draft(card);
    await song.consent(card, first.id);

    const suffix = Date.now().toString(36);
    const orderId = `order_qa_song_${suffix}`;
    const paymentId = `pay_qa_song_${suffix}`;
    const price = priceOf('song', 'IN');
    await db.premiumOrder.create({
      data: { orderId, provider: 'razorpay', amount: price.minor, currency: price.currency, status: 'created', tier: 'song', pageId: card.id, songId: first.id, receiptSentAt: new Date() },
    });

    const payment = { id: paymentId, order_id: orderId, amount: price.minor, currency: price.currency, notes: { product: 'birthday-song', pageId: card.id, songId: first.id } };
    const captured = { event: 'payment.captured', payload: { payment: { entity: payment } } };

    // A wrong signature never reaches the database.
    const raw = JSON.stringify(captured);
    const forged = await request.fetch('/api/premium/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'f'.repeat(64) }, data: raw, failOnStatusCode: false });
    expect(forged.status()).toBe(401);
    expect((await db.song.findUnique({ where: { id: first.id } })).status).toBe('draft');

    const ok = await postWebhook(request, captured);
    expect(ok.status).toBe(200);
    const view = await pollSong(api, card, first.id, (s) => s.paid && s.takes.length === 1);
    expect(view.takes[0].n).toBe(1);
    const replay = await postWebhook(request, captured);
    expect(replay.status).toBe(200);
    expect(await db.songTake.count({ where: { songId: first.id } })).toBe(1);
    expect(await db.premiumOrder.count({ where: { songId: first.id } })).toBe(1);
    const order = await db.premiumOrder.findUnique({ where: { orderId } });
    expect(order).toMatchObject({ status: 'paid', paymentId });

    await song.untilReady(card, first, 1);

    const refund = await postWebhook(request, {
      event: 'refund.processed',
      payload: { refund: { entity: { id: `rfnd_qa_${suffix}`, payment_id: paymentId, amount: price.minor } }, payment: { entity: { ...payment, amount_refunded: price.minor, refund_status: 'full' } } },
    });
    expect(refund.status).toBe(200);
    expect(refund.headers['x-bgen-purge-card']).toBe(card.id);
    const row = await db.song.findUnique({ where: { id: first.id } });
    expect(row).toMatchObject({ status: 'refunded', brief: null, lyrics: null });
    expect((await db.premiumOrder.findUnique({ where: { orderId } })).status).toBe('refunded');
    expect((await db.birthdayPage.findUnique({ where: { id: card.id } })).songUrl).toBeNull();
  });
});

test.describe('songs pages', () => {
  test('the landing page is public; the studio is private to a well-formed card id and never indexed', async ({ request, song }) => {
    const landing = await request.get('/songs');
    expect(landing.status()).toBe(200);
    expect(await landing.text()).toContain('A birthday song with their name in it');

    const card = await song.card();
    const studio = await request.get(`/songs/studio/${card.id}`);
    expect(studio.status()).toBe(200);
    expect(await studio.text()).toMatch(/<meta name="robots" content="noindex/);
    expect(studio.headers()['cache-control'] || '').not.toContain('immutable');

    expect((await request.get('/songs/studio/abc')).status()).toBe(404);
  });
});
