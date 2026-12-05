const { test, expect } = require('@playwright/test');
const geo = require('../src/components/editions/plane/geo.js');
const places = require('../src/lib/places.js');
const { EDITIONS, getEdition, editionTag, cleanNewEdition, cleanEditionPatch } = require('../src/lib/editions/catalog.js');
const { tiltFromOrientation, deviceFrame, createShakeDetector, STATIC_LIGHT } = require('../src/lib/editions/sensors.js');
const { EDITION_IDS, EDITION_PLAN, editionsFor, resolveActiveEdition, buildClientPage } = require('../src/lib/entitlements.js');

/**
 * Openings: the pure logic behind them, in plain Node (no browser, no server).
 * The browser side is e2e/editions.spec.js.
 */

const MUMBAI = { id: 'g1275339', n: 'Mumbai', cc: 'IN', lat: 19.1, lng: 72.9, tz: 'Asia/Kolkata' };
const TORONTO = { id: 'g6167865', n: 'Toronto', cc: 'CA', lat: 43.7, lng: -79.4, tz: 'America/Toronto' };
const CATALOGUE = { [MUMBAI.id]: MUMBAI, [TORONTO.id]: TORONTO };
const findPlace = (id) => CATALOGUE[id] || null;
const snapshot = (p) => ({ id: p.id, n: p.n, cc: p.cc, lat: p.lat, lng: p.lng });

test.describe('paper plane geometry', () => {
  test('Mumbai to Toronto is 12,500 km, printed to the nearest 100', () => {
    const km = geo.distanceKm(MUMBAI, TORONTO);
    expect(km).toBeGreaterThan(12_400);
    expect(km).toBeLessThan(12_600);
    expect(geo.roundKm(km)).toBe(12_500);
    expect(geo.kmLabel(km)).toBe('12,500');
    // One radius everywhere: the picker and the card print the same number.
    expect(places.distanceKm(MUMBAI, TORONTO)).toBeCloseTo(km, 6);
    expect(places.roundKm(km)).toBe(12_500);
  });

  test('a short hop never reads 0 km, and no distance is invented', () => {
    expect(geo.kmLabel(4)).toBe('10');
    expect(geo.kmLabel(42)).toBe('40');
    expect(geo.kmLabel(149)).toBe('100');
    expect(geo.kmLabel(151)).toBe('200');
    expect(geo.formatKm(1234567)).toBe('1,234,567');
    expect(geo.distanceKm(MUMBAI, MUMBAI)).toBe(0);
  });

  test('route, town and sky modes, and the sentence under the hero', () => {
    const route = geo.routeInfo({ from: snapshot(MUMBAI), to: snapshot(TORONTO) });
    expect(route.mode).toBe('route');
    expect(geo.routeLine(route)).toBe('From Mumbai to Toronto · about 12,500 km');

    const nearby = { n: 'Thane', lat: 19.2, lng: 72.97 };
    const town = geo.routeInfo({ from: snapshot(MUMBAI), to: nearby });
    expect(town.mode).toBe('town');
    expect(town.km).toBeLessThan(geo.TOWN_KM);
    expect(geo.routeLine(town)).toBe('From across town');

    expect(geo.routeLine(geo.routeInfo({ from: snapshot(MUMBAI), to: null }))).toBe('From Mumbai');
    expect(geo.routeLine(geo.routeInfo({ from: null, to: snapshot(TORONTO) }))).toBe('On its way to Toronto');
    expect(geo.routeInfo(null).mode).toBe('sky');
    expect(geo.routeLine(geo.routeInfo(null))).toBe('Delivered by air mail');
  });

  test('cityOf accepts a snapshot and rejects anything else', () => {
    expect(geo.cityOf(snapshot(MUMBAI))).toEqual({ n: 'Mumbai', lat: 19.1, lng: 72.9 });
    expect(geo.cityOf(null)).toBeNull();
    expect(geo.cityOf({ n: ' ', lat: 1, lng: 1 })).toBeNull();
    expect(geo.cityOf({ n: 'X', lat: 91, lng: 0 })).toBeNull();
    expect(geo.cityOf({ n: 'X', lat: '1', lng: 0 })).toBeNull();
  });
});

