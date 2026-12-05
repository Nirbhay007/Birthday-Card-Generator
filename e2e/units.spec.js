const { test, expect } = require('@playwright/test');
const D = require('../src/lib/dateMaths.js');
const { zodiacOf, ZODIAC_SIGNS } = require('../src/lib/zodiac.js');
const O = require('../src/lib/occasions.js');
const { CARD_SOURCE_RE, isCardSource, parseCardSource } = require('../src/lib/sources.js');
const H = require('../src/lib/hubPrefill.js');
const L = require('../src/lib/i18n/locales.js');
const R = require('../src/lib/seoRoutes.js');
const S = require('../src/content/schema.js');
const { WISH_ENTRIES } = require('../src/content/wishes/index.js');
const { OCCASION_ENTRIES } = require('../src/content/occasions/index.js');
const { LANDING_ENTRIES } = require('../src/content/landing/index.js');

/**
 * Pure-module tests for the v3 SEO and tools work (.revamp/v3/plan-seo.md,
 * section 6): date maths, zodiac, the occasion registry and its dates, the card
 * source allow-list, the hub-to-generator table, the language URL helpers and
 * the hreflang source. No browser, server or database.
 *
 * Expected values are written out by hand from the calendar (every weekday and
 * date below is a known fact, many of them the plan's own 2027 table), not
 * computed by the code under test.
 */

const d = (year, month, day) => ({ year, month, day });
const utc = (iso) => new Date(`${iso}T00:00:00Z`);

test.describe('dateMaths: calendar basics', () => {
  test('leap years and month lengths', () => {
    for (const y of [1600, 2000, 2004, 2024, 2028, 2400]) expect(D.isLeapYear(y), `${y} is a leap year`).toBe(true);
    for (const y of [1900, 2100, 2023, 2026, 2027, 2200]) expect(D.isLeapYear(y), `${y} is not a leap year`).toBe(false);
    expect(D.daysInMonth(2024, 2)).toBe(29);
    expect(D.daysInMonth(2026, 2)).toBe(28);
    expect(D.daysInMonth(1900, 2)).toBe(28);
    expect([1, 3, 5, 7, 8, 10, 12].map((m) => D.daysInMonth(2026, m))).toEqual([31, 31, 31, 31, 31, 31, 31]);
    expect([4, 6, 9, 11].map((m) => D.daysInMonth(2026, m))).toEqual([30, 30, 30, 30]);
  });

  test('isValidDate accepts real dates and rejects the rest', () => {
    expect(D.isValidDate(d(2024, 2, 29))).toBe(true);
    expect(D.isValidDate(d(2000, 2, 29))).toBe(true);
    expect(D.isValidDate(d(2023, 2, 29))).toBe(false);
    expect(D.isValidDate(d(1900, 2, 29))).toBe(false);
    expect(D.isValidDate(d(2026, 4, 31))).toBe(false);
    expect(D.isValidDate(d(2026, 13, 1))).toBe(false);
    expect(D.isValidDate(d(2026, 0, 10))).toBe(false);
    expect(D.isValidDate(d(2026, 6, 0))).toBe(false);
    expect(D.isValidDate(d(0, 1, 1))).toBe(false);
    expect(D.isValidDate(d(10000, 1, 1))).toBe(false);
    expect(D.isValidDate(d(2026.5, 1, 1))).toBe(false);
    expect(D.isValidDate(null)).toBe(false);
    expect(D.isValidDate({})).toBe(false);
  });

  test('weekdays match the calendar (0 = Sunday)', () => {
    const known = [
      [d(1970, 1, 1), 4], // Thursday
      [d(1999, 12, 31), 5], // Friday
      [d(2000, 1, 1), 6], // Saturday
      [d(2024, 2, 29), 4], // Thursday
      [d(2026, 12, 5), 6], // Saturday
      [d(2026, 12, 25), 5], // Friday: Christmas (plan table)
      [d(2027, 1, 1), 5], // Friday: New Year
      [d(2027, 2, 14), 0], // Sunday: Valentine's
      [d(2027, 3, 10), 3], // Wednesday: Eid al-Fitr (expected)
      [d(2027, 3, 22), 1], // Monday: Holi
      [d(2027, 5, 9), 0], // Sunday: Mother's Day
      [d(2027, 6, 20), 0], // Sunday: Father's Day
      [d(2027, 8, 1), 0], // Sunday: Friendship Day
      [d(2027, 8, 17), 2], // Tuesday: Raksha Bandhan
      [d(2027, 9, 5), 0], // Sunday: Teachers' Day
      [d(2027, 10, 29), 5], // Friday: Diwali
    ];
    for (const [date, weekday] of known) expect(D.weekdayOf(date), D.formatIsoDate(date)).toBe(weekday);
    expect(D.WEEKDAY_NAMES[D.weekdayOf(d(2026, 12, 25))]).toBe('Friday');
    // Years before 100 are not read as 19xx.
    expect(D.toDayNumber(d(1, 1, 1))).toBeLessThan(D.toDayNumber(d(1969, 12, 31)));
  });

  test('day numbers, addDays, addMonths and diffDays', () => {
    expect(D.toDayNumber(d(1970, 1, 1))).toBe(0);
    expect(D.toDayNumber(d(1970, 1, 2))).toBe(1);
    expect(D.toDayNumber(d(1969, 12, 31))).toBe(-1);
    for (const date of [d(2000, 2, 29), d(1999, 12, 31), d(2026, 12, 5), d(1900, 3, 1), d(2400, 2, 29)]) {
      expect(D.fromDayNumber(D.toDayNumber(date))).toEqual(date);
    }
    expect(D.addDays(d(2024, 2, 28), 1)).toEqual(d(2024, 2, 29));
    expect(D.addDays(d(2023, 2, 28), 1)).toEqual(d(2023, 3, 1));
    expect(D.addDays(d(2026, 12, 31), 1)).toEqual(d(2027, 1, 1));
    expect(D.addDays(d(2026, 3, 1), -1)).toEqual(d(2026, 2, 28));
    // A month that is too short keeps the last day: 31 Jan + 1 month.
    expect(D.addMonths(d(2024, 1, 31), 1)).toEqual(d(2024, 2, 29));
    expect(D.addMonths(d(2023, 1, 31), 1)).toEqual(d(2023, 2, 28));
    expect(D.addMonths(d(2026, 11, 30), 3)).toEqual(d(2027, 2, 28));
    expect(D.addMonths(d(2026, 1, 15), -2)).toEqual(d(2025, 11, 15));
    expect(D.diffDays(d(2000, 1, 1), d(2001, 1, 1))).toBe(366);
    expect(D.diffDays(d(2001, 1, 1), d(2002, 1, 1))).toBe(365);
    expect(D.diffDays(d(2026, 12, 5), d(2027, 6, 15))).toBe(192);
    expect(D.diffDays(d(2027, 6, 15), d(2026, 12, 5))).toBe(-192);
    expect(D.compareDates(d(2026, 12, 5), d(2026, 12, 5))).toBe(0);
    expect(D.compareDates(d(2026, 12, 4), d(2026, 12, 5))).toBeLessThan(0);
  });

  test('a result never shifts with the device time zone or a daylight saving change', () => {
    const previous = process.env.TZ;
    const probe = () => ({
      offset: new Date(2026, 0, 1).getTimezoneOffset(),
      diffAcrossDst: D.diffDays(d(2026, 3, 7), d(2026, 3, 10)),
      diffAcrossUkDst: D.diffDays(d(2026, 3, 28), d(2026, 3, 30)),
      age: D.ageOn(d(1997, 6, 15), d(2026, 12, 5)),
      next: D.nextBirthday(d(1997, 6, 15), d(2026, 12, 5)),
      dayNumber: D.toDayNumber(d(2026, 12, 5)),
      local: D.localDate(new Date(2026, 11, 5, 23, 30)),
    });
    try {
      const results = {};
      for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'America/New_York', 'Asia/Kolkata', 'UTC']) {
        process.env.TZ = tz;
        results[tz] = probe();
      }
      // The runtime must have honoured the change, or this proves nothing.
      test.skip(new Set(Object.values(results).map((r) => r.offset)).size < 3, 'this Node does not re-read TZ at runtime');
      const { offset, ...first } = results.UTC;
      for (const [tz, r] of Object.entries(results)) {
        const { offset: _offset, ...rest } = r;
        expect(rest, tz).toEqual(first);
      }
      expect(first.diffAcrossDst).toBe(3);
      expect(first.diffAcrossUkDst).toBe(2);
      expect(first.local).toEqual(d(2026, 12, 5));
      expect(offset).toBe(0);
    } finally {
      if (previous === undefined) delete process.env.TZ;
      else process.env.TZ = previous;
    }
  });

  test('parse, format and name helpers', () => {
    expect(D.parseIsoDate('2026-12-25')).toEqual(d(2026, 12, 25));
    expect(D.parseIsoDate('2024-02-29')).toEqual(d(2024, 2, 29));
    expect(D.parseIsoDate('2026-02-29')).toBeNull();
    expect(D.parseIsoDate('2026-1-5')).toBeNull();
    expect(D.parseIsoDate('25/12/2026')).toBeNull();
    expect(D.parseIsoDate('')).toBeNull();
    expect(D.parseIsoDate(undefined)).toBeNull();
    expect(D.formatIsoDate(d(2026, 3, 5))).toBe('2026-03-05');
    expect(D.formatIsoDate(d(999, 1, 2))).toBe('0999-01-02');
    expect(D.formatLongDate(d(2026, 12, 25))).toBe('Friday 25 December 2026');
    expect(D.formatLongDate(d(2027, 8, 17), { weekday: false })).toBe('17 August 2027');
    expect(D.MONTH_NAMES).toHaveLength(12);
    expect(D.WEEKDAY_NAMES).toHaveLength(7);
    expect(D.localDate(new Date(2026, 11, 5, 23, 59))).toEqual(d(2026, 12, 5));
    expect(D.localDate(new Date(2026, 0, 1, 0, 0, 1))).toEqual(d(2026, 1, 1));
  });

  test('ordinal numbers', () => {
    const cases = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 10: '10th', 11: '11th', 12: '12th', 13: '13th', 21: '21st', 22: '22nd', 23: '23rd', 30: '30th', 100: '100th', 101: '101st', 111: '111th', 112: '112th', 113: '113th', 121: '121st' };
    for (const [n, text] of Object.entries(cases)) expect(D.ordinal(Number(n)), n).toBe(text);
  });

  test('breakdownMs splits a span and never goes negative', () => {
    expect(D.breakdownMs(90_061_000)).toEqual({ days: 1, hours: 1, minutes: 1, seconds: 1 });
    expect(D.breakdownMs(0)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
    expect(D.breakdownMs(59_999)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 59 });
    expect(D.breakdownMs(19 * 86_400_000 + 14 * 3_600_000)).toEqual({ days: 19, hours: 14, minutes: 0, seconds: 0 });
    expect(D.breakdownMs(-5000)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });
});

