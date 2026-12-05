const fs = require('node:fs');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { moonLite, moonPhaseName } = require('../src/lib/astronomy/moonLite.js');
const { computeSky } = require('../src/lib/astronomy/sky.js');
const { project, limbAngle } = require('../src/lib/astronomy/project.js');
const { describeSky } = require('../src/lib/astronomy/describe.js');
const { loadStars, starColor } = require('../src/lib/astronomy/stars.js');
const { zonedToUtc } = require('../src/lib/birthData.js');

/**
 * Night-sky maths (.revamp/v3/plan-scenes.md C2 and section 6). Pure modules
 * under src/lib/astronomy, so this runs in Node with no browser, server or
 * database. Reference values come from NASA (moon phases), the USNO (rise
 * times, phase) and timeanddate.com (the 2020 Jupiter-Saturn conjunction).
 */

const PUNE = { lat: 18.52, lon: 73.86 };
const utc = (iso) => Date.parse(iso);
// Smallest difference between two angles in degrees.
const angleDiff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const separationDeg = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI;
const starVec = (stars, name) => {
    const { index } = stars.names.find((n) => n.name === name);
    return Array.from(stars.vec.slice(index * 3, index * 3 + 3));
};

test.describe('moon phase: moonLite and astronomy-engine agree with NASA and the USNO', () => {
    test('new moon 1969-07-14 14:11 UT (NASA)', () => {
        const lite = moonLite(utc('1969-07-14T14:11:00Z'));
        const sky = computeSky({ instant: utc('1969-07-14T14:11:00Z') }).moon;
        expect(angleDiff(lite.phaseDeg, 0)).toBeLessThan(1.5);
        expect(angleDiff(sky.phaseDeg, 0)).toBeLessThan(1.5);
        expect(lite.fraction).toBeLessThan(0.01);
        expect(sky.fraction).toBeLessThan(0.01);
        expect(lite.phaseName).toBe('new moon');
    });

    test('waxing crescent 1969-07-20 12:00 UT, 30% lit (USNO)', () => {
        const lite = moonLite(utc('1969-07-20T12:00:00Z'));
        const sky = computeSky({ instant: utc('1969-07-20T12:00:00Z') }).moon;
        for (const m of [lite, sky]) {
            expect(m.fraction).toBeGreaterThanOrEqual(0.28);
            expect(m.fraction).toBeLessThanOrEqual(0.32);
            expect(m.waxing).toBe(true);
            expect(m.phaseName).toBe('waxing crescent');
        }
    });

    test('full moon 2000-01-21 04:40 UT (NASA)', () => {
        const lite = moonLite(utc('2000-01-21T04:40:00Z'));
        const sky = computeSky({ instant: utc('2000-01-21T04:40:00Z') }).moon;
        expect(angleDiff(lite.phaseDeg, 180)).toBeLessThan(1.5);
        expect(angleDiff(sky.phaseDeg, 180)).toBeLessThan(1.5);
        expect(lite.fraction).toBeGreaterThan(0.99);
        expect(sky.fraction).toBeGreaterThan(0.99);
        expect(lite.phaseName).toBe('full moon');
    });

    test('moonLite stays within 1% of astronomy-engine from 1900 to 2035', () => {
        let worst = 0;
        for (let ms = Date.UTC(1900, 0, 1); ms < Date.UTC(2035, 0, 1); ms += 86400000 * 11.3) {
            const lite = moonLite(ms);
            const exact = computeSky({ instant: ms }).moon;
            worst = Math.max(worst, Math.abs(lite.fraction - exact.fraction));
            // Only the hours either side of new and full can flip waxing/waning between the two.
            if (angleDiff(exact.phaseDeg, 0) > 1 && angleDiff(exact.phaseDeg, 180) > 1) expect(lite.waxing).toBe(exact.waxing);
        }
        expect(worst).toBeLessThan(0.01);
    });

    test('phase names and invalid input', () => {
        expect([0, 45, 90, 135, 180, 225, 270, 315].map(moonPhaseName)).toEqual([
            'new moon',
            'waxing crescent',
            'first quarter',
            'waxing gibbous',
            'full moon',
            'waning gibbous',
            'last quarter',
            'waning crescent',
        ]);
        expect(moonPhaseName(359)).toBe('new moon');
        expect(moonPhaseName(-90)).toBe('last quarter');
        expect(moonLite('not a date')).toBeNull();
        expect(moonLite(NaN)).toBeNull();
        expect(moonLite(new Date(utc('1998-03-14T15:30:00Z'))).phaseName).toBe('waning gibbous');
    });
});