test.describe('tilt and shake', () => {
  test('a phone tilted 30 and 20 degrees moves the light right and up', () => {
    const { x, y } = tiltFromOrientation(30, 20, 0);
    // roll = gamma, so x is 20 / 35; pitch is 31.6 degrees, 23.4 short of the natural 55.
    expect(x).toBeCloseTo(20 / 35, 3);
    expect(y).toBeCloseTo((Math.atan2(Math.sin(Math.PI / 6), Math.cos(Math.PI / 9) * Math.cos(Math.PI / 6)) * 180 / Math.PI - 55) / 35, 3);
    expect(y).toBeLessThan(0);
  });

  test('a natural hold is the centre, and the extremes clamp to -1..1', () => {
    const held = tiltFromOrientation(55, 0, 0);
    expect(held.x).toBeCloseTo(0, 6);
    expect(held.y).toBeCloseTo(0, 6);
    const far = tiltFromOrientation(0, 80, 0);
    expect(far.x).toBe(1);
    expect(far.y).toBe(-1);
    expect(tiltFromOrientation(0, -80, 0).x).toBe(-1);
  });

  test('"down" turns with the screen: a landscape phone swaps the axes', () => {
    const upright = deviceFrame(0, 30, 0);
    expect(upright.gx).toBeCloseTo(0.5, 6);
    expect(upright.gy).toBeCloseTo(0, 6);
    const landscape = deviceFrame(0, 30, 90);
    expect(landscape.gx).toBeCloseTo(0, 6);
    expect(landscape.gy).toBeCloseTo(-0.5, 6);
    expect(deviceFrame(0, 0, 0).nz).toBeCloseTo(1, 6);
  });

  test('the still light under reduced motion is a fixed highlight', () => {
    expect(STATIC_LIGHT).toEqual({ x: 0.32, y: -0.28 });
  });

  test('a shake is two strong peaks inside half a second, then it sleeps', () => {
    const shake = createShakeDetector();
    const strong = 9.8 + 14;
    expect(shake.push(9.8, 0)).toBe(false);
    expect(shake.push(strong, 100)).toBe(false); // one peak is a bump
    expect(shake.push(strong, 120)).toBe(false); // same swing, counted once
    expect(shake.push(strong, 250)).toBe(true); // the second peak
    expect(shake.push(strong, 400)).toBe(false); // cooldown
    expect(shake.push(strong, 560)).toBe(false);
    expect(shake.push(strong, 1700)).toBe(false); // a new first peak
    expect(shake.push(strong, 1850)).toBe(true);
  });

  test('two peaks half a second apart are not a shake', () => {
    const shake = createShakeDetector();
    const strong = 9.8 + 14;
    expect(shake.push(strong, 100)).toBe(false);
    expect(shake.push(strong, 700)).toBe(false);
  });
});

test.describe('the openings catalogue', () => {
  test('five openings in picker order, each with the plan it needs', () => {
    expect(EDITIONS.map((e) => e.id)).toEqual(['classic', 'popup', 'foil', 'plane', 'stardust']);
    expect(EDITIONS.map((e) => e.name)).toEqual(['Gift box', 'Pop-up card', 'Holo foil', 'Paper plane', 'Stardust']);
    expect(EDITIONS.map((e) => e.tag)).toEqual(['Free', 'VIP', 'VIP', 'Premiere', 'Premiere']);
    expect(EDITIONS.map((e) => e.plan)).toEqual(['free', 'vip', 'vip', 'premiere', 'premiere']);
    expect(EDITIONS.map((e) => e.id)).toEqual(EDITION_IDS);
    for (const e of EDITIONS) expect(e.plan).toBe(EDITION_PLAN[e.id]);
  });

  test('what each opening reads, and the honest lines under the picker', () => {
    expect(EDITIONS.map((e) => e.needs)).toEqual([null, null, 'sensors', 'places', 'photo']);
    expect(getEdition('plane').note).toMatch(/Without them it flies over paper clouds/);
    expect(getEdition('stardust').note).toMatch(/No photo\? Their name turns to stardust/);
    expect(getEdition('nope')).toBeNull();
    expect(editionTag('foil')).toBe('VIP');
    expect(editionTag('nope')).toBe('Free');
  });
});