test.describe('dateMaths: age', () => {
  test('exact age in years, months and days', () => {
    const cases = [
      // [birth, as on, expected]
      [d(1990, 6, 15), d(2026, 12, 5), { years: 36, months: 5, days: 20 }],
      [d(1997, 6, 15), d(2026, 12, 5), { years: 29, months: 5, days: 20 }],
      [d(2000, 12, 5), d(2026, 12, 5), { years: 26, months: 0, days: 0 }], // birthday today
      [d(2000, 12, 5), d(2026, 12, 4), { years: 25, months: 11, days: 29 }], // the day before
      [d(2000, 12, 5), d(2026, 12, 6), { years: 26, months: 0, days: 1 }],
      [d(2001, 8, 15), d(2020, 7, 1), { years: 18, months: 10, days: 16 }], // "as on" a past cut-off date
      [d(2026, 12, 5), d(2026, 12, 5), { years: 0, months: 0, days: 0 }], // born today
      [d(2026, 11, 5), d(2026, 12, 5), { years: 0, months: 1, days: 0 }],
    ];
    for (const [birth, asOn, expected] of cases) {
      expect(D.ageOn(birth, asOn), `${D.formatIsoDate(birth)} on ${D.formatIsoDate(asOn)}`).toEqual(expected);
    }
  });

  test('an age as on a date before the birth, or from an invalid date, is null', () => {
    expect(D.ageOn(d(2000, 1, 1), d(1999, 12, 31))).toBeNull();
    expect(D.ageOn(d(2000, 2, 30), d(2026, 1, 1))).toBeNull();
    expect(D.ageOn(d(2000, 1, 1), d(2026, 2, 30))).toBeNull();
    expect(D.ageOn(null, d(2026, 1, 1))).toBeNull();
    expect(D.totalsOn(d(2000, 1, 1), d(1999, 1, 1))).toBeNull();
  });

  test('a 29 February birth completes each year on 28 February in a common year, 29 February in a leap year', () => {
    const born = d(2000, 2, 29);
    expect(D.birthdayInYear(born, 2027)).toEqual(d(2027, 2, 28));
    expect(D.birthdayInYear(born, 2028)).toEqual(d(2028, 2, 29));
    expect(D.birthdayInYear({ month: 3, day: 1 }, 2027)).toEqual(d(2027, 3, 1));
    // The page text promises exactly this: "turns 27 on 28 February 2027 and 28 on 29 February 2028".
    expect(D.ageOn(born, d(2027, 2, 27))).toEqual({ years: 26, months: 11, days: 30 });
    expect(D.ageOn(born, d(2027, 2, 28))).toEqual({ years: 27, months: 0, days: 0 });
    expect(D.ageOn(born, d(2027, 3, 1))).toEqual({ years: 27, months: 0, days: 1 });
    expect(D.ageOn(born, d(2028, 2, 29))).toEqual({ years: 28, months: 0, days: 0 });
    expect(D.ageOn(born, d(2026, 12, 5))).toEqual({ years: 26, months: 9, days: 7 });
    expect(D.birthdayInYear(d(2000, 2, 29), 2100)).toEqual(d(2100, 2, 28)); // 2100 is not a leap year
  });

  test('months never reach 12 and the parts add back up to the date, for any birth date (28 February of a leap year included)', () => {
    // A 29 February birth on 28 February of a leap year used to read "27 years, 12 months, 0 days".
    const births = [d(2000, 2, 29), d(1996, 2, 29), d(1999, 3, 31), d(2001, 1, 31), d(2000, 12, 31), d(1990, 6, 15), d(2004, 2, 28), d(1900, 2, 28)];
    const problems = [];
    for (const birth of births) {
      const start = D.toDayNumber(birth);
      for (let n = 0; n <= 3700; n += 1) {
        const asOn = D.fromDayNumber(start + n);
        const age = D.ageOn(birth, asOn);
        const label = `${D.formatIsoDate(birth)} on ${D.formatIsoDate(asOn)} = ${JSON.stringify(age)}`;
        if (!age) {
          problems.push(`${label}: null`);
          continue;
        }
        if (age.months < 0 || age.months > 11) problems.push(`${label}: months out of 0-11`);
        if (age.days < 0 || age.days > 31) problems.push(`${label}: days out of 0-31`);
        const last = D.birthdayInYear(birth, birth.year + age.years);
        const back = D.addDays(D.addMonths(last, age.months), age.days);
        if (D.compareDates(back, asOn) !== 0) problems.push(`${label}: parts add back to ${D.formatIsoDate(back)}`);
        if (D.compareDates(asOn, last) < 0) problems.push(`${label}: before the last birthday`);
        if (D.compareDates(asOn, D.birthdayInYear(birth, birth.year + age.years + 1)) >= 0) problems.push(`${label}: not before the next birthday`);
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  test('years only ever step up on a birthday', () => {
    const problems = [];
    for (const birth of [d(2000, 2, 29), d(1990, 6, 15), d(2001, 1, 1)]) {
      const start = D.toDayNumber(birth);
      let previous = 0;
      for (let n = 0; n <= 4000; n += 1) {
        const asOn = D.fromDayNumber(start + n);
        const { years } = D.ageOn(birth, asOn);
        const label = `${D.formatIsoDate(birth)} on ${D.formatIsoDate(asOn)}`;
        if (years - previous !== 0 && years - previous !== 1) problems.push(`${label}: years jumped from ${previous} to ${years}`);
        if (years - previous === 1 && D.compareDates(asOn, D.birthdayInYear(birth, birth.year + years)) !== 0) problems.push(`${label}: stepped up off the birthday`);
        previous = years;
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
  });

  test('totals count whole calendar days, and hours are days times 24', () => {
    expect(D.totalsOn(d(2000, 1, 1), d(2000, 1, 31))).toEqual({ days: 30, weeks: 4, months: 0, hours: 720 });
    expect(D.totalsOn(d(2000, 1, 1), d(2001, 1, 1))).toEqual({ days: 366, weeks: 52, months: 12, hours: 8784 });
    expect(D.totalsOn(d(1997, 6, 15), d(2026, 12, 5))).toEqual({ days: 10765, weeks: 1537, months: 353, hours: 258360 });
    expect(D.totalsOn(d(2026, 12, 5), d(2026, 12, 5))).toEqual({ days: 0, weeks: 0, months: 0, hours: 0 });
  });

  test('the 10,000th day', () => {
    expect(D.formatIsoDate(D.tenThousandthDay(d(2000, 1, 1), d(2026, 12, 5)).date)).toBe('2027-05-19');
    const future = D.tenThousandthDay(d(2000, 1, 1), d(2026, 12, 5));
    expect(future.isPast).toBe(false);
    expect(future.daysFromToday).toBe(165);
    const past = D.tenThousandthDay(d(1997, 6, 15), d(2026, 12, 5));
    expect(D.formatIsoDate(past.date)).toBe('2024-10-31');
    expect(past.isPast).toBe(true);
    expect(past.daysFromToday).toBe(-765);
  });
});

test.describe('dateMaths: next birthday', () => {
  const today = d(2026, 12, 5);

  test('a birthday later this year, earlier this year and today', () => {
    const later = D.nextBirthday(d(1990, 12, 25), today);
    expect(later).toMatchObject({ date: d(2026, 12, 25), daysUntil: 20, turning: 36, weekday: 5, isToday: false, movedToFeb28: false });

    const passed = D.nextBirthday({ month: 3, day: 1 }, today);
    expect(passed).toMatchObject({ date: d(2027, 3, 1), daysUntil: 86, turning: null, weekday: 1, isToday: false });

    const same = D.nextBirthday(d(1990, 12, 5), today);
    expect(same).toMatchObject({ date: today, daysUntil: 0, turning: 36, isToday: true });

    const june = D.nextBirthday(d(1997, 6, 15), today);
    expect(june).toMatchObject({ date: d(2027, 6, 15), daysUntil: 192, turning: 30, weekday: 2 });
  });

  test('29 February moves to 28 February in a common year only', () => {
    const common = D.nextBirthday(d(2000, 2, 29), today);
    expect(common).toMatchObject({ date: d(2027, 2, 28), daysUntil: 85, turning: 27, weekday: 0, movedToFeb28: true });
    const leap = D.nextBirthday({ month: 2, day: 29 }, d(2027, 12, 5));
    expect(leap).toMatchObject({ date: d(2028, 2, 29), movedToFeb28: false });
    // Still 28 February itself in a common year, and in a leap year the day before.
    expect(D.nextBirthday({ month: 2, day: 29 }, d(2027, 2, 28))).toMatchObject({ date: d(2027, 2, 28), isToday: true });
    expect(D.nextBirthday({ month: 2, day: 29 }, d(2028, 2, 28))).toMatchObject({ date: d(2028, 2, 29), daysUntil: 1 });
  });

  test('an impossible day or month is null', () => {
    expect(D.nextBirthday({ month: 2, day: 30 }, today)).toBeNull();
    expect(D.nextBirthday({ month: 13, day: 1 }, today)).toBeNull();
    expect(D.nextBirthday({ month: 4, day: 31 }, today)).toBeNull();
    expect(D.nextBirthday(null, today)).toBeNull();
    expect(D.nextBirthday({ month: 1, day: 1 }, null)).toBeNull();
  });
});

test.describe('zodiac', () => {
  test('sign boundaries', () => {
    const cases = [
      [[1, 19], 'capricorn'], [[1, 20], 'aquarius'], [[2, 18], 'aquarius'], [[2, 19], 'pisces'],
      [[2, 29], 'pisces'], [[3, 20], 'pisces'], [[3, 21], 'aries'], [[4, 19], 'aries'],
      [[4, 20], 'taurus'], [[5, 20], 'taurus'], [[5, 21], 'gemini'], [[6, 20], 'gemini'],
      [[6, 21], 'cancer'], [[7, 22], 'cancer'], [[7, 23], 'leo'], [[8, 22], 'leo'],
      [[8, 23], 'virgo'], [[9, 22], 'virgo'], [[9, 23], 'libra'], [[10, 22], 'libra'],
      [[10, 23], 'scorpio'], [[11, 21], 'scorpio'], [[11, 22], 'sagittarius'], [[12, 21], 'sagittarius'],
      [[12, 22], 'capricorn'], [[12, 31], 'capricorn'], [[1, 1], 'capricorn'], [[6, 15], 'gemini'],
    ];
    for (const [[month, day], id] of cases) expect(zodiacOf(month, day)?.id, `${month}/${day}`).toBe(id);
  });

  test('every sign is reachable, has an element and date range, and impossible input is null', () => {
    expect(ZODIAC_SIGNS).toHaveLength(12);
    expect(new Set(ZODIAC_SIGNS.map((s) => s.id)).size).toBe(12);
    expect(new Set(ZODIAC_SIGNS.map((s) => s.element))).toEqual(new Set(['Fire', 'Earth', 'Air', 'Water']));
    const reached = new Set();
    for (let m = 1; m <= 12; m += 1) for (let day = 1; day <= 28; day += 1) reached.add(zodiacOf(m, day).id);
    expect(reached.size).toBe(12);
    expect(zodiacOf(3, 14)).toEqual({ id: 'pisces', name: 'Pisces', element: 'Water', from: 'Feb 19', to: 'Mar 20' });
    for (const [m, day] of [[0, 5], [13, 1], [5, 0], [5, 32], [1.5, 3], ['3', 14], [null, 1], [undefined, undefined]]) {
      expect(zodiacOf(m, day), `${m}/${day}`).toBeNull();
    }
  });
});

test.describe('occasions: registry and dates', () => {
  const now = new Date('2026-12-05T08:00:00Z');

  test('nth-weekday occasions land on the plan\'s 2027 dates, and on known dates in other years', () => {
    expect(O.nextOccurrence('mothers-day', now)).toEqual({ date: '2027-05-09', approx: false });
    expect(O.nextOccurrence('fathers-day', now)).toEqual({ date: '2027-06-20', approx: false });
    expect(O.nextOccurrence('friendship-day', now)).toEqual({ date: '2027-08-01', approx: false });
    expect(O.dateInYear('mothers-day', 2025)).toBe('2025-05-11');
    expect(O.dateInYear('mothers-day', 2026)).toBe('2026-05-10');
    expect(O.dateInYear('mothers-day', 2028)).toBe('2028-05-14');
    expect(O.dateInYear('fathers-day', 2025)).toBe('2025-06-15');
    expect(O.dateInYear('fathers-day', 2026)).toBe('2026-06-21');
    expect(O.dateInYear('fathers-day', 2028)).toBe('2028-06-18');
    expect(O.dateInYear('friendship-day', 2026)).toBe('2026-08-02');
    expect(O.dateInYear('friendship-day', 2028)).toBe('2028-08-06');
  });

  test('fixed-date occasions, today included', () => {
    expect(O.nextOccurrence('christmas', now)).toEqual({ date: '2026-12-25', approx: false });
    expect(O.nextOccurrence('christmas', utc('2026-12-25'))).toEqual({ date: '2026-12-25', approx: false });
    expect(O.nextOccurrence('christmas', utc('2026-12-26'))).toEqual({ date: '2027-12-25', approx: false });
    expect(O.nextOccurrence('new-year', now)).toEqual({ date: '2027-01-01', approx: false });
    expect(O.nextOccurrence('new-year', utc('2027-01-01'))).toEqual({ date: '2027-01-01', approx: false });
    expect(O.nextOccurrence('valentines-day', now)).toEqual({ date: '2027-02-14', approx: false });
    expect(O.nextOccurrence('teachers-day', now)).toEqual({ date: '2027-09-05', approx: false });
    expect(O.nextOccurrence('christmas', '2026-12-25T10:00:00Z')).toEqual({ date: '2026-12-25', approx: false });
    expect(O.nextOccurrence('christmas', Date.parse('2026-12-26T00:00:00Z'))).toEqual({ date: '2027-12-25', approx: false });
  });

  test('table occasions: dates from the plan, lunar dates flagged expected, and a table that has run out', () => {
    expect(O.nextOccurrence('diwali', now)).toEqual({ date: '2027-10-29', approx: false });
    expect(O.nextOccurrence('holi', now)).toEqual({ date: '2027-03-22', approx: false });
    expect(O.nextOccurrence('raksha-bandhan', now)).toEqual({ date: '2027-08-17', approx: false });
    expect(O.nextOccurrence('eid', now)).toEqual({ date: '2027-03-10', approx: true });
    // 2028 has no entry yet: no date rather than a wrong one.
    expect(O.nextOccurrence('diwali', utc('2028-01-01'))).toBeNull();
    expect(O.nextOccurrence('eid', utc('2028-01-01'))).toBeNull();
    expect(O.dateInYear('diwali', 2026)).toBeNull();
  });

  test('evergreen occasions have no date', () => {
    for (const id of ['anniversary', 'wedding', 'graduation', 'farewell', 'get-well', 'thank-you', 'congratulations', 'retirement']) {
      expect(O.OCCASIONS[id].when, id).toBeNull();
      expect(O.nextOccurrence(id, now), id).toBeNull();
      expect(O.dateInYear(id, 2027), id).toBeNull();
    }
  });

  test('dates use the UTC day, so the server zone never changes them', () => {
    // 23:30 UTC on Christmas Day is still Christmas Day; 00:30 UTC the next day is not.
    expect(O.nextOccurrence('christmas', new Date('2026-12-25T23:30:00Z')).date).toBe('2026-12-25');
    expect(O.nextOccurrence('christmas', new Date('2026-12-26T00:30:00Z')).date).toBe('2027-12-25');
    expect(O.daysUntil('2027-05-09', now)).toBe(155);
    expect(O.daysUntil('2026-12-05', new Date('2026-12-05T23:59:59Z'))).toBe(0);
    expect(O.daysUntil('2026-12-04', now)).toBe(-1);
  });

  test('upcoming lists dated occasions by date', () => {
    const next = O.upcoming(now, 4);
    expect(next.map((o) => o.id)).toEqual(['christmas', 'new-year', 'valentines-day', 'eid']);
    expect(next.map((o) => o.date)).toEqual(['2026-12-25', '2027-01-01', '2027-02-14', '2027-03-10']);
    expect(next[3].approx).toBe(true);
    expect(O.upcoming(now, 1)).toHaveLength(1);
    expect(O.upcoming(now, 50).every((o) => O.OCCASIONS[o.id].when)).toBe(true);
    const dates = O.upcoming(now, 50).map((o) => o.date);
    expect([...dates].sort()).toEqual(dates);
  });

  test('the promo window opens before the date and closes a day (Diwali: three days) after', () => {
    const ids = (date) => O.inPromoWindow(new Date(date)).map((o) => `${o.id}:${o.days}`);
    expect(ids('2026-12-05T08:00:00Z')).toEqual(['christmas:20', 'new-year:27']);
    expect(ids('2026-12-26T08:00:00Z')).toEqual(['christmas:-1', 'new-year:6']);
    expect(ids('2026-12-27T08:00:00Z')).toEqual(['new-year:5']);
    expect(ids('2027-10-31T08:00:00Z')).toEqual(['diwali:-2']);
    expect(ids('2027-11-02T08:00:00Z')).toEqual([]);
    // Window edges: Valentine's opens 28 days ahead.
    expect(ids('2027-01-17T08:00:00Z')).toContain('valentines-day:28');
    expect(ids('2027-01-16T08:00:00Z').some((x) => x.startsWith('valentines-day'))).toBe(false);
    expect(O.inPromoWindow(now).every((o) => O.OCCASIONS[o.id].promote)).toBe(true);
  });

  test('the registry is consistent', () => {
    expect(O.OCCASION_IDS).toHaveLength(19);
    expect(O.CARD_OCCASIONS).toHaveLength(20);
    expect(O.CARD_OCCASIONS[0]).toBe('birthday');
    expect(O.CARD_OCCASIONS.slice(1)).toEqual(O.OCCASION_IDS);
    expect(new Set(O.CARD_OCCASIONS).size).toBe(20);
    for (const [id, o] of Object.entries(O.OCCASIONS)) {
      expect(o.id, id).toBe(id);
      expect(['festival', 'day', 'life'], id).toContain(o.kind);
      expect(o.emoji, id).toBeTruthy();
      // A dated occasion is promoted around its date; an evergreen one is not.
      expect(!!o.when, `${id} when`).toBe(!!o.promote);
      if (o.promote) expect(o.promote.before, id).toBeGreaterThan(0);
      if (o.when?.type === 'table') {
        for (const [year, date] of Object.entries(o.when.dates)) expect(date.startsWith(`${year}-`), `${id} ${year}`).toBe(true);
      }
      if (o.look) expect(H.GENERATOR_THEMES, `${id} look`).toContain(o.look);
    }
    // The three festival looks (free on their own occasion's card).
    expect(Object.entries(O.OCCASIONS).filter(([, o]) => o.look).map(([id, o]) => `${id}:${o.look}`).sort()).toEqual(['christmas:christmas', 'diwali:diwali', 'new-year:newyear']);
  });

  test('every occasion has a hub URL in each language, /anniversary in English', () => {
    expect(O.occasionHubPath('anniversary')).toBe('/anniversary');
    expect(O.occasionHubPath('anniversary', 'hi')).toBe('/hi/occasions/anniversary');
    expect(O.occasionHubPath('diwali')).toBe('/occasions/diwali');
    expect(O.occasionHubPath('diwali', 'hi')).toBe('/hi/occasions/diwali');
    expect(O.occasionHubPath('diwali', 'hinglish')).toBe('/hinglish/occasions/diwali');
  });

  test('a festival look is free on its own card and nowhere else', () => {
    // Lazy: entitlements.js pulls in the whole plan model.
    const { isFreeLook, resolveActiveTheme, OCCASION_LOOKS } = require('../src/lib/entitlements.js');
    expect(OCCASION_LOOKS).toEqual({ christmas: 'christmas', 'new-year': 'newyear', diwali: 'diwali' });
    expect(isFreeLook('diwali', 'diwali')).toBe(true);
    expect(isFreeLook('christmas', 'christmas')).toBe(true);
    expect(isFreeLook('newyear', 'new-year')).toBe(true);
    expect(isFreeLook('diwali', null)).toBe(false); // a Diwali look on a birthday card is paid
    expect(isFreeLook('diwali', 'christmas')).toBe(false);
    expect(isFreeLook('christmas', 'new-year')).toBe(false);
    expect(isFreeLook('royal', 'diwali')).toBe(false);
    expect(isFreeLook('fun', null)).toBe(true);
    expect(isFreeLook('fun', 'diwali')).toBe(true);
    expect(resolveActiveTheme({ theme: 'diwali', occasion: 'diwali', plan: 'free' })).toBe('diwali');
    expect(resolveActiveTheme({ theme: 'diwali', occasion: null, plan: 'free' })).toBe('fun');
    expect(resolveActiveTheme({ theme: 'diwali', occasion: 'christmas', plan: 'free' })).toBe('fun');
  });
});

test.describe('card sources', () => {
  test('CARD_SOURCE_RE accepts hub sources in every language', () => {
    const ok = [
      'wishes/sister', 'wishes/best-friend', 'ages/30', 'occasions/diwali', 'tools/age-calculator', 'tools/birthday-countdown',
      'hi/wishes/sister', 'hi/occasions/new-year', 'hinglish/wishes/with-name', 'hinglish/occasions/diwali', 'hi/ages/30', 'wishes/a', 'wishes/0',
      `wishes/${'a'.repeat(40)}`,
    ];
    for (const value of ok) {
      expect(CARD_SOURCE_RE.test(value), value).toBe(true);
      expect(isCardSource(value), value).toBe(true);
    }
  });

  test('CARD_SOURCE_RE rejects everything else', () => {
    const bad = [
      '', 'wishes', 'wishes/', '/wishes/sister', 'wishes/sister/', 'wishes/Sister', 'wishes/sis ter', 'wishes/sister?x=1', 'wishes/sister#a',
      'wishes/sis_ter', 'wishes/../x', 'wishes/a/b', 'fr/wishes/sister', 'en/wishes/sister', 'hi/hi/wishes/sister', 'hinglish/hi/wishes/x',
      'other/mom', 'hi/other/mom', 'hi/', 'hinglish', `wishes/${'a'.repeat(41)}`, 'utm:newsletter', 'ref:partner', 'wishes/sister\n', ' wishes/sister',
      'tools/', 'WISHES/sister', 'http://x.test/wishes/sister', 'wishes/sister@evil',
    ];
    for (const value of bad) {
      expect(CARD_SOURCE_RE.test(value), JSON.stringify(value)).toBe(false);
      expect(isCardSource(value), JSON.stringify(value)).toBe(false);
    }
    for (const value of [null, undefined, 5, {}, [], true]) expect(isCardSource(value)).toBe(false);
  });

  test('the longest source fits the 60-character cap the API applies', () => {
    expect(`hinglish/occasions/${'a'.repeat(40)}`).toHaveLength(59);
    expect(CARD_SOURCE_RE.test(`hinglish/occasions/${'a'.repeat(40)}`)).toBe(true);
  });

  test('parseCardSource returns { lang, kind, slug } or null', () => {
    expect(parseCardSource('wishes/sister')).toEqual({ lang: 'en', kind: 'wishes', slug: 'sister' });
    expect(parseCardSource('hi/wishes/sister')).toEqual({ lang: 'hi', kind: 'wishes', slug: 'sister' });
    expect(parseCardSource('hinglish/occasions/diwali')).toEqual({ lang: 'hinglish', kind: 'occasions', slug: 'diwali' });
    expect(parseCardSource('tools/age-calculator')).toEqual({ lang: 'en', kind: 'tools', slug: 'age-calculator' });
    expect(parseCardSource('ages/30')).toEqual({ lang: 'en', kind: 'ages', slug: '30' });
    expect(parseCardSource('nope')).toBeNull();
    expect(parseCardSource(undefined)).toBeNull();
  });

  test('every hub, occasion and tool slug in the content makes a valid source', () => {
    const problems = [];
    for (const lang of L.LANGS) {
      const prefix = L.LOCALES[lang].prefix.replace(/^\//, '');
      const wrap = (kind, slug) => `${prefix ? `${prefix}/` : ''}${kind}/${slug}`;
      for (const e of WISH_ENTRIES[lang]) if (!isCardSource(wrap('wishes', e.slug))) problems.push(wrap('wishes', e.slug));
      for (const e of OCCASION_ENTRIES[lang]) if (!isCardSource(wrap('occasions', e.slug))) problems.push(wrap('occasions', e.slug));
    }
    for (const slug of S.TOOL_SLUGS) if (!isCardSource(`tools/${slug}`)) problems.push(`tools/${slug}`);
    for (const a of require('../src/lib/ageWishesData.js').AGE_PAGES) if (!isCardSource(`ages/${a.age}`)) problems.push(`ages/${a.age}`);
    expect(problems).toEqual([]);
  });
});

test.describe('hub to generator hand-off', () => {
  test('wish hubs hand over a relationship and a look, Hindi adds the card language', () => {
    expect(H.getHubPrefill('wishes/sister')).toEqual({ relationship: 'Sister', theme: 'princess' });
    expect(H.getHubPrefill('wishes/best-friend')).toEqual({ relationship: 'Best Friend', theme: 'fun' });
    expect(H.getHubPrefill('wishes/bhabhi')).toEqual({ relationship: null, theme: 'princess' });
    expect(H.getHubPrefill('hi/wishes/sister')).toEqual({ relationship: 'Sister', theme: 'princess', cardLang: 'hi' });
    // Hinglish is typed in Latin script: the card greeting stays English.
    expect(H.getHubPrefill('hinglish/wishes/sister')).toEqual({ relationship: 'Sister', theme: 'princess' });
  });

  test('occasion hubs carry the occasion, ages carry the age, tools have no row', () => {
    expect(H.getHubPrefill('occasions/diwali')).toEqual({ occasion: 'diwali', theme: 'diwali' });
    expect(H.getHubPrefill('occasions/christmas')).toEqual({ occasion: 'christmas', theme: 'christmas' });
    expect(H.getHubPrefill('occasions/new-year')).toEqual({ occasion: 'new-year', theme: 'newyear' });
    expect(H.getHubPrefill('hi/occasions/diwali')).toEqual({ occasion: 'diwali', theme: 'diwali', cardLang: 'hi' });
    expect(H.getHubPrefill('ages/30')).toEqual({ age: 30 });
    expect(H.getHubPrefill('hi/ages/30')).toEqual({ age: 30, cardLang: 'hi' });
    expect(H.getHubPrefill('ages/1')).toEqual({ age: 1 });
    expect(H.getHubPrefill('ages/120')).toEqual({ age: 120 });
    expect(H.getHubPrefill('tools/age-calculator')).toBeNull();
  });

  test('unknown, malformed or out-of-range sources give nothing', () => {
    for (const value of ['wishes/nope', 'occasions/nope', 'ages/0', 'ages/121', 'ages/abc', 'ages/1000', 'garbage', '', null, undefined, 42, 'wishes/Sister', 'fr/wishes/sister']) {
      expect(H.getHubPrefill(value), String(value)).toBeNull();
    }
  });

  test('the table only names generator relationships and looks, and every occasion has a row', () => {
    for (const slug of H.WISH_HUB_SLUGS) {
      const row = H.wishHubPrefill(slug);
      if (row.relationship !== null) expect(H.GENERATOR_RELATIONSHIPS, slug).toContain(row.relationship);
      expect(H.GENERATOR_THEMES, slug).toContain(row.theme);
    }
    for (const id of O.OCCASION_IDS) {
      const row = H.occasionHubPrefill(id);
      expect(row, id).not.toBeNull();
      expect(row.occasion).toBe(id);
      expect(H.GENERATOR_THEMES, id).toContain(row.theme);
      // A festival's own look is the suggested one.
      if (O.OCCASIONS[id].look) expect(row.theme, id).toBe(O.OCCASIONS[id].look);
    }
    expect([...H.OCCASION_HUB_IDS].sort()).toEqual([...O.OCCASION_IDS].sort());
    // The returned row is a copy: a caller cannot change the table.
    const row = H.wishHubPrefill('mom');
    row.theme = 'x';
    expect(H.wishHubPrefill('mom').theme).toBe('princess');
  });

  test('every hub in the content has a row (the validator checks the details)', () => {
    const missing = [];
    for (const lang of L.LANGS) {
      for (const e of WISH_ENTRIES[lang]) if (!H.wishHubPrefill(e.slug)) missing.push(`wishes/${lang}/${e.slug}`);
      for (const e of OCCASION_ENTRIES[lang]) if (!H.occasionHubPrefill(e.slug)) missing.push(`occasions/${lang}/${e.slug}`);
    }
    expect(missing).toEqual([]);
  });

  test('writePrefill keeps only values the generator accepts', () => {
    const { writePrefill } = require('../src/lib/prefill.js');
    expect(writePrefill({ source: 'occasion', occasion: 'christmas', date: '2026-12-25', cardLang: 'hi', age: 30, theme: 'christmas' })).toEqual({
      source: 'occasion', occasion: 'christmas', date: '2026-12-25', cardLang: 'hi', age: 30, theme: 'christmas',
    });
    expect(writePrefill({ source: 'tool', age: '37', date: '2027-06-15' })).toEqual({ source: 'tool', age: 37, date: '2027-06-15' });
    expect(writePrefill({ source: 'lang' })).toEqual({ source: 'lang' });
    // Invalid values are dropped, not stored.
    expect(writePrefill({ source: 'evil', occasion: 'nonsense', date: '2026-02-30', cardLang: 'fr', age: 0 })).toEqual({});
    expect(writePrefill({ date: '26-12-2026', age: 121 })).toEqual({});
    expect(writePrefill({ age: 1.5 })).toEqual({});
    // A birthday occasion means "no occasion".
    expect(writePrefill({ occasion: 'birthday' })).toEqual({});
    expect(writePrefill(null)).toEqual({});
  });
});

test.describe('language URLs', () => {
  test('paths of every kind of page', () => {
    expect(L.landingPath('en')).toBe('/wishes');
    expect(L.landingPath('hi')).toBe('/hi');
    expect(L.landingPath('hinglish')).toBe('/hinglish');
    expect(L.wishPath('en', 'sister')).toBe('/wishes/sister');
    expect(L.wishPath('hi', 'sister')).toBe('/hi/wishes/sister');
    expect(L.wishPath('hinglish', 'sister')).toBe('/hinglish/wishes/sister');
    expect(L.occasionPath('en', 'diwali')).toBe('/occasions/diwali');
    expect(L.occasionPath('hi', 'diwali')).toBe('/hi/occasions/diwali');
    expect(L.occasionPath('en', 'anniversary')).toBe('/anniversary');
    expect(L.occasionPath('hinglish', 'anniversary')).toBe('/hinglish/occasions/anniversary');
    expect(L.OCCASIONS_INDEX_PATH).toBe('/occasions');
  });

  test('hreflang and html lang codes', () => {
    expect(L.LOCALES.en.hreflang).toBe('en');
    expect(L.LOCALES.hi.hreflang).toBe('hi');
    // Roman-script Hindi: a script subtag, which Google accepts like zh-Hant.
    expect(L.LOCALES.hinglish.hreflang).toBe('hi-Latn');
    expect(L.LOCALES.hinglish.htmlLang).toBe('hi-Latn');
    expect(L.LANGS).toEqual(['en', 'hi', 'hinglish']);
    expect(L.isLang('hi')).toBe(true);
    expect(L.isLang('fr')).toBe(false);
  });

  test('parseSeoPath is the inverse of the path helpers', () => {
    for (const lang of L.LANGS) {
      expect(L.parseSeoPath(L.landingPath(lang))).toEqual({ lang, kind: 'landing', slug: null });
      expect(L.parseSeoPath(L.wishPath(lang, 'mom'))).toEqual({ lang, kind: 'wishes', slug: 'mom' });
      if (lang !== 'en') expect(L.parseSeoPath(L.occasionPath(lang, 'diwali'))).toEqual({ lang, kind: 'occasions', slug: 'diwali' });
    }
    expect(L.parseSeoPath('/occasions/diwali')).toEqual({ lang: 'en', kind: 'occasions', slug: 'diwali' });
    expect(L.parseSeoPath('/anniversary')).toEqual({ lang: 'en', kind: 'occasions', slug: 'anniversary' });
    expect(L.parseSeoPath('/hi/wishes/sister/?x=1#top')).toEqual({ lang: 'hi', kind: 'wishes', slug: 'sister' });
    for (const bad of ['/', '/premium', '/ages/30', '/hi/ages/30', '/wishes/a/b', '/hi/hi', '/hinglish/premium', '/tools/age-calculator', '/occasions', '/hi/wishes', '/hi/wishes/', '', null]) {
      expect(L.parseSeoPath(bad), String(bad)).toBeNull();
    }
  });
});

test.describe('content schema helpers', () => {
  test('review states: only an approved, written hub is live', () => {
    const base = { review: { status: 'approved', by: 'x', on: '2026-12-01' } };
    expect(S.isLive(base)).toBe(true);
    expect(S.isRenderable(base)).toBe(true);
    expect(S.isLive({ review: { status: 'draft' } })).toBe(false);
    expect(S.isRenderable({ review: { status: 'draft' } })).toBe(true); // a draft renders (noindex)
    expect(S.isLive({ ...base, stub: true })).toBe(false); // a placeholder is never live
    expect(S.isRenderable({ ...base, stub: true })).toBe(false);
    expect(S.isStub({ stub: true })).toBe(true);
    expect(S.isStub({})).toBe(false);
    expect(S.isLive(undefined)).toBe(false);
    expect(S.isRenderable(null)).toBe(false);
    expect(S.isLive({})).toBe(false);
  });

  test('templates fill {n} and {year}, wishes stay untouched', () => {
    expect(S.fillTemplate('Wishes: {n} messages ({year}) {n}', { n: 48, year: 2027 })).toBe('Wishes: 48 messages (2027) 48');
    expect(S.fillTemplate('{n} stays', {})).toBe('{n} stays');
    expect(S.fillTemplate('a {name} b', { n: 1 })).toBe('a {name} b');
    const entry = {
      title: 'T {n} ({year})',
      description: 'D {n}',
      h1: 'H {year}',
      intro: ['I {n}'],
      tips: ['t {year}'],
      faqs: [{ q: 'Q {n}?', a: 'A {year}' }],
      guide: { title: 'G {year}', paras: ['P {n}'] },
      sections: [{ id: 's', title: 'S', wishes: [{ id: 'a-1', text: 'Keep {n} and {year}', tags: [] }] }],
    };
    const filled = S.fillEntry(entry, { n: 3, year: 2027 });
    expect(filled.title).toBe('T 3 (2027)');
    expect(filled.description).toBe('D 3');
    expect(filled.h1).toBe('H 2027');
    expect(filled.intro).toEqual(['I 3']);
    expect(filled.tips).toEqual(['t 2027']);
    expect(filled.faqs).toEqual([{ q: 'Q 3?', a: 'A 2027' }]);
    expect(filled.guide).toEqual({ title: 'G 2027', paras: ['P 3'] });
    expect(filled.sections[0].wishes[0].text).toBe('Keep {n} and {year}');
    expect(entry.title).toBe('T {n} ({year})'); // not mutated
    // Defaults: the real wish count and the current year.
    expect(S.fillEntry(entry).title).toBe(`T 1 (${new Date().getFullYear()})`);
  });

  test('counting words and wishes', () => {
    expect(S.wordCount('')).toBe(0);
    expect(S.wordCount('  one   two\nthree ')).toBe(3);
    expect(S.wordCount('जन्मदिन मुबारक हो')).toBe(3);
    expect(S.wordCount(undefined)).toBe(0);
    const entry = { sections: [{ wishes: [{}, {}] }, { wishes: [{}] }, {}] };
    expect(S.wishCount(entry)).toBe(3);
    expect(S.wishCount({})).toBe(0);
    expect(S.entryWishes({ sections: [{ id: 'a', title: 'A', register: 'aap', wishes: [{ id: 'x', text: 't', tags: ['T'] }] }] })).toEqual([
      { id: 'x', text: 't', tags: ['T'], section: { id: 'a', title: 'A', register: 'aap' } },
    ]);
  });

  test('tool slugs and limits', () => {
    expect(S.TOOL_SLUGS).toEqual(['age-calculator', 'birthday-countdown']);
    expect(S.CONTENT_LANGS).toEqual(['en', 'hi', 'hinglish']);
    expect(S.LIMITS.wishes.en).toEqual([40, 60]);
    expect(S.LIMITS.wishes.hi).toEqual([36, 48]);
    expect(S.LIMITS.wishes.niche[0]).toBe(24);
    expect(S.NICHE_SLUGS.has('jiju')).toBe(true);
    expect(S.NICHE_SLUGS.has('mom')).toBe(false);
  });
});

/**
 * Run fn with the review status of some entries set to a known value, then put
 * them back. pairs: [[entry, 'approved' | 'draft'], ...]; fn must be synchronous
 * (the registries are shared by every test in this worker).
 */
function withStatuses(pairs, fn) {
  const saved = pairs.map(([e]) => [e, e.review]);
  try {
    for (const [e, status] of pairs) e.review = { ...e.review, status };
    return fn();
  } finally {
    for (const [e, review] of saved) e.review = review;
  }
}
const wish = (lang, slug) => WISH_ENTRIES[lang].find((e) => e.slug === slug);
const occasion = (lang, slug) => OCCASION_ENTRIES[lang].find((e) => e.slug === slug);

test.describe('hreflang source: alternatesFor and the route list', () => {
  test('every route: self-inclusive, reciprocal, only live members, x-default English else Hindi', () => {
    const routes = R.getAllSeoRoutes();
    const byPath = new Map(routes.map((r) => [r.path, r]));
    for (const route of routes) {
      const { canonical, languages } = R.alternatesFor(route.path);
      expect(canonical).toBe(route.path);
      if (!route.languages) {
        expect(languages, route.path).toBeUndefined();
        continue;
      }
      expect(route.languages, route.path).toEqual(languages);
      const members = Object.entries(languages).filter(([key]) => key !== 'x-default');
      expect(members.length, route.path).toBeGreaterThanOrEqual(2);
      expect(Object.values(languages), route.path).toContain(route.path);
      for (const [hreflang, path] of members) {
        expect(['en', 'hi', 'hi-Latn'], `${route.path} ${hreflang}`).toContain(hreflang);
        expect(byPath.has(path), `${route.path} lists ${path}, which is not a live route`).toBe(true);
        expect(R.alternatesFor(path).languages, `${path} must list the same set as ${route.path}`).toEqual(languages);
      }
      expect(languages['x-default'], route.path).toBe(languages.en ?? languages.hi);
    }
  });

  test('a draft, a stub and a non-content page have no hreflang set', () => {
    const drafts = R.getDraftSeoRoutes().map((r) => r.path);
    expect(drafts.length).toBeGreaterThan(0);
    for (const path of [...drafts, '/wishes/kannada', '/premium', '/ages/30', '/tools/age-calculator', '/', '/not/a/page']) {
      const { canonical, languages } = R.alternatesFor(path);
      expect(languages, path).toBeUndefined();
      expect(canonical, path).toBe(path);
    }
  });

  test('the query, hash and a trailing slash are dropped; absolute URLs take the origin', () => {
    expect(R.alternatesFor('/wishes/mom/?wish=hello#top').canonical).toBe('/wishes/mom');
    expect(R.alternatesFor('/wishes/mom/').canonical).toBe('/wishes/mom');
    expect(R.alternatesFor('/').canonical).toBe('/');
    expect(R.alternatesFor('', {}).canonical).toBe('/');
    expect(R.alternatesFor('/wishes/mom', { absolute: true, origin: 'https://x.test' }).canonical).toBe('https://x.test/wishes/mom');
    withStatuses([[wish('en', 'mom'), 'approved'], [wish('hi', 'mom'), 'approved'], [wish('hinglish', 'mom'), 'draft']], () => {
      const { languages } = R.alternatesFor('/wishes/mom/?x=1', { absolute: true, origin: 'https://x.test' });
      expect(languages).toEqual({ en: 'https://x.test/wishes/mom', hi: 'https://x.test/hi/wishes/mom', 'x-default': 'https://x.test/wishes/mom' });
    });
  });

  test('approving the Hindi and Hinglish pages builds the full reciprocal set (en, hi, hi-Latn, x-default)', () => {
    const baseline = {
      mom: R.alternatesFor('/wishes/mom'),
      sister: R.alternatesFor('/wishes/sister'),
      hindiSisterWasDraft: R.getDraftSeoRoutes().some((r) => r.path === '/hi/wishes/sister'),
    };
    withStatuses([[wish('en', 'sister'), 'approved'], [wish('hi', 'sister'), 'approved'], [wish('hinglish', 'sister'), 'approved']], () => {
      const expected = {
        en: '/wishes/sister',
        hi: '/hi/wishes/sister',
        'hi-Latn': '/hinglish/wishes/sister',
        'x-default': '/wishes/sister',
      };
      for (const path of ['/wishes/sister', '/hi/wishes/sister', '/hinglish/wishes/sister']) {
        expect(R.alternatesFor(path), path).toEqual({ canonical: path, languages: expected });
      }
      // The route list carries the new pages, each with the same set, and the draft list shrinks.
      const routes = R.getAllSeoRoutes();
      for (const path of ['/wishes/sister', '/hi/wishes/sister', '/hinglish/wishes/sister']) {
        const route = routes.find((r) => r.path === path);
        expect(route, path).toBeTruthy();
        expect(route.languages, path).toEqual(expected);
      }
      expect(routes.find((r) => r.path === '/hi/wishes/sister')).toMatchObject({ type: 'wishes', lang: 'hi', slug: 'sister' });
      expect(R.getDraftSeoRoutes().some((r) => r.path === '/hi/wishes/sister')).toBe(false);
      // Another hub is untouched.
      expect(R.alternatesFor('/wishes/mom')).toEqual(baseline.mom);
    });
    expect(R.alternatesFor('/wishes/sister')).toEqual(baseline.sister);
    expect(R.getDraftSeoRoutes().some((r) => r.path === '/hi/wishes/sister')).toBe(baseline.hindiSisterWasDraft);
  });

  test('one live sibling is enough; with no English page, Hindi is the x-default', () => {
    withStatuses([[wish('en', 'mom'), 'approved'], [wish('hi', 'mom'), 'approved'], [wish('hinglish', 'mom'), 'draft']], () => {
      expect(R.alternatesFor('/hi/wishes/mom').languages).toEqual({ en: '/wishes/mom', hi: '/hi/wishes/mom', 'x-default': '/wishes/mom' });
      expect(R.alternatesFor('/hinglish/wishes/mom').languages).toBeUndefined(); // a draft lists nothing
    });
    // bhabhi has no approved English page here: Hindi and Hinglish pair up, Hindi leads.
    withStatuses([[wish('en', 'bhabhi'), 'draft'], [wish('hi', 'bhabhi'), 'approved'], [wish('hinglish', 'bhabhi'), 'approved']], () => {
      expect(R.alternatesFor('/hi/wishes/bhabhi').languages).toEqual({ hi: '/hi/wishes/bhabhi', 'hi-Latn': '/hinglish/wishes/bhabhi', 'x-default': '/hi/wishes/bhabhi' });
      expect(R.alternatesFor('/hinglish/wishes/bhabhi').languages).toEqual(R.alternatesFor('/hi/wishes/bhabhi').languages);
      expect(R.alternatesFor('/wishes/bhabhi').languages).toBeUndefined();
    });
    // A lone live page has nothing to point at.
    withStatuses([[wish('en', 'bhabhi'), 'draft'], [wish('hi', 'bhabhi'), 'approved'], [wish('hinglish', 'bhabhi'), 'draft']], () => {
      expect(R.alternatesFor('/hi/wishes/bhabhi').languages).toBeUndefined();
    });
  });

  test('the language landings pair with /wishes, and anniversary pairs with its Hindi and Hinglish hubs', () => {
    withStatuses([[LANDING_ENTRIES.hi, 'approved'], [LANDING_ENTRIES.hinglish, 'draft']], () => {
      expect(R.alternatesFor('/wishes').languages).toEqual({ en: '/wishes', hi: '/hi', 'x-default': '/wishes' });
      expect(R.alternatesFor('/hi').languages).toEqual({ en: '/wishes', hi: '/hi', 'x-default': '/wishes' });
      expect(R.getAllSeoRoutes().find((r) => r.path === '/hi')).toMatchObject({ type: 'landing', lang: 'hi' });
      expect(R.getAllSeoRoutes().find((r) => r.path === '/wishes').languages).toEqual({ en: '/wishes', hi: '/hi', 'x-default': '/wishes' });
    });
    withStatuses([[occasion('en', 'anniversary'), 'approved'], [occasion('hi', 'anniversary'), 'approved'], [occasion('hinglish', 'anniversary'), 'approved']], () => {
      const expected = { en: '/anniversary', hi: '/hi/occasions/anniversary', 'hi-Latn': '/hinglish/occasions/anniversary', 'x-default': '/anniversary' };
      for (const path of Object.values(expected)) expect(R.alternatesFor(path).languages, path).toEqual(expected);
    });
  });

  test('a placeholder never becomes live, even if it is marked approved', () => {
    const kannada = wish('en', 'kannada');
    test.skip(!kannada || !S.isStub(kannada), 'no Kannada placeholder in this build');
    withStatuses([[kannada, 'approved']], () => {
      expect(R.getAllSeoRoutes().some((r) => r.path === '/wishes/kannada')).toBe(false);
      expect(R.getDraftSeoRoutes().some((r) => r.path === '/wishes/kannada')).toBe(false);
    });
  });
});

test.describe('route list', () => {
  const routes = R.getAllSeoRoutes();

  test('paths are unique, clean and typed', () => {
    const paths = routes.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const route of routes) {
      expect(route.path, route.path).toMatch(/^\/[a-z0-9\-/]*$/);
      if (route.path !== '/') expect(route.path.endsWith('/'), route.path).toBe(false);
      expect(['static', 'landing', 'wishes', 'occasions', 'age'], route.path).toContain(route.type);
      expect(['en', 'hi', 'hinglish'], route.path).toContain(route.lang);
      expect(route.priority, route.path).toBeGreaterThan(0);
      expect(route.priority, route.path).toBeLessThanOrEqual(1);
      expect(['daily', 'weekly', 'monthly', 'yearly'], route.path).toContain(route.changeFrequency);
    }
  });

  test('lastmod dates are real and not in the future', () => {
    // The one-day grace matches the content validator (a date is "today" in every zone).
    const limit = Date.now() + 86_400_000;
    for (const route of routes) {
      expect(route.lastModified, route.path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(D.parseIsoDate(route.lastModified), `${route.path} lastModified`).not.toBeNull();
      expect(new Date(`${route.lastModified}T00:00:00Z`).getTime(), `${route.path} lastModified ${route.lastModified}`).toBeLessThanOrEqual(limit);
      expect(route.lastModified >= '2024-01-01', route.path).toBe(true);
    }
  });

  test('the static pages and the tools are listed', () => {
    const paths = new Set(routes.map((r) => r.path));
    for (const path of ['/', '/wishes', '/ages', '/occasions', '/tools/age-calculator', '/tools/birthday-countdown', '/premium', '/pass', '/teams', '/privacy', '/terms', '/refund-policy', '/contact']) {
      expect(paths.has(path), path).toBe(true);
    }
    // /songs is listed only while its flag is on (it 404s otherwise).
    expect(paths.has('/songs')).toBe(require('../src/lib/features.js').SONGS_LIVE);
    // Card pages are noindex user content: never in the list.
    expect([...paths].some((p) => p.startsWith('/b/') || p.startsWith('/api/') || p.startsWith('/demo'))).toBe(false);
  });

  test('every approved hub is a route and every route hub is approved; ages are all listed', () => {
    const expected = [];
    for (const lang of L.LANGS) {
      for (const e of WISH_ENTRIES[lang]) if (S.isLive(e)) expected.push(L.wishPath(lang, e.slug));
      for (const e of OCCASION_ENTRIES[lang]) if (S.isLive(e)) expected.push(L.occasionPath(lang, e.slug));
    }
    for (const lang of ['hi', 'hinglish']) if (S.isLive(LANDING_ENTRIES[lang])) expected.push(L.landingPath(lang));
    const hubRoutes = routes.filter((r) => ['wishes', 'occasions'].includes(r.type) || (r.type === 'landing' && r.lang !== 'en')).map((r) => r.path);
    expect(hubRoutes.sort()).toEqual(expected.sort());
    const agePages = require('../src/lib/ageWishesData.js').AGE_PAGES.map((a) => `/ages/${a.age}`);
    expect(routes.filter((r) => r.type === 'age').map((r) => r.path).sort()).toEqual(agePages.sort());
  });

  test('drafts are renderable, not approved, and never in the route list', () => {
    const drafts = R.getDraftSeoRoutes();
    const live = new Set(routes.map((r) => r.path));
    const expected = [];
    for (const lang of L.LANGS) {
      for (const e of WISH_ENTRIES[lang]) if (S.isRenderable(e) && !S.isLive(e)) expected.push(L.wishPath(lang, e.slug));
      for (const e of OCCASION_ENTRIES[lang]) if (S.isRenderable(e) && !S.isLive(e)) expected.push(L.occasionPath(lang, e.slug));
    }
    for (const lang of ['hi', 'hinglish']) if (S.isRenderable(LANDING_ENTRIES[lang]) && !S.isLive(LANDING_ENTRIES[lang])) expected.push(L.landingPath(lang));
    expect(drafts.map((r) => r.path).sort()).toEqual(expected.sort());
    for (const draft of drafts) expect(live.has(draft.path), draft.path).toBe(false);
    expect(new Set(drafts.map((r) => r.path)).size).toBe(drafts.length);
  });

  test('an approved Hindi or Hinglish hub names its reviewer and the date', () => {
    for (const lang of ['hi', 'hinglish']) {
      const entries = [...WISH_ENTRIES[lang], ...OCCASION_ENTRIES[lang]];
      for (const e of entries) {
        if (S.isStub(e) || e.review?.status !== 'approved') continue;
        expect(String(e.review.by || '').trim(), `${lang}/${e.slug} is approved without a reviewer`).not.toBe('');
        expect(e.review.on, `${lang}/${e.slug} review date`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });
});
