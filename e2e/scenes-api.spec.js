const { test, expect } = require('../qa/fixtures/test');
const { testGrant } = require('../qa/helpers/api');
const { getCardApi, getCardHtml, patchCard } = require('../qa/helpers/cardflow');
const {
  LANE_URL,
  UNDATED_URL,
  laneEntries,
  puneBorn,
  buildExifJpeg,
  hasExif,
  uploadPhoto,
  getOwnerPhotos,
  putOwnerPhotos,
} = require('../qa/helpers/scenes');

/**
 * Scenes, server side: the memory lane's photo dates and captions, the night
 * sky's birth details, who may read them, and what the upload route keeps of a
 * photo. Written without a way to run it in the authoring session: if a
 * selector or message drifts, fix the test string, not the behaviour it checks.
 */

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
  'base64'
);

const BORN_COLUMNS = ['bornOn', 'bornTime', 'bornPlace', 'bornLat', 'bornLon', 'bornTz'];
const CAPTIONS = ['First snow', 'Grandma’s kitchen', 'Cricket on the roof', 'The long road home', 'Last day of school'];

/** Five photos with distinct URLs, each with a year and a caption (a free card shows three of them). */
function fiveCaptioned() {
  return CAPTIONS.map((caption, i) => ({ url: `${UNDATED_URL}?p=${i}`, year: 2010 + i, caption }));
}