test.describe('creating a card with an opening (cleanNewEdition)', () => {
  test('a known opening is stored; the Gift box, nothing and anything else store nothing', () => {
    expect(cleanNewEdition({ edition: 'foil' }, { findPlace })).toEqual({ edition: 'foil', fromPlace: null, toPlace: null });
    expect(cleanNewEdition({ edition: 'stardust' }, { findPlace }).edition).toBe('stardust');
    expect(cleanNewEdition({ edition: 'classic' }, { findPlace }).edition).toBeNull();
    expect(cleanNewEdition({}, { findPlace }).edition).toBeNull();
    expect(cleanNewEdition(null, { findPlace }).edition).toBeNull();
    expect(cleanNewEdition({ edition: 'sparkle' }, { findPlace }).edition).toBeNull();
    expect(cleanNewEdition({ edition: ['plane'] }, { findPlace }).edition).toBeNull();
  });

  test('cities are stored as catalogue snapshots, for a Paper plane only', () => {
    const out = cleanNewEdition({ edition: 'plane', fromPlaceId: MUMBAI.id, toPlaceId: TORONTO.id }, { findPlace });
    expect(out.edition).toBe('plane');
    expect(JSON.parse(out.fromPlace)).toEqual({ id: 'g1275339', n: 'Mumbai', cc: 'IN', lat: 19.1, lng: 72.9 });
    expect(JSON.parse(out.toPlace)).toEqual({ id: 'g6167865', n: 'Toronto', cc: 'CA', lat: 43.7, lng: -79.4 });

    const popup = cleanNewEdition({ edition: 'popup', fromPlaceId: MUMBAI.id, toPlaceId: TORONTO.id }, { findPlace });
    expect(popup).toEqual({ edition: 'popup', fromPlace: null, toPlace: null });
  });

  test('a city must come from the catalogue: free text, unknown ids and no catalogue store nothing', () => {
    expect(cleanNewEdition({ edition: 'plane', fromPlaceId: 'Mumbai' }, { findPlace }).fromPlace).toBeNull();
    expect(cleanNewEdition({ edition: 'plane', fromPlaceId: 'g0000000' }, { findPlace }).fromPlace).toBeNull();
    expect(cleanNewEdition({ edition: 'plane', fromPlaceId: 'g1275339;drop' }, { findPlace }).fromPlace).toBeNull();
    expect(cleanNewEdition({ edition: 'plane', fromPlaceId: 42 }, { findPlace }).fromPlace).toBeNull();
    expect(cleanNewEdition({ edition: 'plane', fromPlaceId: MUMBAI.id }).fromPlace).toBeNull();
    expect(places.PLACE_ID_RE.test('g1275339')).toBe(true);
    expect(places.PLACE_ID_RE.test('g')).toBe(false);
    expect(places.PLACE_ID_RE.test('g1234567890')).toBe(false);
  });
});