test.describe('sun, moon and planets from a place', () => {
    test('Pune 1998-03-14: sunrise 06:44 IST and moonrise 19:46 IST, 98% lit (USNO)', () => {
        const sunrise = zonedToUtc('1998-03-14', '06:44', 'Asia/Kolkata');
        expect(sunrise.toISOString()).toBe('1998-03-14T01:14:00.000Z');
        const atSunrise = computeSky({ instant: sunrise, ...PUNE });
        // Rise is the upper limb plus refraction: the centre sits about 0.83 degrees below the horizon.
        expect(atSunrise.sun.alt).toBeGreaterThanOrEqual(-1.2);
        expect(atSunrise.sun.alt).toBeLessThanOrEqual(-0.45);
        expect(atSunrise.daylight).toBe(true);

        const moonrise = zonedToUtc('1998-03-14', '19:46', 'Asia/Kolkata');
        expect(moonrise.toISOString()).toBe('1998-03-14T14:16:00.000Z');
        const atMoonrise = computeSky({ instant: moonrise, ...PUNE });
        expect(atMoonrise.moon.alt).toBeGreaterThanOrEqual(-1.4);
        expect(atMoonrise.moon.alt).toBeLessThanOrEqual(-0.3);
        expect(atMoonrise.moon.az).toBeGreaterThan(80);
        expect(atMoonrise.moon.az).toBeLessThan(110);
        expect(Math.round(atMoonrise.moon.fraction * 100)).toBe(98);
        expect(atMoonrise.moon.phaseName).toBe('waning gibbous');
    });

    test('Jupiter and Saturn pass within 0.2 degrees on 2020-12-21 18:20 UT (timeanddate.com)', () => {
        for (const place of [{}, PUNE, { lat: 40.7, lon: -74 }]) {
            const sky = computeSky({ instant: utc('2020-12-21T18:20:00Z'), ...place });
            const jupiter = sky.planets.find((p) => p.id === 'jupiter');
            const saturn = sky.planets.find((p) => p.id === 'saturn');
            expect(separationDeg(jupiter.vec, saturn.vec)).toBeLessThan(0.2);
        }
    });

    test('Polaris stands at the observer\'s latitude, give or take its offset from the pole', () => {
        const polaris = starVec(loadStars(), 'Polaris');
        let worst = 0;
        for (const year of [1900, 1920, 1950, 1975, 1998, 2026]) {
            // Polaris was 1.2 degrees from the pole in 1900 and is 0.7 now.
            const limit = year < 1920 ? 1.25 : 1.2;
            let worstThisYear = 0;
            for (const lat of [-33.9, 0, 18.52, 40.7, 60, 78]) {
                for (const hour of [0, 4, 8, 12, 16, 20]) {
                    const sky = computeSky({ instant: Date.UTC(year, 2, 14, hour), lat, lon: 73.86 });
                    const alt = (Math.asin(dot(polaris, sky.centre)) * 180) / Math.PI;
                    worstThisYear = Math.max(worstThisYear, Math.abs(alt - lat));
                }
            }
            expect(worstThisYear).toBeLessThan(limit);
            worst = Math.max(worst, worstThisYear);
        }
        expect(worst).toBeGreaterThan(0.3);
    });

    test('daylight, the moon below the horizon, and no place', () => {
        const noon = computeSky({ instant: utc('1998-03-14T06:00:00Z'), ...PUNE });
        expect(noon.daylight).toBe(true);
        expect(noon.sun.alt).toBeGreaterThan(50);
        expect(noon.moon.alt).toBeLessThan(0);

        const evening = computeSky({ instant: utc('1998-03-14T15:30:00Z'), ...PUNE });
        expect(evening.daylight).toBe(false);
        expect(evening.mode).toBe('horizon');
        expect(evening.fieldDeg).toBe(90);
        expect(evening.moon.alt).toBeGreaterThan(10);
        expect(evening.planets.map((p) => p.label)).toEqual(['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn']);

        const bare = computeSky({ instant: utc('2001-03-14T16:10:00Z') });
        expect(bare.mode).toBe('moon');
        expect(bare.fieldDeg).toBe(40);
        expect(bare.place).toBeNull();
        expect(bare.daylight).toBe(false);
        expect(bare.sun.alt).toBeNull();
        expect(bare.moon.az).toBeNull();
        expect(bare.centre).toEqual(bare.moon.vec);
        // A place that is not a place is the same as none.
        expect(computeSky({ instant: utc('2001-03-14T16:10:00Z'), lat: 95, lon: 10 }).mode).toBe('moon');
        expect(computeSky({ instant: utc('2001-03-14T16:10:00Z'), lat: 10 }).mode).toBe('moon');
    });

    test('an invalid instant gives null, never a throw', () => {
        expect(computeSky({})).toBeNull();
        expect(computeSky({ instant: null })).toBeNull();
        expect(computeSky({ instant: 'soon' })).toBeNull();
        expect(computeSky({ instant: new Date('nope') })).toBeNull();
        expect(computeSky()).toBeNull();
    });
});