function daysAgo(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function expectNoBorn(row) {
  for (const column of BORN_COLUMNS) expect(row[column], column).toBeNull();
}

test.describe('photo dates and captions', () => {
  test('creating a card stores years, months and captions in the order given @critical', async ({ cards }) => {
    const card = await cards.create({ photos: laneEntries() });
    const row = await cards.get(card.id);

    expect(row.photos.map((p) => [p.url, p.takenYear, p.takenMonth, p.caption])).toEqual([
      [LANE_URL[2014], 2014, 11, 'Kite day on the hill'],
      [LANE_URL[2019], 2019, 5, 'Our first trip, just us and the sea'],
      [LANE_URL[2009], 2009, null, 'The cake leaned. You called it perfect.'],
      [UNDATED_URL, null, null, null],
    ]);
    expect(row.photos.map((p) => p.order)).toEqual([0, 1, 2, 3]);
  });

  test('a bad year, a month without a year or a long caption is cleaned, never an error', async ({ cards }) => {
    const card = await cards.create({
      photos: [
        { url: LANE_URL[2009], year: 1850, month: 4, caption: 'old' },
        { url: LANE_URL[2014], month: 5 },
        { url: LANE_URL[2019], year: 2016, month: 13, caption: 'x'.repeat(120) },
        { url: UNDATED_URL, year: 2016, caption: '<b>hi</b>\nline two' },
        'javascript:alert(1)',
        { url: 'ftp://example.com/a.jpg', year: 2000 },
        42,
      ],
    });
    const row = await cards.get(card.id);

    expect(row.photos).toHaveLength(4);
    expect([row.photos[0].takenYear, row.photos[0].takenMonth, row.photos[0].caption]).toEqual([null, null, 'old']);
    expect([row.photos[1].takenYear, row.photos[1].takenMonth, row.photos[1].caption]).toEqual([null, null, null]);
    expect([row.photos[2].takenYear, row.photos[2].takenMonth]).toEqual([2016, null]);
    expect(row.photos[2].caption).toHaveLength(80);
    // Plain text: markup stays as the words it is, and a newline becomes a space.
    expect([row.photos[3].takenYear, row.photos[3].caption]).toEqual([2016, '<b>hi</b> line two']);
  });

  test('a PATCH with bare URLs keeps years and captions; an object replaces them @critical', async ({ request, cards, ip }) => {
    const card = await cards.create({ photos: laneEntries() });
    const before = await cards.get(card.id);
    const byUrl = (row) => Object.fromEntries(row.photos.map((p) => [p.url, [p.takenYear, p.takenMonth, p.caption]]));
    const original = byUrl(before);

    // The edit-gallery PATCH of every client from before the lane: URLs only, new order.
    const reversed = [...before.photos].reverse().map((p) => p.url);
    const bare = await patchCard(request, ip, card.id, card.editToken, { photos: reversed });
    expect(bare.status()).toBe(200);
    const afterBare = await cards.get(card.id);
    expect(afterBare.photos.map((p) => p.url)).toEqual(reversed);
    expect(byUrl(afterBare)).toEqual(original);

    // An object with any of the three keys is the whole truth: no caption sent, no caption kept.
    const object = await patchCard(request, ip, card.id, card.editToken, { photos: [{ url: LANE_URL[2009], year: 2010 }] });
    expect(object.status()).toBe(200);
    const afterObject = await cards.get(card.id);
    expect(afterObject.photos.map((p) => [p.takenYear, p.takenMonth, p.caption])).toEqual([[2010, null, null]]);

    // An object with none of the keys is a bare URL again: it keeps the 2010 it has.
    const none = await patchCard(request, ip, card.id, card.editToken, { photos: [{ url: LANE_URL[2009] }] });
    expect(none.status()).toBe(200);
    const afterNone = await cards.get(card.id);
    expect(afterNone.photos.map((p) => p.takenYear)).toEqual([2010]);
  });
});

test.describe('the owner photos route', () => {
  test('GET and PUT are the owner\'s: 403 without the edit token, 404 for no card @critical', async ({ request, cards, ip }) => {
    const card = await cards.create({ photos: laneEntries() });

    for (const call of [
      (token) => getOwnerPhotos(request, ip, card.id, token),
      (token) => putOwnerPhotos(request, ip, card.id, token, { items: [{ id: 'x', year: 2000 }] }),
    ]) {
      const none = await call(undefined);
      expect(none.status()).toBe(403);
      expect((await none.json()).error).toBe('Only the card owner can change the photos.');
      const wrong = await call('0'.repeat(48));
      expect(wrong.status()).toBe(403);
      expect((await wrong.json()).success).toBe(false);
    }

    const missing = await getOwnerPhotos(request, ip, 'zzzzzzzzzz', card.editToken);
    expect(missing.status()).toBe(404);

    const ok = await getOwnerPhotos(request, ip, card.id, card.editToken);
    expect(ok.status()).toBe(200);
    // Per-owner data: nothing may store it, and it never carries the secret.
    expect(ok.headers()['cache-control']).toMatch(/private/);
    expect(ok.headers()['cache-control']).toMatch(/no-store/);
    expect(ok.headers().vary || '').toMatch(/x-edit-token/i);
    expect(JSON.stringify(await ok.json())).not.toContain(card.editToken);
  });

  test('the owner lists all five photos of a free card; everyone else gets three and no captions @critical', async ({ request, cards, ip }) => {
    const card = await cards.create({ photos: fiveCaptioned() });

    const owner = await (await getOwnerPhotos(request, ip, card.id, card.editToken)).json();
    expect(owner.success).toBe(true);
    expect(owner.photos).toHaveLength(5);
    expect(owner.photos.map((p) => p.order)).toEqual([0, 1, 2, 3, 4]);
    expect(owner.photos.map((p) => p.caption)).toEqual(CAPTIONS);
    expect(owner.photos.map((p) => p.year)).toEqual([2010, 2011, 2012, 2013, 2014]);
    expect(Object.keys(owner.photos[0]).sort()).toEqual(['caption', 'id', 'month', 'order', 'url', 'year']);
    expect(owner.photos[0].month).toBeNull();

    const guest = await getCardApi(request, card.id);
    expect(guest.photos).toHaveLength(3);
    expect(guest.lockedCount).toBe(2);
    for (const photo of guest.photos) {
      expect(Object.keys(photo).sort()).toEqual(['id', 'url']);
    }
    for (const caption of CAPTIONS) expect(JSON.stringify(guest)).not.toContain(caption);

    // The owner's own card API carries them, for the three it shows.
    const asOwner = await getCardApi(request, card.id, card.editToken);
    expect(asOwner.photos).toHaveLength(3);
    expect(asOwner.photos.map((p) => p.caption)).toEqual(CAPTIONS.slice(0, 3));
  });

  test('PUT validates every item and the order, and a failure changes nothing @critical', async ({ request, cards, ip }) => {
    const card = await cards.create({ photos: laneEntries() });
    const other = await cards.create({ photos: [UNDATED_URL] });
    const ids = (await cards.get(card.id)).photos.map((p) => p.id);
    const foreign = (await cards.get(other.id)).photos[0].id;
    const nextYear = new Date().getFullYear() + 1;

    const put = (data) => putOwnerPhotos(request, ip, card.id, card.editToken, data);
    const bad = async (data, message) => {
      const res = await put(data);
      expect(res.status(), JSON.stringify(data)).toBe(400);
      const body = await res.json();
      expect(body.success).toBe(false);
      if (message) expect(body.error).toBe(message);
    };

    await bad({}, 'Nothing to save.');
    await bad({ items: [] }, 'Nothing to save.');
    await bad({ items: 'x' });
    await bad('[1,2]', 'Invalid request');
    await bad({ items: [{ id: ids[0], year: 1899 }] }, 'Enter a year from 1900 to this year.');
    await bad({ items: [{ id: ids[0], year: nextYear }] }, 'Enter a year from 1900 to this year.');
    await bad({ items: [{ id: ids[0], year: 'abc' }] }, 'Enter a year from 1900 to this year.');
    await bad({ items: [{ id: ids[0], year: 2010, month: 13 }] }, 'The month must be 1 to 12.');
    await bad({ items: [{ id: ids[0], caption: 42 }] }, 'A caption must be text.');
    await bad({ items: [{ id: foreign, year: 2010 }] }, 'Those photos are not all on this card.');
    await bad({ items: [{ id: ids[0], year: 2010 }, { id: ids[0], year: 2011 }] }, 'Those photos are not all on this card.');
    await bad({ items: Array.from({ length: 13 }, () => ({ id: ids[0] })) }, 'Send up to 12 photos at a time.');
    const everyone = 'The order must list every photo on the card once.';
    await bad({ order: ids.slice(1) }, everyone);
    await bad({ order: [ids[0], ids[0], ids[1], ids[2]] }, everyone);
    await bad({ order: [...ids.slice(0, 3), foreign] }, everyone);
    await bad({ order: [...ids, ids[0]] }, everyone);

    // Not one of those wrote anything.
    const row = await cards.get(card.id);
    expect(row.photos.map((p) => p.id)).toEqual(ids);
    expect(row.photos.map((p) => p.takenYear)).toEqual([2014, 2019, 2009, null]);
  });

  test('PUT saves dates, captions and order in one go, and asks for the card\'s cache to be purged @critical', async ({ request, cards, ip }) => {
    const card = await cards.create({ photos: laneEntries() });
    const ids = (await cards.get(card.id)).photos.map((p) => p.id);

    const res = await putOwnerPhotos(request, ip, card.id, card.editToken, {
      items: [
        { id: ids[3], year: 2021, month: 8, caption: 'Back\nhome   again' },
        { id: ids[0], year: null, month: null, caption: null },
        { id: ids[1], month: 5, caption: 'x'.repeat(100) },
        { id: ids[2], year: 2009, month: 6 },
      ],
      order: [ids[3], ids[2], ids[1], ids[0]],
    });
    expect(res.status()).toBe(200);
    expect(res.headers()['x-bgen-purge-card']).toBe(card.id);
    expect(res.headers()['cache-control']).toMatch(/no-store/);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.photos.map((p) => p.id)).toEqual([ids[3], ids[2], ids[1], ids[0]]);
    expect(body.photos.map((p) => p.order)).toEqual([0, 1, 2, 3]);
    // A month with no year is ignored; an item replaces the photo's date and caption whole.
    expect(body.photos.map((p) => [p.year, p.month])).toEqual([[2021, 8], [2009, 6], [null, null], [null, null]]);
    expect(body.photos[0].caption).toBe('Back home again');
    expect(body.photos[1].caption).toBeNull();
    expect(body.photos[2].caption).toHaveLength(80);
    expect(body.photos[3].caption).toBeNull();

    // The same list comes back from GET and from the database.
    const listed = await (await getOwnerPhotos(request, ip, card.id, card.editToken)).json();
    expect(listed.photos).toEqual(body.photos);
    const row = await cards.get(card.id);
    expect(row.photos.map((p) => p.id)).toEqual([ids[3], ids[2], ids[1], ids[0]]);
    expect(row.photos[0].takenYear).toBe(2021);

    // Order alone is a valid save.
    const reorder = await putOwnerPhotos(request, ip, card.id, card.editToken, { order: [...ids] });
    expect(reorder.status()).toBe(200);
    expect((await reorder.json()).photos.map((p) => p.id)).toEqual(ids);
  });
});

