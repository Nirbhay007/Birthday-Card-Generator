/**
 * Birthday Pass calendar helpers (isomorphic and pure: `now` is passed in, no
 * window or Node APIs, so they run in the browser and in plain node tests).
 *
 * A pass holder's cards carry a birthday as 'YYYY-MM-DD' (the day the owner
 * picked; GET /api/pass/status sends exactly that). From those we build:
 *   upcomingBirthdays(cards, now)      the list on /pass, soonest first
 *   buildBirthdayCalendar(cards, opts) an .ics file: one yearly all-day event
 *                                      per card with a reminder 3 days before
 *
 * The reminder is real: every event carries a VALARM, so it fires from the
 * buyer's own calendar app once they add the file. Nothing is sent from our
 * side, and the page says so.
 */

export const REMINDER_DAYS = 3;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY_MS = 24 * 60 * 60 * 1000;

/** { y, m, d } of 'YYYY-MM-DD', or null when it is not a real calendar day. */
export function parseYmd(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof value === 'string' ? value : '');
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    const probe = new Date(Date.UTC(y, m - 1, d));
    if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) return null;
    return { y, m, d };
}

const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Today in the viewer's own calendar, as UTC midnight (so day maths has no DST drift). */
function todayUtc(now) {
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * The next time this birthday falls, today included.
 * A 29 February birthday lands on 28 February in a common year.
 * → { date: 'YYYY-MM-DD', daysAway: 0.. } | null
 */
export function nextBirthday(ymd, now = new Date()) {
    const born = parseYmd(ymd);
    if (!born) return null;
    const today = todayUtc(now);
    const todayYear = new Date(today).getUTCFullYear();
    const occurrence = (year) => {
        const day = born.m === 2 && born.d === 29 && !isLeap(year) ? 28 : born.d;
        return Date.UTC(year, born.m - 1, day);
    };
    let at = occurrence(todayYear);
    if (at < today) at = occurrence(todayYear + 1);
    return { date: new Date(at).toISOString().slice(0, 10), daysAway: Math.round((at - today) / DAY_MS) };
}

/** '12 March' from 'YYYY-MM-DD'. */
export function dayMonthLabel(ymd) {
    const p = parseYmd(ymd);
    return p ? `${p.d} ${MONTHS[p.m - 1]}` : '';
}

/** '5 December 2027' from an ISO timestamp, in the viewer's own calendar. '' when it is not a date. */
export function formatLongDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** 'today' | 'tomorrow' | 'in 12 days' | 'in 5 weeks' | 'in 3 months' */
export function daysAwayLabel(daysAway) {
    if (daysAway <= 0) return 'today';
    if (daysAway === 1) return 'tomorrow';
    if (daysAway < 14) return `in ${daysAway} days`;
    if (daysAway < 60) return `in ${Math.round(daysAway / 7)} weeks`;
    return `in ${Math.round(daysAway / 30)} months`;
}

/**
 * cards: [{ id, recipientName, birthdayDate }] → the dated ones, soonest first:
 * [{ id, name, birthday, next, daysAway, dayMonth, away }]. Cards with no birthday
 * are returned separately so the page can say "no date set" instead of hiding them.
 */
export function upcomingBirthdays(cards, now = new Date()) {
    const dated = [];
    const undated = [];
    for (const card of Array.isArray(cards) ? cards : []) {
        if (!card || typeof card.id !== 'string') continue;
        const name = String(card.recipientName || '').trim() || 'A card';
        const next = nextBirthday(card.birthdayDate, now);
        if (!next) {
            undated.push({ id: card.id, name });
            continue;
        }
        dated.push({
            id: card.id,
            name,
            birthday: card.birthdayDate,
            next: next.date,
            daysAway: next.daysAway,
            dayMonth: dayMonthLabel(card.birthdayDate),
            away: daysAwayLabel(next.daysAway),
        });
    }
    dated.sort((a, b) => a.daysAway - b.daysAway || a.name.localeCompare(b.name));
    return { dated, undated };
}

/* ── .ics ────────────────────────────────────────────────────────────────── */

/** RFC 5545 TEXT escaping. */
function icsText(value) {
    return String(value)
        .replace(/\\/g, '\\\\')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,')
        .replace(/\r?\n/g, '\\n');
}

/** Fold a content line at 75 octets (UTF-8 aware: never splits a character). */
function fold(line) {
    const encoder = new TextEncoder();
    if (encoder.encode(line).length <= 75) return line;
    const out = [];
    let current = '';
    let bytes = 0;
    // The first line holds 75 octets; each continuation starts with a space, leaving 74.
    let limit = 75;
    for (const ch of line) {
        const size = encoder.encode(ch).length;
        if (bytes + size > limit) {
            out.push(current);
            current = ' ';
            bytes = 1;
            limit = 75;
        }
        current += ch;
        bytes += size;
    }
    out.push(current);
    return out.join('\r\n');
}

const compact = (ymd) => ymd.replace(/-/g, '');

function addDay(ymd) {
    const p = parseYmd(ymd);
    return new Date(Date.UTC(p.y, p.m - 1, p.d) + DAY_MS).toISOString().slice(0, 10);
}

function stamp(now) {
    return now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

/**
 * buildBirthdayCalendar(cards, { origin, now }) → the .ics text, or '' when no card has a birthday.
 *
 * One all-day event per card, repeating every year (a 29 February birthday uses
 * "last day of February", so it lands on the 28th in a common year). The UID is
 * stable per card, so adding the file again later updates the events instead of
 * duplicating them. The alarm fires at 9:00 local time, REMINDER_DAYS before.
 */
export function buildBirthdayCalendar(cards, { origin = '', now = new Date() } = {}) {
    const { dated } = upcomingBirthdays(cards, now);
    if (!dated.length) return '';
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//BirthdayGen//Birthday Pass//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'X-WR-CALNAME:Birthdays from BirthdayGen',
    ];
    for (const item of dated) {
        const born = parseYmd(item.birthday);
        const leapDay = born.m === 2 && born.d === 29;
        const link = origin ? `${origin}/b/${item.id}` : '';
        const title = `${item.name}'s birthday`;
        lines.push(
            'BEGIN:VEVENT',
            `UID:bday-${item.id}@birthdaygen`,
            `DTSTAMP:${stamp(now)}`,
            `DTSTART;VALUE=DATE:${compact(item.next)}`,
            `DTEND;VALUE=DATE:${compact(addDay(item.next))}`,
            leapDay ? 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1' : 'RRULE:FREQ=YEARLY',
            `SUMMARY:${icsText(title)}`,
            `DESCRIPTION:${icsText(link ? `Their BirthdayGen card: ${link}` : 'Made with BirthdayGen')}`,
            ...(link ? [`URL:${link}`] : []),
            'TRANSP:TRANSPARENT',
            'BEGIN:VALARM',
            'ACTION:DISPLAY',
            `DESCRIPTION:${icsText(`${title} is in ${REMINDER_DAYS} days`)}`,
            // 3 days and 0 hours before midnight of the day, minus 9 hours: 9:00 AM, three days before.
            `TRIGGER:-P${REMINDER_DAYS - 1}DT15H`,
            'END:VALARM',
            'END:VEVENT',
        );
    }
    lines.push('END:VCALENDAR');
    return `${lines.map(fold).join('\r\n')}\r\n`;
}