test.describe('time zones (the birthData.js helpers the scene relies on)', () => {
    test('historical and daylight-saving offsets', () => {
        // India ran war time at +6:30 in 1943.
        expect(zonedToUtc('1943-01-01', '12:00', 'Asia/Kolkata').toISOString()).toBe('1943-01-01T05:30:00.000Z');
        // Skipped hour: read with the offset before the change. Repeated hour: the first one.
        expect(zonedToUtc('2021-03-14', '02:30', 'America/New_York').toISOString()).toBe('2021-03-14T07:30:00.000Z');
        expect(zonedToUtc('2021-11-07', '01:30', 'America/New_York').toISOString()).toBe('2021-11-07T05:30:00.000Z');
    });
});

test.describe('stars', () => {
    test('the catalogue decodes: ~1,600 stars, brightest first, unit vectors', () => {
        const stars = loadStars();
        expect(stars.count).toBeGreaterThan(1500);
        expect(stars.count).toBeLessThan(1700);
        expect(stars.vec).toHaveLength(stars.count * 3);
        expect(stars.mag[0]).toBeCloseTo(-1.44, 1);
        expect(stars.mag[stars.count - 1]).toBeLessThanOrEqual(5.03);
        for (let i = 1; i < stars.count; i++) expect(stars.mag[i]).toBeGreaterThanOrEqual(stars.mag[i - 1]);
        for (let i = 0; i < stars.count; i += 37) {
            expect(Math.hypot(stars.vec[i * 3], stars.vec[i * 3 + 1], stars.vec[i * 3 + 2])).toBeCloseTo(1, 5);
        }
        expect(loadStars()).toBe(stars);
    });

    test('named stars sit where the catalogue says (J2000 right ascension in hours, declination)', () => {
        const stars = loadStars();
        const known = { Sirius: [6.7525, -16.7161], Vega: [18.6156, 38.7837], Polaris: [2.5303, 89.2641], Betelgeuse: [5.9195, 7.4071], Acrux: [12.4433, -63.0991] };
        for (const [name, [raHours, dec]] of Object.entries(known)) {
            const v = starVec(stars, name);
            const gotDec = (Math.asin(v[2]) * 180) / Math.PI;
            const gotRa = (((Math.atan2(v[1], v[0]) * 12) / Math.PI) + 24) % 24;
            expect(Math.abs(gotDec - dec)).toBeLessThan(0.01);
            expect(Math.abs(gotRa - raHours) * 15 * Math.cos((dec * Math.PI) / 180)).toBeLessThan(0.02);
        }
        expect(stars.names.length).toBeGreaterThanOrEqual(20);
        const names = stars.names.map((n) => n.name);
        for (const expected of ['Sirius', 'Canopus', 'Vega', 'Polaris']) expect(names).toContain(expected);
    });

    test('colours run blue-white to orange and clamp at the ends', () => {
        const [rBlue, , bBlue] = starColor(-0.3);
        const [rRed, , bRed] = starColor(1.8);
        expect(bBlue).toBeGreaterThan(rBlue);
        expect(rRed).toBeGreaterThan(bRed);
        expect(starColor(-5)).toEqual(starColor(-0.3));
        expect(starColor(9)).toEqual(starColor(2.0));
    });

    test('the generated file keeps its CC BY-SA credit', () => {
        const header = fs.readFileSync(path.join(__dirname, '..', 'src/lib/astronomy/starsData.js'), 'utf8').slice(0, 1200);
        expect(header).toContain('HYG');
        expect(header).toContain('CC BY-SA 4.0');
        expect(header).toContain('https://codeberg.org/astronexus/hyg');
    });
});