test.describe('who can see captions, years and birth details', () => {
  test('a free card\'s API and page carry no captions, years or birth details @critical', async ({ request, cards }) => {
    const card = await cards.create({ photos: fiveCaptioned(), born: puneBorn() });

    const guest = await getCardApi(request, card.id);
    expect(guest.page.born).toBeNull();
    // A yes or no for the owner's own UI, never the details.
    expect(guest.page.saved.born).toBe(true);
    for (const photo of guest.photos) expect(Object.keys(photo).sort()).toEqual(['id', 'url']);
    const json = JSON.stringify(guest);
    for (const secret of [...CAPTIONS, 'Pune', '21:40', '2001-03-14']) expect(json).not.toContain(secret);

    const html = await getCardHtml(request, card.id);
    for (const secret of [...CAPTIONS, 'Pune', '2001-03-14']) expect(html).not.toContain(secret);
    expect(html).not.toMatch(/bornOn|bornPlace|bornLat|bornLon|bornTz/);

    // The owner sees what they saved, even before paying.
    const owner = await getCardApi(request, card.id, card.editToken);
    expect(owner.owner.born).toMatchObject({ on: '2001-03-14', time: '21:40', tz: 'Asia/Kolkata', place: { name: 'Pune' } });
    expect(owner.page.born).toBeNull();
  });

  test('VIP plays the lane for everyone, but the night sky is Premiere\'s @critical', async ({ request, cards }) => {
    const card = await cards.create({ photos: laneEntries(), born: puneBorn() });
    await testGrant(request, cards.ip, card.id, 'card_vip');

    const guest = await getCardApi(request, card.id);
    expect(guest.page.born).toBeNull();
    expect(JSON.stringify(guest)).not.toContain('Pune');
    expect(guest.photos.map((p) => [p.year, p.caption])).toEqual([
      [2014, 'Kite day on the hill'],
      [2019, 'Our first trip, just us and the sea'],
      [2009, 'The cake leaned. You called it perfect.'],
      [undefined, undefined],
    ]);
    expect(guest.photos[0].month).toBe(11);
    expect(guest.photos[3]).not.toHaveProperty('year');
  });

  test('Premiere sends the birth details to everyone once the card is open', async ({ request, cards }) => {
    const card = await cards.create({ born: puneBorn() });
    await testGrant(request, cards.ip, card.id, 'card_premiere');

    const guest = await getCardApi(request, card.id);
    expect(guest.page.sealed).toBe(false);
    expect(guest.page.born).toEqual({
      on: '2001-03-14',
      time: '21:40',
      tz: 'Asia/Kolkata',
      place: { name: 'Pune', lat: 18.5, lon: 73.9 },
    });
  });

  test('a sealed Premiere card withholds captions, photos and birth details from all but its owner @critical', async ({ request, cards }) => {
    const revealAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    const card = await cards.create({ photos: fiveCaptioned(), born: puneBorn(), revealAt });
    await testGrant(request, cards.ip, card.id, 'card_premiere');

    const guest = await getCardApi(request, card.id);
    expect(guest.page.sealed).toBe(true);
    expect(guest.page.born).toBeNull();
    expect(guest.photos).toEqual([]);
    expect(guest.page.message).toBe('');
    for (const secret of [...CAPTIONS, 'Pune']) expect(JSON.stringify(guest)).not.toContain(secret);

    const html = await getCardHtml(request, card.id);
    for (const secret of [...CAPTIONS, 'Pune', card.payload.message]) expect(html).not.toContain(secret);

    // Only the edit token sees inside.
    const owner = await getCardApi(request, card.id, card.editToken);
    expect(owner.page.sealed).toBe(false);
    expect(owner.page.born.place.name).toBe('Pune');
    expect(owner.photos.map((p) => p.caption)).toEqual(CAPTIONS);
  });
});