test.describe('changing the opening (cleanEditionPatch)', () => {
  test('a body with none of the three fields changes nothing', () => {
    expect(cleanEditionPatch({ theme: 'royal' }, { findPlace, current: { edition: null } })).toEqual({ data: {} });
  });

  test('picking an opening saves it; the Gift box saves null; an unknown one is an error', () => {
    expect(cleanEditionPatch({ edition: 'foil' }, { findPlace, current: { edition: null } }).data).toEqual({ edition: 'foil', fromPlace: null, toPlace: null });
    for (const none of ['classic', null, '']) {
      expect(cleanEditionPatch({ edition: none }, { findPlace, current: { edition: 'foil' } }).data.edition).toBeNull();
    }
    expect(cleanEditionPatch({ edition: 'sparkle' }, { findPlace, current: { edition: null } })).toEqual({ error: 'Unknown opening' });
  });

  test('cities are kept only while the saved opening is the Paper plane', () => {
    const both = cleanEditionPatch({ edition: 'plane', fromPlaceId: MUMBAI.id, toPlaceId: TORONTO.id }, { findPlace, current: { edition: null } });
    expect(JSON.parse(both.data.fromPlace).n).toBe('Mumbai');
    expect(JSON.parse(both.data.toPlace).n).toBe('Toronto');

    // Cities alone on a plane card are saved; on any other card they are dropped.
    const onPlane = cleanEditionPatch({ fromPlaceId: MUMBAI.id }, { findPlace, current: { edition: 'plane' } });
    expect(JSON.parse(onPlane.data.fromPlace).n).toBe('Mumbai');
    expect('toPlace' in onPlane.data).toBe(false);
    const onFoil = cleanEditionPatch({ fromPlaceId: MUMBAI.id }, { findPlace, current: { edition: 'foil' } });
    expect(onFoil.data).toEqual({ fromPlace: null, toPlace: null });

    // Switching away clears both.
    const away = cleanEditionPatch({ edition: 'foil' }, { findPlace, current: { edition: 'plane' } });
    expect(away.data).toEqual({ edition: 'foil', fromPlace: null, toPlace: null });
  });

  test('null or an empty id clears one city; a bad id is an error', () => {
    expect(cleanEditionPatch({ fromPlaceId: null }, { findPlace, current: { edition: 'plane' } }).data).toEqual({ fromPlace: null });
    expect(cleanEditionPatch({ toPlaceId: '' }, { findPlace, current: { edition: 'plane' } }).data).toEqual({ toPlace: null });
    expect(cleanEditionPatch({ fromPlaceId: 'g0000000' }, { findPlace, current: { edition: 'plane' } })).toEqual({ error: 'Pick a city from the list' });
    expect(cleanEditionPatch({ toPlaceId: 'Toronto' }, { findPlace, current: { edition: 'plane' } })).toEqual({ error: 'Pick a city from the list' });
  });
});

test.describe('which opening a card plays (entitlements)', () => {
  test('an opening needs its plan or higher; Group has all five', () => {
    expect(editionsFor('free')).toEqual(['classic']);
    expect(editionsFor('vip')).toEqual(['classic', 'popup', 'foil']);
    expect(editionsFor('premiere')).toEqual(EDITION_IDS);
    expect(editionsFor('group')).toEqual(EDITION_IDS);
    expect(editionsFor('nonsense')).toEqual(['classic']);
  });

  test('the saved pick plays only when the plan includes it, else the Gift box', () => {
    const ent = (plan) => ({ editions: editionsFor(plan) });
    expect(resolveActiveEdition({ edition: 'foil' }, ent('free'))).toBe('classic');
    expect(resolveActiveEdition({ edition: 'foil' }, ent('vip'))).toBe('foil');
    expect(resolveActiveEdition({ edition: 'plane' }, ent('vip'))).toBe('classic');
    expect(resolveActiveEdition({ edition: 'plane' }, ent('premiere'))).toBe('plane');
    expect(resolveActiveEdition({ edition: null }, ent('premiere'))).toBe('classic');
    expect(resolveActiveEdition({ edition: 'sparkle' }, ent('premiere'))).toBe('classic');
  });
});

function row(overrides = {}) {
  return {
    id: 'card1',
    recipientName: 'Riya',
    age: 25,
    theme: 'royal',
    music: 'classic',
    plan: null,
    isVip: false,
    isVipPro: false,
    isGroup: false,
    edition: null,
    fromPlace: null,
    toPlace: null,
    photos: [],
    revealAt: null,
    ...overrides,
  };
}

const FROM = JSON.stringify(snapshot(MUMBAI));
const TO = JSON.stringify(snapshot(TORONTO));