test.describe('projection', () => {
    const R = 200;

    test('overhead chart: zenith in the middle, north up, east on the left, horizon on the rim', () => {
        const sky = computeSky({ instant: utc('2001-03-14T16:10:00Z'), ...PUNE });
        const at = (v) => project(v, sky, R);
        const neg = (v) => v.map((x) => -x);

        const centre = at(sky.centre);
        expect(centre.x).toBeCloseTo(0, 9);
        expect(centre.y).toBeCloseTo(0, 9);
        expect(centre.visible).toBe(true);
        const north = at(sky.up);
        const south = at(neg(sky.up));
        const west = at(sky.right);
        const east = at(neg(sky.right));
        expect(north.x).toBeCloseTo(0, 6);
        expect(north.y).toBeCloseTo(-R, 6);
        expect(south.y).toBeCloseTo(R, 6);
        expect(east.x).toBeCloseTo(-R, 6);
        expect(west.x).toBeCloseTo(R, 6);
        for (const p of [north, south, east, west]) expect(p.visible).toBe(true);

        // 45 degrees from the zenith towards the north is tan(22.5 deg) of the radius out.
        const mid = at([0, 1, 2].map((i) => (sky.centre[i] + sky.up[i]) / Math.SQRT2));
        expect(mid.y).toBeCloseTo(-R * Math.tan(Math.PI / 8), 6);
        // Below the horizon is off the disc.
        const belowHorizon = [0, 1, 2].map((i) => (-0.2 * sky.up[i] - 0.1 * sky.centre[i]) / Math.hypot(0.2, 0.1));
        expect(at(belowHorizon).visible).toBe(false);
        expect(at(neg(sky.centre))).toEqual({ x: 0, y: 0, visible: false });
    });

    test('the moon puts itself where azimuth and altitude say', () => {
        const sky = computeSky({ instant: utc('1998-03-14T15:30:00Z'), ...PUNE });
        const p = project(sky.moon.vec, sky, R);
        const zenithDistance = ((90 - sky.moon.alt) * Math.PI) / 180;
        expect(Math.hypot(p.x, p.y)).toBeCloseTo((R * Math.tan(zenithDistance / 2)) / Math.tan(Math.PI / 4), 3);
        // Azimuth 97 degrees is just south of east: left of centre, a little below it.
        expect(p.x).toBeLessThan(0);
        expect(p.y).toBeGreaterThan(0);
        expect(p.visible).toBe(true);
    });

    test('moon-centred chart: the moon is the centre and a 40 degree disc', () => {
        const sky = computeSky({ instant: utc('2001-03-14T16:10:00Z') });
        const m = project(sky.moon.vec, sky, R);
        expect(Math.hypot(m.x, m.y)).toBeLessThan(1e-9);
        const turn = (deg) => {
            const a = (deg * Math.PI) / 180;
            return [0, 1, 2].map((i) => Math.cos(a) * sky.centre[i] + Math.sin(a) * sky.up[i]);
        };
        expect(project(turn(40), sky, R).y).toBeCloseTo(-R, 6);
        expect(project(turn(20), sky, R).y).toBeCloseTo(-R * (Math.tan(Math.PI / 18) / Math.tan(Math.PI / 9)), 6);
        expect(project(turn(41), sky, R).visible).toBe(false);
    });

    test('the bright limb faces the sun: right for a waxing moon, left for a waning one', () => {
        const waxing = computeSky({ instant: utc('1969-07-20T12:00:00Z') });
        const waning = computeSky({ instant: utc('1969-07-14T14:11:00Z') + 22.1 * 86400000 });
        expect(waning.moon.phaseDeg).toBeGreaterThan(240);
        expect(waning.moon.phaseDeg).toBeLessThan(300);
        // East is on the left, so a waxing moon (east of the sun) is lit on the side towards the west, to the right.
        expect(Math.cos(limbAngle(waxing))).toBeGreaterThan(0.5);
        expect(Math.cos(limbAngle(waning))).toBeLessThan(-0.5);
    });
});