test.describe('birth details', () => {
  test('creating a card stores the six columns; a bad extra never fails the card', async ({ cards }) => {
    const card = await cards.create({ born: puneBorn() });
    const row = await cards.get(card.id);
    expect(row.bornOn.toISOString()).toBe('2001-03-14T00:00:00.000Z');
    expect(row.bornTime).toBe('21:40');
    expect(row.bornPlace).toBe('Pune');
    expect(row.bornLat).toBeCloseTo(18.5, 5);
    expect(row.bornLon).toBeCloseTo(73.9, 5);
    expect(row.bornTz).toBe('Asia/Kolkata');

    // An unknown city or a date that is not one: the card is made, without birth details.
    const unknownCity = await cards.create({ born: puneBorn({ placeId: 'g999999999' }) });
    expectNoBorn(await cards.get(unknownCity.id));
    const badDate = await cards.create({ born: { on: '2001-02-30' } });
    expectNoBorn(await cards.get(badDate.id));
    const noBirth = await cards.create();
    expectNoBorn(await cards.get(noBirth.id));
  });

  test('an edit refuses what is not a city, a date or a time, and says why @critical', async ({ request, cards, ip }) => {
    const card = await cards.create({ born: puneBorn() });
    const patch = (born) => patchCard(request, ip, card.id, card.editToken, { born });
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const cases = [
      [puneBorn({ placeId: 'g999999999' }), 'Pick a city from the list.'],
      [puneBorn({ placeId: 'Pune' }), 'Pick a city from the list.'],
      [{ on: '2001-02-30' }, 'Enter a real birth date.'],
      [{ on: '1899-12-31' }, 'The birth date must be between 1900 and today.'],
      [{ on: tomorrow }, 'The birth date must be between 1900 and today.'],
      [{ on: '2001-03-14', time: '25:00' }, 'Enter the time as hours and minutes, like 21:40.'],
      ['2001-03-14', 'Add the birth date.'],
    ];
    for (const [born, message] of cases) {
      const res = await patch(born);
      expect(res.status(), JSON.stringify(born)).toBe(400);
      expect((await res.json()).error).toBe(message);
    }

    // None of them touched the saved details.
    const row = await cards.get(card.id);
    expect(row.bornOn.toISOString()).toBe('2001-03-14T00:00:00.000Z');
    expect(row.bornPlace).toBe('Pune');

    // The edit token is still the gate.
    const noToken = await request.patch(`/api/birthday/${card.id}`, { headers: { 'x-forwarded-for': ip }, data: { born: null } });
    expect(noToken.status()).toBe(403);
    expect((await cards.get(card.id)).bornPlace).toBe('Pune');
  });

  test('an edit keeps the saved city when none is named, removes it with null, and clears everything with born: null @critical', async ({ request, cards, ip }) => {
    const card = await cards.create({ born: puneBorn() });
    const patch = (data) => patchCard(request, ip, card.id, card.editToken, data);

    // A PATCH that is about something else leaves the birth details alone.
    expect((await patch({ message: 'A different note' })).status()).toBe(200);
    expect((await cards.get(card.id)).bornPlace).toBe('Pune');

    // A new date and no placeId: the city stays, the time is the one sent (none).
    const moved = await patch({ born: { on: '2001-03-15' } });
    expect(moved.status()).toBe(200);
    const movedBody = await moved.json();
    expect(movedBody.page.born).toEqual({ on: '2001-03-15', time: null, tz: 'Asia/Kolkata', place: { name: 'Pune', lat: 18.5, lon: 73.9 } });
    expect(movedBody.page.saved.born).toBe(true);
    const kept = await cards.get(card.id);
    expect([kept.bornOn.toISOString(), kept.bornTime, kept.bornPlace]).toEqual(['2001-03-15T00:00:00.000Z', null, 'Pune']);

    // placeId null: the city goes, the date stays, the zone falls back to the creator's.
    const noCity = await patch({ born: { on: '2001-03-15', time: '06:30', placeId: null, tz: 'Europe/London' } });
    expect(noCity.status()).toBe(200);
    const noCityRow = await cards.get(card.id);
    expect([noCityRow.bornPlace, noCityRow.bornLat, noCityRow.bornLon, noCityRow.bornTime, noCityRow.bornTz]).toEqual([null, null, null, '06:30', 'Europe/London']);

    // born: null removes all six and the response says so.
    const cleared = await patch({ born: null });
    expect(cleared.status()).toBe(200);
    const clearedBody = await cleared.json();
    expect(clearedBody.page.born).toBeNull();
    expect(clearedBody.page.saved.born).toBe(false);
    expectNoBorn(await cards.get(card.id));
  });
});