test.describe('the opening in the card a recipient gets (buildClientPage)', () => {
  test('a free card saved with Holo foil plays the Gift box and remembers the pick', () => {
    const { clientPage } = buildClientPage(row({ edition: 'foil' }));
    expect(clientPage.edition).toBe('classic');
    expect(clientPage.originalEdition).toBe('foil');
    expect(clientPage.places).toBeNull();
    expect(clientPage.saved.edition).toBe(true);
    expect(clientPage.saved.editionPlan).toBe('vip');
  });

  test('VIP plays Holo foil and Pop-up; a Paper plane waits for Premiere and its cities stay home', () => {
    expect(buildClientPage(row({ plan: 'vip', edition: 'foil' })).clientPage.edition).toBe('foil');
    expect(buildClientPage(row({ plan: 'vip', edition: 'popup' })).clientPage.edition).toBe('popup');
    const { clientPage } = buildClientPage(row({ plan: 'vip', edition: 'plane', fromPlace: FROM, toPlace: TO }));
    expect(clientPage.edition).toBe('classic');
    expect(clientPage.originalEdition).toBe('plane');
    expect(clientPage.places).toBeNull();
    expect(clientPage.saved.places).toBe(true);
    expect(clientPage.saved.editionPlan).toBe('premiere');
    expect(JSON.stringify(clientPage)).not.toContain('Mumbai');
  });

  test('Premiere plays the Paper plane with both cities, and Stardust with none', () => {
    const { clientPage } = buildClientPage(row({ plan: 'premiere', edition: 'plane', fromPlace: FROM, toPlace: TO }));
    expect(clientPage.edition).toBe('plane');
    expect(clientPage.places.from.n).toBe('Mumbai');
    expect(clientPage.places.to.n).toBe('Toronto');
    expect(buildClientPage(row({ plan: 'premiere', edition: 'stardust' })).clientPage.edition).toBe('stardust');
  });

  test('cities of any other opening are never sent, even if stale ones are stored', () => {
    const { clientPage } = buildClientPage(row({ plan: 'premiere', edition: 'foil', fromPlace: FROM, toPlace: TO }));
    expect(clientPage.edition).toBe('foil');
    expect(clientPage.places).toBeNull();
  });

  test('one city is enough for the plane to show; a corrupt snapshot is dropped', () => {
    const one = buildClientPage(row({ plan: 'premiere', edition: 'plane', fromPlace: FROM })).clientPage;
    expect(one.places.from.n).toBe('Mumbai');
    expect(one.places.to).toBeNull();
    const bad = buildClientPage(row({ plan: 'premiere', edition: 'plane', fromPlace: '{"id":"x"}', toPlace: 'not json' })).clientPage;
    expect(bad.edition).toBe('plane');
    expect(bad.places).toBeNull();
  });

  test('a sealed Premiere card sends no cities; the owner, who sees inside, gets them', () => {
    const sealed = row({ plan: 'premiere', edition: 'plane', fromPlace: FROM, toPlace: TO, revealAt: new Date(Date.now() + 36 * 3600 * 1000) });
    const guest = buildClientPage(sealed).clientPage;
    expect(guest.sealed).toBe(true);
    expect(guest.places).toBeNull();
    const owner = buildClientPage(sealed, { reveal: true }).clientPage;
    expect(owner.sealed).toBe(false);
    expect(owner.places.to.n).toBe('Toronto');
  });

  test('an unknown saved opening reads as the Gift box', () => {
    const { clientPage } = buildClientPage(row({ plan: 'premiere', edition: 'sparkle' }));
    expect(clientPage.edition).toBe('classic');
    expect(clientPage.originalEdition).toBe('classic');
    expect(clientPage.saved.edition).toBe(false);
    expect(clientPage.saved.editionPlan).toBeNull();
  });

  test('the plan tells the card which openings it may offer', () => {
    expect(buildClientPage(row()).clientPage.ent.editions).toEqual(['classic']);
    expect(buildClientPage(row({ plan: 'vip' })).clientPage.ent.editions).toEqual(['classic', 'popup', 'foil']);
    expect(buildClientPage(row({ plan: 'premiere' })).clientPage.ent.editions).toEqual(EDITION_IDS);
  });
});
