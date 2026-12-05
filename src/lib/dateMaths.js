/**
 * Calendar maths for the free tools (age calculator, birthday countdown).
 *
 * A date is a plain calendar date { year, month (1-12), day }, never a Date,
 * and every calculation runs in UTC day numbers, so a result never shifts with
 * the device's time zone or a daylight-saving change. Only "today" comes from
 * the device (localDate), because the person using the tool lives in that day.
 *
 * Leap day: a 29 February birthday falls on 28 February in a common year (the
 * rule the tools explain on the page), so "turning 31" is never skipped.
 *
 * Pure (no imports): scripts, specs and client components can all import it.
 */

export const DAY_MS = 86_400_000;

export const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const pad = (n, width = 2) => String(n).padStart(width, '0');

export function isLeapYear(year) {
    return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** Days in a month (month 1-12). */
export function daysInMonth(year, month) {
    if (month === 2) return isLeapYear(year) ? 29 : 28;
    return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** True when { year, month, day } is a real calendar date (years 1-9999). */
export function isValidDate(date) {
    if (!date) return false;
    const { year, month, day } = date;
    return Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)
        && year >= 1 && year <= 9999 && month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** Days since 1970-01-01 (negative before). Valid for years 1-9999. */
export function toDayNumber({ year, month, day }) {
    const d = new Date(0);
    d.setUTCFullYear(year, month - 1, day);
    return Math.round(d.getTime() / DAY_MS);
}

export function fromDayNumber(n) {
    const d = new Date(n * DAY_MS);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/** Whole days from a to b (negative when b is earlier). */
export function diffDays(a, b) {
    return toDayNumber(b) - toDayNumber(a);
}

export function addDays(date, n) {
    return fromDayNumber(toDayNumber(date) + n);
}

/** Add whole months, keeping the day unless the month is shorter (31 Jan + 1 month = 28 Feb). */
export function addMonths(date, n) {
    const index = date.year * 12 + (date.month - 1) + n;
    const year = Math.floor(index / 12);
    const month = (index % 12 + 12) % 12 + 1;
    return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayOf(date) {
    return ((toDayNumber(date) % 7) + 11) % 7;
}

export function compareDates(a, b) {
    return toDayNumber(a) - toDayNumber(b);
}

/** 'YYYY-MM-DD' → { year, month, day } or null. */
export function parseIsoDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!m) return null;
    const date = { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
    return isValidDate(date) ? date : null;
}

export function formatIsoDate({ year, month, day }) {
    return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** 'Friday 12 March 2027' (weekday optional). Day and month names are English. */
export function formatLongDate(date, { weekday = true } = {}) {
    const text = `${date.day} ${MONTH_NAMES[date.month - 1]} ${date.year}`;
    return weekday ? `${WEEKDAY_NAMES[weekdayOf(date)]} ${text}` : text;
}

/** The device's calendar date right now (the day the person is living in). */
export function localDate(now = new Date()) {
    return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

/**
 * The day a birthday (month and day) is celebrated in a year: 29 February
 * moves to 28 February in a common year.
 */
export function birthdayInYear({ month, day }, year) {
    if (month === 2 && day === 29 && !isLeapYear(year)) return { year, month: 2, day: 28 };
    return { year, month, day };
}

/**
 * Exact age on a date: { years, months, days }. Years count completed
 * birthdays (a 29 February birth completes one on 28 February in a common
 * year); months and days run from the last birthday. Null when asOn is before
 * the birth or either date is invalid.
 */
export function ageOn(birth, asOn) {
    if (!isValidDate(birth) || !isValidDate(asOn) || compareDates(asOn, birth) < 0) return null;
    let years = asOn.year - birth.year;
    if (compareDates(asOn, birthdayInYear(birth, asOn.year)) < 0) years -= 1;
    const last = birthdayInYear(birth, birth.year + years);
    let months = (asOn.year - last.year) * 12 + (asOn.month - last.month);
    if (compareDates(asOn, addMonths(last, months)) < 0) months -= 1;
    // A 29 Feb birthday observed on 28 Feb in a leap year: still 11 months and the rest, never 12.
    if (months > 11) months = 11;
    const days = diffDays(addMonths(last, months), asOn);
    return { years, months, days };
}

/**
 * How long a person has lived on a date: whole days, weeks, months and hours
 * (hours are days x 24: counted in whole days, not to the minute). Null for an
 * invalid pair.
 */
export function totalsOn(birth, asOn) {
    const age = ageOn(birth, asOn);
    if (!age) return null;
    const days = diffDays(birth, asOn);
    return { days, weeks: Math.floor(days / 7), months: age.years * 12 + age.months, hours: days * 24 };
}

/**
 * The next birthday on or after a date: { date, daysUntil, turning, weekday,
 * isToday, movedToFeb28 }. `turning` needs the birth year (null without it).
 * `birth` is { month, day } or a full birth date; `from` is "today".
 */
export function nextBirthday(birth, from) {
    if (!birth || !isValidDate({ year: 2000, month: birth.month, day: birth.day }) || !isValidDate(from)) return null;
    let date = birthdayInYear(birth, from.year);
    if (compareDates(date, from) < 0) date = birthdayInYear(birth, from.year + 1);
    const daysUntil = diffDays(from, date);
    const hasYear = Number.isInteger(birth.year);
    return {
        date,
        daysUntil,
        turning: hasYear ? date.year - birth.year : null,
        weekday: weekdayOf(date),
        isToday: daysUntil === 0,
        movedToFeb28: birth.month === 2 && birth.day === 29 && date.day === 28,
    };
}

/** The day a person turns 10,000 days old (birth + 10,000 days): { date, daysFromToday, isPast }. */
export function tenThousandthDay(birth, today) {
    const date = addDays(birth, 10_000);
    const daysFromToday = diffDays(today, date);
    return { date, daysFromToday, isPast: daysFromToday < 0 };
}

/** Milliseconds → { days, hours, minutes, seconds } (floored; 0 for a negative span). */
export function breakdownMs(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    return {
        days: Math.floor(total / 86_400),
        hours: Math.floor((total % 86_400) / 3600),
        minutes: Math.floor((total % 3600) / 60),
        seconds: total % 60,
    };
}

/** "1st", "2nd", "3rd", "11th", "21st" ... */
export function ordinal(n) {
    const v = Math.abs(n) % 100;
    if (v >= 11 && v <= 13) return `${n}th`;
    return `${n}${['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10] || 'th'}`;
}