test.describe('the cleanup cron and birth details', () => {
  test('an expired free card loses its birth details; a paid card and a card with a reminder keep theirs @critical', async ({ request, cards, db, ip }) => {
    const free = await cards.create({ born: puneBorn() });
    const paid = await cards.create({ born: puneBorn() });
    const reminded = await cards.create({ born: puneBorn(), remindNextYear: true, reminderEmail: `qa-${ip.replace(/\./g, '-')}@example.com` });
    await testGrant(request, ip, paid.id, 'card_premiere');

    // A week and a day old, and the birthday long past: the free-card clock has run out.
    for (const card of [free, paid, reminded]) {
      await db.birthdayPage.update({ where: { id: card.id }, data: { createdAt: daysAgo(8), birthdayDate: daysAgo(8) } });
    }

    const res = await request.get('/api/cron/cleanup');
    expect(res.status()).toBe(200);
    expect((await res.json()).success).toBe(true);

    expectNoBorn(await cards.get(free.id));
    const keptPaid = await cards.get(paid.id);
    expect(keptPaid.bornPlace).toBe('Pune');
    expect(keptPaid.bornOn.toISOString()).toBe('2001-03-14T00:00:00.000Z');
    const keptReminded = await cards.get(reminded.id);
    expect(keptReminded.bornPlace).toBe('Pune');
    expect(keptReminded.reminderEmail).toBeTruthy();
  });
});