test.describe('describeSky', () => {
    test('a full birth: place, time, moon and planets', () => {
        const sky = computeSky({ instant: utc('1998-03-14T15:30:00Z'), ...PUNE });
        const text = describeSky(sky, { on: '1998-03-14', time: '21:00', place: { name: 'Pune' } }, 'Riya');
        expect(text.title).toBe('The sky the night Riya was born');
        expect(text.subtitle).toBe('Saturday, 14 March 1998');
        expect(text.lines[0]).toBe('Pune, 9:00 pm');
        expect(text.lines).toContain('Moon: 98% lit, waning gibbous');
        expect(text.aria).toContain('Riya');
        expect(text.aria).toContain('Moon: 98% lit');
        expect(text.aria).toContain('Pune');
    });

    test('planets up are named brightest first, and not at all in daylight', () => {
        const dusk = computeSky({ instant: utc('2020-12-21T13:30:00Z'), ...PUNE });
        const lines = describeSky(dusk, { on: '2020-12-21', time: '19:00', place: { name: 'Pune' } }, 'Aarav').lines;
        expect(lines).toContain('Planets above the horizon: Jupiter, Mars and Saturn');

        const day = computeSky({ instant: utc('1998-03-14T06:00:00Z'), ...PUNE });
        const dayLines = describeSky(day, { on: '1998-03-14', time: '11:30', place: { name: 'Pune' } }, 'Riya').lines;
        expect(dayLines).toContain('Born in daylight: these stars were above, hidden by the sun');
        expect(dayLines).toContain('The moon was below the horizon');
        expect(dayLines.some((l) => l.startsWith('Planets'))).toBe(false);
    });

    test('an unknown time and an unknown place say so', () => {
        const sky = computeSky({ instant: utc('2001-03-14T16:30:00Z') });
        const text = describeSky(sky, { on: '2001-03-14', time: null, place: null }, 'Aarav');
        expect(text.lines[0]).toBe('Around 10 pm (time not given)');
        expect(text.lines).toContain('No birthplace added, so this view is centred on the moon');
        expect(text.lines.some((l) => /^Moon: \d+% lit, /.test(l))).toBe(true);
        expect(text.subtitle).toBe('Wednesday, 14 March 2001');

        const placed = describeSky(computeSky({ instant: utc('2001-03-14T16:30:00Z'), ...PUNE }), { on: '2001-03-14', time: null, place: { name: 'Pune' } }, 'Aarav');
        expect(placed.lines[0]).toBe('Pune, around 10 pm (time not given)');
    });

    test('12-hour clock edges', () => {
        const sky = computeSky({ instant: utc('2001-03-14T16:30:00Z'), ...PUNE });
        const first = (time) => describeSky(sky, { on: '2001-03-14', time, place: { name: 'Pune' } }, 'A').lines[0];
        expect(first('00:05')).toBe('Pune, 12:05 am');
        expect(first('12:00')).toBe('Pune, 12:00 pm');
        expect(first('23:59')).toBe('Pune, 11:59 pm');
    });
});
