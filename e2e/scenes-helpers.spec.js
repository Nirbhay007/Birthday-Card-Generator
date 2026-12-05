const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { parse } = require('exifr/dist/lite.umd.js');
const photoMeta = require('../src/lib/photoMeta.js');
const memoryLane = require('../src/lib/memoryLane.js');
const birthData = require('../src/lib/birthData.js');
const { dateFromFileName, DATE_SOURCE_LABEL, readPhotoDate } = require('../src/lib/photoDate.js');
const { stripJpegMetadata } = require('../src/lib/jpegStrip.js');
const { buildExifJpeg, jpegSegments, hasExif } = require('../qa/helpers/scenes.js');

/**
 * The scenes' pure helpers in plain Node: what a photo's year and caption
 * must look like to be stored, how the lane is cut from a card's photos, the
 * birth details that reach the database, and the JPEG the browser tests feed
 * the upload route. The browser and API sides are scenes-ui and scenes-api.
 */

const A = 'http://127.0.0.1:3100/a.jpg';
const B = 'http://127.0.0.1:3100/b.jpg';
const C = 'http://127.0.0.1:3100/c.jpg';

const PUNE = { id: 'g1259229', n: 'Pune', cc: 'IN', lat: 18.5204, lng: 73.8567, tz: 'Asia/Kolkata' };
const NEW_YORK = { id: 'g5128581', n: 'New York City', cc: 'US', lat: 40.7143, lng: -74.006, tz: 'America/New_York' };
const CATALOGUE = { [PUNE.id]: PUNE, [NEW_YORK.id]: NEW_YORK };
const findPlace = (id) => CATALOGUE[id] || null;

// 5 December 2026, noon in India.
const NOW = Date.parse('2026-12-05T06:30:00Z');

let r2Domain;
test.beforeAll(() => {
  // The photo host rule depends on this variable; these cases are about the dev rule.
  r2Domain = process.env.R2_PUBLIC_DOMAIN;
  delete process.env.R2_PUBLIC_DOMAIN;
});
test.afterAll(() => {
  if (r2Domain !== undefined) process.env.R2_PUBLIC_DOMAIN = r2Domain;
});

test.describe('photo years, months and captions (photoMeta)', () => {
  test('a year is a whole number from 1900 to this year in India', () => {
    expect(photoMeta.cleanPhotoYear(2016, NOW)).toBe(2016);
    expect(photoMeta.cleanPhotoYear('2016', NOW)).toBe(2016);
    expect(photoMeta.cleanPhotoYear(' 2016 ', NOW)).toBe(2016);
    expect(photoMeta.cleanPhotoYear(1900, NOW)).toBe(1900);
    expect(photoMeta.cleanPhotoYear(2026, NOW)).toBe(2026);
    for (const bad of [1899, 2027, 2016.5, '20161', 'abc', '', null, undefined, NaN, {}, [2016]]) {
      expect(photoMeta.cleanPhotoYear(bad, NOW)).toBeNull();
    }
  });

  test('the year changes at midnight in India, not in UTC', () => {
    const lateUtc = Date.parse('2026-12-31T20:00:00Z'); // 1:30 am on 1 January 2027 in India
    expect(photoMeta.cleanPhotoYear(2027, lateUtc)).toBe(2027);
    expect(photoMeta.cleanPhotoYear(2027, Date.parse('2026-12-31T10:00:00Z'))).toBeNull();
  });

  test('a month counts only with a year, from 1 to 12', () => {
    expect(photoMeta.cleanPhotoMonth(5, 2016)).toBe(5);
    expect(photoMeta.cleanPhotoMonth('7', 2000)).toBe(7);
    expect(photoMeta.cleanPhotoMonth(12, 2016)).toBe(12);
    for (const bad of [0, 13, 5.5, 'May', null, undefined]) expect(photoMeta.cleanPhotoMonth(bad, 2016)).toBeNull();
    expect(photoMeta.cleanPhotoMonth(5, null)).toBeNull();
    expect(photoMeta.cleanPhotoMonth(5, undefined)).toBeNull();
  });

  test('a caption is one line of plain text, 80 characters at most', () => {
    expect(photoMeta.CAPTION_MAX).toBe(80);
    expect(photoMeta.cleanCaption('  Kite day  ')).toBe('Kite day');
    expect(photoMeta.cleanCaption('First\nday\tof   school')).toBe('First day of school');
    expect(photoMeta.cleanCaption('Bell\u0007 rings\u0000 here')).toBe('Bell rings here');
    expect(photoMeta.cleanCaption('a'.repeat(81))).toHaveLength(80);
    expect(photoMeta.cleanCaption('a'.repeat(80))).toHaveLength(80);
    expect(photoMeta.cleanCaption('पहला दिन स्कूल का')).toBe('पहला दिन स्कूल का');
    for (const none of ['', '   ', '\n\t', null, undefined, 7, {}]) expect(photoMeta.cleanCaption(none)).toBeNull();
  });

  test('markup is kept as the words it is, never as HTML or a link', () => {
    // Stored as typed; the card renders text nodes only (see scenes-api for the page itself).
    expect(photoMeta.cleanCaption('<b>hi</b> https://example.com')).toBe('<b>hi</b> https://example.com');
  });

  test('photoMetaMap keeps what a bare URL must not lose', () => {
    const map = photoMeta.photoMetaMap([
      { url: A, takenYear: 2012, takenMonth: 3, caption: 'Hi' },
      { url: B },
      { takenYear: 2000 },
    ]);
    expect(map.get(A)).toEqual({ year: 2012, month: 3, caption: 'Hi' });
    expect(map.get(B)).toEqual({ year: null, month: null, caption: null });
    expect(map.size).toBe(2);
    expect(photoMeta.photoMetaMap(null).size).toBe(0);
  });
});