test.describe('photo uploads', () => {
  test('a stored key is a timestamp and a random id: the file name never reaches the URL @critical', async ({ request, ip }) => {
    const photo = await uploadPhoto(request, ip, {
      name: 'Aarav birthday secret holiday.JPG',
      buffer: buildExifJpeg(),
    });
    const key = new URL(photo.url).searchParams.get('key');
    expect(key).toMatch(/^photos\/\d{13}-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/);
    for (const word of ['Aarav', 'secret', 'holiday', 'JPG']) expect(photo.url).not.toContain(word);

    // The extension follows the bytes, not the name or the type the browser claimed.
    const png = await uploadPhoto(request, ip, { name: 'looks-like.jpg', mimeType: 'image/jpeg', buffer: PNG });
    expect(new URL(png.url).searchParams.get('key')).toMatch(/\.png$/);
  });

  test('a GPS-tagged JPEG loses its Exif segment, and its pixels are untouched @critical', async ({ request, ip }) => {
    const original = buildExifJpeg();
    expect(hasExif(original)).toBe(true);

    const photo = await uploadPhoto(request, ip, { name: 'IMG_0001.jpg', buffer: original });
    const stored = await request.get(photo.url);
    expect(stored.status()).toBe(200);
    expect(stored.headers()['content-type']).toMatch(/image\/jpeg/);
    const bytes = await stored.body();

    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);
    expect([bytes[bytes.length - 2], bytes[bytes.length - 1]]).toEqual([0xff, 0xd9]);
    expect(hasExif(bytes)).toBe(false);
    expect(bytes.indexOf(Buffer.from('Exif'))).toBe(-1);
    expect(bytes.length).toBeLessThan(original.length);
    // The compressed image itself is byte for byte what was uploaded.
    const scan = (buffer) => buffer.subarray(buffer.indexOf(Buffer.from([0xff, 0xda])));
    expect(scan(bytes).equals(scan(original))).toBe(true);
  });

  test('a PNG is stored as it came', async ({ request, ip }) => {
    const photo = await uploadPhoto(request, ip, { name: 'dot.png', mimeType: 'image/png', buffer: PNG });
    const stored = await request.get(photo.url);
    expect(stored.status()).toBe(200);
    expect(stored.headers()['content-type']).toMatch(/image\/png/);
    expect((await stored.body()).equals(PNG)).toBe(true);
  });
});