test.describe('cleanPhotoEntries: what a create or edit may store', () => {
  test('strings and objects become rows in order', () => {
    const rows = photoMeta.cleanPhotoEntries([A, { url: B, year: 2012, month: 3, caption: ' Hi \n there ' }], { now: NOW });
    expect(rows).toEqual([
      { url: A, year: null, month: null, caption: null },
      { url: B, year: 2012, month: 3, caption: 'Hi there' },
    ]);
  });

  test('an invalid URL is dropped; the rest keep their order', () => {
    const rows = photoMeta.cleanPhotoEntries(['javascript:alert(1)', A, 'ftp://x/y.jpg', 42, null, { url: 'not a url' }, { url: B }], { now: NOW });
    expect(rows.map((row) => row.url)).toEqual([A, B]);
    expect(photoMeta.cleanPhotoEntries('nope')).toEqual([]);
    expect(photoMeta.cleanPhotoEntries(null)).toEqual([]);
  });

  test('a bad year or a month without a year never fails the card: it is dropped', () => {
    const rows = photoMeta.cleanPhotoEntries([
      { url: A, year: 1850, month: 4, caption: 'old' },
      { url: B, month: 5 },
      { url: C, year: 2016, month: 13 },
    ], { now: NOW });
    expect(rows[0]).toEqual({ url: A, year: null, month: null, caption: 'old' });
    expect(rows[1]).toEqual({ url: B, year: null, month: null, caption: null });
    expect(rows[2]).toEqual({ url: C, year: 2016, month: null, caption: null });
  });

  test('a bare URL, or an object with none of the three keys, keeps what the card already has', () => {
    const carry = photoMeta.photoMetaMap([{ url: A, takenYear: 2012, takenMonth: 3, caption: 'Hi' }]);
    const rows = photoMeta.cleanPhotoEntries([A, { url: A }, B], { carry, now: NOW });
    expect(rows[0]).toEqual({ url: A, year: 2012, month: 3, caption: 'Hi' });
    expect(rows[1]).toEqual({ url: A, year: 2012, month: 3, caption: 'Hi' });
    expect(rows[2]).toEqual({ url: B, year: null, month: null, caption: null });
  });

  test('an object with any key is the whole truth: absent keys mean none', () => {
    const carry = photoMeta.photoMetaMap([{ url: A, takenYear: 2012, takenMonth: 3, caption: 'Hi' }]);
    const [year] = photoMeta.cleanPhotoEntries([{ url: A, year: 2013 }], { carry, now: NOW });
    expect(year).toEqual({ url: A, year: 2013, month: null, caption: null });
    const [cleared] = photoMeta.cleanPhotoEntries([{ url: A, year: null, caption: null }], { carry, now: NOW });
    expect(cleared).toEqual({ url: A, year: null, month: null, caption: null });
  });

  test('the most it keeps is 24, or the max it is given', () => {
    const many = Array.from({ length: 30 }, (_, i) => `http://127.0.0.1:3100/p${i}.jpg`);
    expect(photoMeta.cleanPhotoEntries(many)).toHaveLength(24);
    expect(photoMeta.cleanPhotoEntries(many, { max: 2 })).toHaveLength(2);
  });

  test('with a public photo host set, only that host counts, except photos the card already holds', () => {
    process.env.R2_PUBLIC_DOMAIN = 'https://cdn.example.com';
    try {
      const mine = 'https://cdn.example.com/photos/1700000000000-abc.jpg';
      const old = 'https://old.example.org/photos/legacy.jpg';
      const rows = photoMeta.cleanPhotoEntries([mine, old, 'https://cdn.example.com/voice/x.webm', A], { now: NOW });
      expect(rows.map((row) => row.url)).toEqual([mine]);
      const kept = photoMeta.cleanPhotoEntries([mine, old], { allow: new Set([old]), now: NOW });
      expect(kept.map((row) => row.url)).toEqual([mine, old]);
    } finally {
      delete process.env.R2_PUBLIC_DOMAIN;
    }
  });

  test('toPhotoRows turns entries into database rows, ordered by position', () => {
    const rows = photoMeta.toPhotoRows([
      { url: A, year: 2012, month: 3, caption: 'Hi' },
      { url: B, year: null, month: null, caption: null },
    ]);
    expect(rows).toEqual([
      { url: A, order: 0, takenYear: 2012, takenMonth: 3, caption: 'Hi' },
      { url: B, order: 1, takenYear: null, takenMonth: null, caption: null },
    ]);
  });
});

test.describe('the memory lane (memoryLane)', () => {
  const rows = [
    { id: 'p1', url: A, takenYear: 2014, takenMonth: 11, caption: 'Kite day' },
    { id: 'p2', url: B },
    { id: 'p3', url: C, takenYear: 2009, takenMonth: null, caption: '   ' },
  ];

  test('years and captions reach a browser only with the lane or for the owner', () => {
    expect(memoryLane.toClientPhotos(rows, { memoryLane: false })).toEqual([
      { id: 'p1', url: A },
      { id: 'p2', url: B },
      { id: 'p3', url: C },
    ]);
    const paid = memoryLane.toClientPhotos(rows, { memoryLane: true });
    expect(paid).toEqual([
      { id: 'p1', url: A, year: 2014, month: 11, caption: 'Kite day' },
      { id: 'p2', url: B },
      { id: 'p3', url: C, year: 2009 },
    ]);
    expect(memoryLane.toClientPhotos(rows, { memoryLane: false }, { owner: true })).toEqual(paid);
    expect(memoryLane.toClientPhotos(null, { memoryLane: true })).toEqual([]);
  });

  test('a month never travels without its year; client-shaped rows work too', () => {
    const out = memoryLane.toClientPhotos([{ id: 'x', url: A, takenMonth: 6 }, { id: 'y', url: B, year: 2010, month: 2, caption: 'Hi' }], { memoryLane: true });
    expect(out[0]).toEqual({ id: 'x', url: A });
    expect(out[1]).toEqual({ id: 'y', url: B, year: 2010, month: 2, caption: 'Hi' });
  });

  test('the lane plays with two dated photos, oldest first; the rest stay in the gallery', () => {
    const photos = [
      { id: 'a', url: A, year: 2014, month: 11 },
      { id: 'b', url: B },
      { id: 'c', url: C, year: 2009 },
      { id: 'd', url: A, year: 2014, month: 2 },
      { id: 'e', url: B, year: 2014 },
    ];
    const split = memoryLane.splitLanePhotos(photos, true);
    expect(split.on).toBe(true);
    // 2009; then 2014 with no month (before the months), then February, then November.
    expect(split.dated.map((p) => p.id)).toEqual(['c', 'e', 'd', 'a']);
    expect(split.rest.map((p) => p.id)).toEqual(['b']);
  });

  test('photos of one year keep the order the owner gave them', () => {
    const photos = [{ id: 'a', year: 2014 }, { id: 'b', year: 2014 }, { id: 'c', year: 2014 }];
    expect(memoryLane.splitLanePhotos(photos, true).dated.map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });

  test('one dated photo, no entitlement, or no photos: no lane, everything is the gallery', () => {
    const one = [{ id: 'a', url: A, year: 2014 }, { id: 'b', url: B }];
    expect(memoryLane.splitLanePhotos(one, true)).toEqual({ on: false, dated: [], rest: one });
    const two = [{ id: 'a', year: 2014 }, { id: 'b', year: 2016 }];
    expect(memoryLane.splitLanePhotos(two, false)).toEqual({ on: false, dated: [], rest: two });
    expect(memoryLane.splitLanePhotos([], true)).toEqual({ on: false, dated: [], rest: [] });
    expect(memoryLane.splitLanePhotos(null, true)).toEqual({ on: false, dated: [], rest: [] });
    expect(memoryLane.splitLanePhotos([null, { id: 'z' }], true).on).toBe(false);
  });

  test('saved edits are applied to the photos on screen, with the new order', () => {
    const photos = [
      { id: 'a', url: A, year: 2014, caption: 'old' },
      { id: 'b', url: B },
      { id: 'c', url: C },
    ];
    const merged = memoryLane.mergePhotoMeta(photos, [
      { id: 'a', year: null, month: null, caption: null },
      { id: 'b', year: 2010, month: 4, caption: 'New' },
      { id: 'zzz', year: 2000 },
    ]);
    expect(merged).toEqual([
      { id: 'a', url: A },
      { id: 'b', url: B, year: 2010, month: 4, caption: 'New' },
      { id: 'c', url: C },
    ]);
    const reordered = memoryLane.mergePhotoMeta(photos, [], ['c', 'a']);
    expect(reordered.map((p) => p.id)).toEqual(['c', 'a', 'b']);
    expect(memoryLane.mergePhotoMeta(photos, [{ id: 'b', month: 5 }]).find((p) => p.id === 'b')).toEqual({ id: 'b', url: B });
    expect(memoryLane.mergePhotoMeta(null, null)).toEqual([]);
  });

  test('the create form hands over bare URLs when there is nothing to say about a photo', () => {
    const out = memoryLane.toPhotoEntries([
      A,
      { url: B },
      { url: C, meta: { year: 2016, month: 5, caption: '  First trip  ' } },
      { url: A, year: 2012 },
      { url: B, meta: { year: 2012.5, caption: '   ' } },
      { url: '' },
      null,
      { notUrl: true },
    ]);
    expect(out).toEqual([
      A,
      B,
      { url: C, year: 2016, month: 5, caption: 'First trip' },
      { url: A, year: 2012 },
      B,
    ]);
  });
});

test.describe('birth details for the night sky (birthData)', () => {
  const clean = (input, extra) => birthData.cleanBorn(input, { findPlace, now: NOW, ...extra });

  test('a full birth becomes the six columns, coordinates rounded to 0.1 degree', () => {
    const { data, error } = clean({ on: '2001-03-14', time: '21:40', placeId: PUNE.id });
    expect(error).toBeUndefined();
    expect(data.bornOn.toISOString()).toBe('2001-03-14T00:00:00.000Z');
    expect(data).toMatchObject({ bornTime: '21:40', bornPlace: 'Pune', bornLat: 18.5, bornLon: 73.9, bornTz: 'Asia/Kolkata' });
  });

  test('null clears all six; the time and the place are optional', () => {
    expect(birthData.cleanBorn(null).data).toEqual({ bornOn: null, bornTime: null, bornPlace: null, bornLat: null, bornLon: null, bornTz: null });
    expect(birthData.CLEARED_BORN.bornOn).toBeNull();
    const bare = clean({ on: '2001-03-14' }).data;
    expect(bare).toMatchObject({ bornTime: null, bornPlace: null, bornLat: null, bornLon: null, bornTz: 'Asia/Kolkata' });
    expect(clean({ on: '2001-03-14', time: '' }).data.bornTime).toBeNull();
    expect(clean({ on: '2001-03-14', time: null, placeId: null }).data.bornPlace).toBeNull();
  });

  test('the date must be real, between 1900 and today in India', () => {
    expect(clean({ on: '2021-02-30' }).error).toBe('Enter a real birth date.');
    expect(clean({ on: '14/03/2001' }).error).toBe('Enter a real birth date.');
    expect(clean({}).error).toBe('Enter a real birth date.');
    expect(clean({ on: '1899-12-31' }).error).toBe('The birth date must be between 1900 and today.');
    expect(clean({ on: '1900-01-01' }).error).toBeUndefined();
    expect(clean({ on: '2026-12-05' }).error).toBeUndefined();
    expect(clean({ on: '2026-12-06' }).error).toBe('The birth date must be between 1900 and today.');
    expect(clean(undefined).error).toBe('Add the birth date.');
    expect(clean([]).error).toBe('Add the birth date.');
    expect(clean('2001-03-14').error).toBe('Add the birth date.');
  });

  test('the time is hours and minutes on a 24-hour clock', () => {
    for (const bad of ['25:00', '9:40', '21:60', '2140', 'late', 2140]) {
      expect(clean({ on: '2001-03-14', time: bad }).error).toBe('Enter the time as hours and minutes, like 21:40.');
    }
    expect(clean({ on: '2001-03-14', time: '00:00' }).data.bornTime).toBe('00:00');
    expect(clean({ on: '2001-03-14', time: '23:59' }).data.bornTime).toBe('23:59');
  });

  test('a place must come from the catalogue', () => {
    for (const bad of ['g0000000', 'Pune', 'g1259229;', 42, {}]) {
      expect(clean({ on: '2001-03-14', placeId: bad }).error).toBe('Pick a city from the list.');
    }
    expect(birthData.cleanBorn({ on: '2001-03-14', placeId: PUNE.id }).error).toBe('Pick a city from the list.');
  });

  test('leaving the place out keeps the saved one, null removes it', () => {
    const current = { bornPlace: 'Pune', bornLat: 18.5, bornLon: 73.9, bornTz: 'Asia/Kolkata' };
    const kept = clean({ on: '2001-03-15' }, { current }).data;
    expect(kept).toMatchObject({ bornPlace: 'Pune', bornLat: 18.5, bornLon: 73.9, bornTz: 'Asia/Kolkata' });
    expect(clean({ on: '2001-03-15', placeId: null }, { current }).data.bornPlace).toBeNull();
    expect(clean({ on: '2001-03-15' }).data.bornPlace).toBeNull();
  });

  test('the zone is the birthplace\'s, else the creator\'s browser zone, else India\'s', () => {
    expect(clean({ on: '1990-07-04', placeId: NEW_YORK.id, tz: 'Asia/Tokyo' }).data.bornTz).toBe('America/New_York');
    expect(clean({ on: '1990-07-04', tz: 'Europe/London' }).data.bornTz).toBe('Europe/London');
    expect(clean({ on: '1990-07-04', tz: 'Mars/Base' }).data.bornTz).toBe('Asia/Kolkata');
    expect(clean({ on: '1990-07-04', tz: 'not a zone' }).data.bornTz).toBe('Asia/Kolkata');
    expect(clean({ on: '1990-07-04' }).data.bornTz).toBe('Asia/Kolkata');
  });

  test('toClientBorn gives the scene what it needs, and nothing for a card without a birth', () => {
    const page = { bornOn: new Date('2001-03-14T00:00:00Z'), bornTime: '21:40', bornPlace: 'Pune', bornLat: 18.5, bornLon: 73.9, bornTz: 'Asia/Kolkata' };
    expect(birthData.toClientBorn(page)).toEqual({ on: '2001-03-14', time: '21:40', tz: 'Asia/Kolkata', place: { name: 'Pune', lat: 18.5, lon: 73.9 } });
    expect(birthData.toClientBorn({ ...page, bornPlace: null })).toMatchObject({ place: null });
    expect(birthData.toClientBorn({ ...page, bornLat: null })).toMatchObject({ place: null });
    expect(birthData.toClientBorn({ ...page, bornTime: '25:99' })).toMatchObject({ time: null });
    expect(birthData.toClientBorn({ ...page, bornTz: 'Mars/Base' })).toMatchObject({ tz: 'Asia/Kolkata' });
    expect(birthData.toClientBorn({ bornOn: null })).toBeNull();
    expect(birthData.toClientBorn(null)).toBeNull();
    expect(birthData.toClientBorn({ bornOn: 'garbage' })).toBeNull();
  });

  test('a restored draft is checked field by field', () => {
    expect(birthData.cleanBornDraft(null)).toBeNull();
    expect(birthData.cleanBornDraft('x')).toBeNull();
    expect(birthData.cleanBornDraft({ on: '2099-01-01' }, { now: NOW })).toBeNull();
    expect(birthData.cleanBornDraft({ on: '2021-02-30' }, { now: NOW })).toBeNull();
    const draft = birthData.cleanBornDraft({
      on: '2001-03-14',
      time: '21:40',
      tz: 'Asia/Kolkata',
      place: { name: 'Pune', lat: 18.5, lon: 73.9, id: 'g1259229' },
    }, { now: NOW });
    expect(draft).toEqual({ on: '2001-03-14', time: '21:40', tz: 'Asia/Kolkata', place: { name: 'Pune', lat: 18.5, lon: 73.9, id: 'g1259229' } });
    const odd = birthData.cleanBornDraft({ on: '2001-03-14', time: 'late', tz: 'Mars/Base', place: { name: 'Pune', lat: 95, lon: 0, id: 'x' } }, { now: NOW });
    expect(odd).toEqual({ on: '2001-03-14', time: null, tz: null, place: null });
    const noId = birthData.cleanBornDraft({ on: '2001-03-14', place: { name: 'Pune', lat: 18.5, lon: 73.9, id: 'saved' } }, { now: NOW });
    expect(noId.place).toEqual({ name: 'Pune', lat: 18.5, lon: 73.9 });
  });

  test('the wire form leaves an unchanged saved city out and sends null for a removed one', () => {
    expect(birthData.toBornPayload(null)).toBeNull();
    expect(birthData.toBornPayload({ on: '' })).toBeNull();
    expect(birthData.toBornPayload({ on: '2001-03-14', time: '', place: null })).toEqual({ on: '2001-03-14', time: null, placeId: null });
    expect(birthData.toBornPayload({ on: '2001-03-14', time: '21:40', tz: 'Asia/Kolkata', place: { name: 'Pune', lat: 18.5, lon: 73.9 } }))
      .toEqual({ on: '2001-03-14', time: '21:40', tz: 'Asia/Kolkata' });
    expect(birthData.toBornPayload({ on: '2001-03-14', place: { name: 'Pune', lat: 18.5, lon: 73.9, id: 'g1259229' } }))
      .toEqual({ on: '2001-03-14', time: null, placeId: 'g1259229' });
  });

  test('today in India is a day ahead of UTC late in the evening', () => {
    expect(birthData.todayIst(Date.parse('2026-12-05T10:00:00Z'))).toBe('2026-12-05');
    expect(birthData.todayIst(Date.parse('2026-12-05T20:00:00Z'))).toBe('2026-12-06');
    expect(birthData.isRealDate('2024-02-29')).toBe(true);
    expect(birthData.isRealDate('2023-02-29')).toBe(false);
  });
});

test.describe('a year from a photo\'s file name (photoDate)', () => {
  const NAME_NOW = Date.parse('2026-12-05T00:00:00Z');

  test('dates in camera and chat file names', () => {
    expect(dateFromFileName('IMG-20160812-WA0003.jpg', NAME_NOW)).toEqual({ year: 2016, month: 8 });
    expect(dateFromFileName('PXL_20230415_101530123.jpg', NAME_NOW)).toEqual({ year: 2023, month: 4 });
    expect(dateFromFileName('Screenshot_2019-02-03-10-11-12.png', NAME_NOW)).toEqual({ year: 2019, month: 2 });
    expect(dateFromFileName('20120101_090000.jpg', NAME_NOW)).toEqual({ year: 2012, month: 1 });
  });

  test('numbers that are not dates, and dates that cannot be, give nothing', () => {
    for (const name of ['IMG_1234.jpg', '12345678.jpg', 'photo-2016.jpg', '20161301.jpg', '20990101.jpg', '2016081234567.jpg', '', null, undefined, 42]) {
      expect(dateFromFileName(name, NAME_NOW)).toBeNull();
    }
  });

  test('says where a year came from, and reads nothing from nothing', async () => {
    expect(DATE_SOURCE_LABEL).toEqual({ exif: 'from photo', name: 'from file name' });
    expect(await readPhotoDate(null)).toBeNull();
  });
});

test.describe('the JPEG the browser tests use (buildExifJpeg) and the strip that removes its metadata', () => {
  const sample = fs.readFileSync(path.join(__dirname, '..', 'public', 'sample-memory.jpg'));
  const tags = { exif: ['DateTimeOriginal', 'CreateDate'], ifd0: false, gps: false };

  test('it is a camera photo: a 2016 date and a GPS fix in Pune, and it is still a JPEG', async () => {
    const photo = buildExifJpeg();
    expect([photo[0], photo[1]]).toEqual([0xff, 0xd8]);
    expect([photo[photo.length - 2], photo[photo.length - 1]]).toEqual([0xff, 0xd9]);
    expect(hasExif(photo)).toBe(true);
    expect(hasExif(sample)).toBe(false);
    // The same options the app uses to read a date (src/lib/photoDate.js).
    const read = await parse(photo, tags);
    expect(read.DateTimeOriginal.getFullYear()).toBe(2016);
    expect(read.DateTimeOriginal.getMonth() + 1).toBe(5);
    const gps = await parse(photo, { gps: true });
    expect(gps.latitude).toBeCloseTo(18.52, 2);
    expect(gps.longitude).toBeCloseTo(73.86, 2);
    expect(photo.length).toBeGreaterThan(sample.length);
  });

  test('another date, and no GPS when asked', async () => {
    const photo = buildExifJpeg({ year: 2011, month: 12, day: 3, gps: false });
    expect((await parse(photo, tags)).DateTimeOriginal.getFullYear()).toBe(2011);
    const gps = await parse(photo, { gps: true });
    expect(gps.latitude).toBeUndefined();
  });

  test('stripping removes the Exif block and the GPS fix and leaves the pixels alone', async () => {
    const photo = buildExifJpeg();
    const clean = Buffer.from(stripJpegMetadata(photo));
    expect(hasExif(clean)).toBe(false);
    expect(await parse(clean, { gps: true })).toBeUndefined();
    expect(clean.indexOf(Buffer.from('Exif'))).toBe(-1);
    expect(clean.length).toBeLessThan(photo.length);
    expect(jpegSegments(clean).some((segment) => segment.label.startsWith('JFIF'))).toBe(true);
    // The compressed image is byte for byte the same as the original's.
    const scan = (bytes) => bytes.subarray(bytes.indexOf(Buffer.from([0xff, 0xda])));
    expect(scan(clean).equals(scan(sample))).toBe(true);
  });

  test('every metadata segment goes, the colour profile stays, and so does nothing after the image', () => {
    const segment = (marker, payload) => {
      const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'latin1');
      const out = Buffer.alloc(4 + body.length);
      out[0] = 0xff;
      out[1] = marker;
      out.writeUInt16BE(body.length + 2, 2);
      body.copy(out, 4);
      return out;
    };
    const jfif = Buffer.from('4a46494600' + '0101' + '00' + '0001' + '0001' + '0000', 'hex');
    const sos = segment(0xda, Buffer.from('010100003f00', 'hex'));
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      segment(0xe0, jfif),
      segment(0xe1, 'Exif\0\0secret-gps'),
      segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0<xmp/>'),
      segment(0xfe, 'a comment'),
      segment(0xed, 'Photoshop 3.0\0iptc'),
      segment(0xe2, 'ICC_PROFILE\0\x01\x01profile-data'),
      segment(0xee, Buffer.from('41646f6265' + '0064' + '0000' + '0000' + '01', 'hex')),
      segment(0xdb, Buffer.alloc(65, 1)),
      sos,
      Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]),
      Buffer.from([0xff, 0xd9]),
      Buffer.from('MOTIONVIDEO', 'latin1'),
    ]);
    const clean = Buffer.from(stripJpegMetadata(jpeg));
    expect(jpegSegments(clean).map((s) => s.marker)).toEqual([0xe0, 0xe2, 0xee, 0xdb]);
    for (const gone of ['secret-gps', 'xmp', 'a comment', 'iptc', 'MOTIONVIDEO']) {
      expect(clean.indexOf(Buffer.from(gone))).toBe(-1);
    }
    expect(clean.indexOf(Buffer.from('profile-data'))).toBeGreaterThan(0);
    expect([clean[clean.length - 2], clean[clean.length - 1]]).toEqual([0xff, 0xd9]);
    // The stuffed byte inside the scan survives.
    expect(clean.indexOf(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56]))).toBeGreaterThan(0);
  });

  test('anything that is not a JPEG comes back as it was, and a cut-off file keeps no metadata', () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    expect(stripJpegMetadata(png)).toBe(png);
    const photo = buildExifJpeg();
    const cut = photo.subarray(0, 30);
    const out = Buffer.from(stripJpegMetadata(cut));
    expect(out.indexOf(Buffer.from('Exif'))).toBe(-1);
  });
});
