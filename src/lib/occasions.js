/**
 * Occasions beyond birthdays: the registry, their dates and the card rule.
 *
 * Pure (relative imports only): scripts, specs and client components can
 * import it. The "occasion cards" feature flag lives in features.js, not
 * here: the hubs always exist; only the card variant is flagged.
 *
 *   OCCASIONS[id] = { id, name, kind, look, emoji, when, promote }
 *     kind    'festival' | 'day' | 'life'
 *     look    the festival's own card look, free on that occasion's card (or null)
 *     when    { type:'fixed', month, day } | { type:'nth', month, weekday, n }
 *             | { type:'table', dates:{ 2027:'2027-10-29' }, approx } | null (evergreen)
 *             month is 1-12; weekday 0 = Sunday; n = 1 for the first such weekday
 *     promote { before, after } days a card/link is surfaced around the date, or null
 *
 * Dates are calendar dates (YYYY-MM-DD) and all arithmetic is UTC, so a date
 * never shifts with the server's time zone. Lunar dates are "expected" until
 * the moon is sighted (table.approx). Each December: check the table for the
 * year ahead and add it.
 */
import { occasionPath } from './i18n/locales.js';

const SEASON = (before, after = 1) => ({ before, after });

export const OCCASIONS = {
    anniversary: { id: 'anniversary', name: 'Anniversary', kind: 'life', look: null, emoji: '💞', when: null, promote: null },
    christmas: { id: 'christmas', name: 'Christmas', kind: 'festival', look: 'christmas', emoji: '🎄', when: { type: 'fixed', month: 12, day: 25 }, promote: SEASON(42) },
    'new-year': { id: 'new-year', name: 'New Year', kind: 'festival', look: 'newyear', emoji: '🎆', when: { type: 'fixed', month: 1, day: 1 }, promote: SEASON(35) },
    'valentines-day': { id: 'valentines-day', name: "Valentine's Day", kind: 'day', look: null, emoji: '💌', when: { type: 'fixed', month: 2, day: 14 }, promote: SEASON(28) },
    // Eid al-Fitr: the moon decides, so the date is "expected".
    eid: { id: 'eid', name: 'Eid', kind: 'festival', look: null, emoji: '🌙', when: { type: 'table', dates: { 2027: '2027-03-10' }, approx: true }, promote: SEASON(28) },
    holi: { id: 'holi', name: 'Holi', kind: 'festival', look: null, emoji: '🎨', when: { type: 'table', dates: { 2027: '2027-03-22' }, approx: false }, promote: SEASON(28) },
    'mothers-day': { id: 'mothers-day', name: "Mother's Day", kind: 'day', look: null, emoji: '🌷', when: { type: 'nth', month: 5, weekday: 0, n: 2 }, promote: SEASON(28) },
    'fathers-day': { id: 'fathers-day', name: "Father's Day", kind: 'day', look: null, emoji: '👔', when: { type: 'nth', month: 6, weekday: 0, n: 3 }, promote: SEASON(28) },
    // India's Friendship Day: the first Sunday of August.
    'friendship-day': { id: 'friendship-day', name: 'Friendship Day', kind: 'day', look: null, emoji: '🤝', when: { type: 'nth', month: 8, weekday: 0, n: 1 }, promote: SEASON(21) },
    'raksha-bandhan': { id: 'raksha-bandhan', name: 'Raksha Bandhan', kind: 'festival', look: null, emoji: '🪢', when: { type: 'table', dates: { 2027: '2027-08-17' }, approx: false }, promote: SEASON(35) },
    'teachers-day': { id: 'teachers-day', name: "Teachers' Day", kind: 'day', look: null, emoji: '📚', when: { type: 'fixed', month: 9, day: 5 }, promote: SEASON(21) },
    // Bhai Dooj (31 Oct 2027) is a section of the Diwali hub, so it is surfaced for 3 days after.
    diwali: { id: 'diwali', name: 'Diwali', kind: 'festival', look: 'diwali', emoji: '🪔', when: { type: 'table', dates: { 2027: '2027-10-29' }, approx: false }, promote: SEASON(42, 3) },
    wedding: { id: 'wedding', name: 'Wedding', kind: 'life', look: null, emoji: '💍', when: null, promote: null },
    graduation: { id: 'graduation', name: 'Graduation', kind: 'life', look: null, emoji: '🎓', when: null, promote: null },
    farewell: { id: 'farewell', name: 'Farewell', kind: 'life', look: null, emoji: '👋', when: null, promote: null },
    'get-well': { id: 'get-well', name: 'Get Well Soon', kind: 'life', look: null, emoji: '🌻', when: null, promote: null },
    'thank-you': { id: 'thank-you', name: 'Thank You', kind: 'life', look: null, emoji: '🙏', when: null, promote: null },
    congratulations: { id: 'congratulations', name: 'Congratulations', kind: 'life', look: null, emoji: '🎉', when: null, promote: null },
    retirement: { id: 'retirement', name: 'Retirement', kind: 'life', look: null, emoji: '🌅', when: null, promote: null },
};

export const OCCASION_IDS = Object.keys(OCCASIONS);

/** Every value a card's `occasion` may take (null/absent means birthday). */
export const CARD_OCCASIONS = ['birthday', ...OCCASION_IDS];

/** The hub URL of an occasion in a language. */
export function occasionHubPath(id, lang = 'en') {
    return occasionPath(lang, id);
}

const DAY_MS = 86_400_000;

function pad(n) {
    return String(n).padStart(2, '0');
}

function iso(year, month, day) {
    return `${year}-${pad(month)}-${pad(day)}`;
}

/** UTC calendar day of `now` (Date | ISO string | ms) as a day number. */
function dayNumber(now) {
    const d = now instanceof Date ? now : new Date(now);
    return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / DAY_MS);
}

function dayNumberOfIso(date) {
    const [y, m, d] = date.split('-').map(Number);
    return Math.floor(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** The occasion's date in a calendar year as YYYY-MM-DD, or null when it has none (or none known). */
export function dateInYear(id, year) {
    const when = OCCASIONS[id]?.when;
    if (!when) return null;
    if (when.type === 'fixed') return iso(year, when.month, when.day);
    if (when.type === 'nth') {
        const firstDow = new Date(Date.UTC(year, when.month - 1, 1)).getUTCDay();
        const first = 1 + ((when.weekday - firstDow + 7) % 7);
        return iso(year, when.month, first + 7 * (when.n - 1));
    }
    return when.dates?.[year] || null;
}

/** Whole days from today (UTC) to a YYYY-MM-DD date; negative once it has passed. */
export function daysUntil(date, now = new Date()) {
    return dayNumberOfIso(date) - dayNumber(now);
}

/**
 * The next time the occasion falls, today included: { date, approx } or null
 * (evergreen occasions, or a lunar table that has run out).
 */
export function nextOccurrence(id, now = new Date()) {
    const when = OCCASIONS[id]?.when;
    if (!when) return null;
    const today = dayNumber(now);
    const startYear = new Date(today * DAY_MS).getUTCFullYear();
    for (let year = startYear; year <= startYear + 3; year += 1) {
        const date = dateInYear(id, year);
        if (date && dayNumberOfIso(date) >= today) return { date, approx: when.type === 'table' && when.approx === true };
    }
    return null;
}

/** The most recent date before today (UTC), or null. */
function previousOccurrenceDate(id, now) {
    const today = dayNumber(now);
    const startYear = new Date(today * DAY_MS).getUTCFullYear();
    for (let year = startYear; year >= startYear - 1; year -= 1) {
        const date = dateInYear(id, year);
        if (date && dayNumberOfIso(date) < today) return date;
    }
    return null;
}

/** Dated occasions by next date: [{ id, date, approx }], at most n. */
export function upcoming(now = new Date(), n = 3) {
    return OCCASION_IDS
        .map((id) => ({ id, ...nextOccurrence(id, now) }))
        .filter((o) => o.date)
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id.localeCompare(b.id)))
        .slice(0, n)
        .map(({ id, date, approx }) => ({ id, date, approx }));
}

/**
 * Occasions surfaced right now (the home switcher, footer): their date is within
 * `promote.before` days ahead or `promote.after` days behind. [{ id, date, days }]
 * by date; `days` is days to go (negative after the date).
 */
export function inPromoWindow(now = new Date()) {
    const out = [];
    for (const id of OCCASION_IDS) {
        const promote = OCCASIONS[id].promote;
        if (!promote) continue;
        const next = nextOccurrence(id, now);
        const prev = previousOccurrenceDate(id, now);
        const nextDays = next ? daysUntil(next.date, now) : null;
        const prevDays = prev ? daysUntil(prev, now) : null;
        if (nextDays !== null && nextDays <= promote.before) out.push({ id, date: next.date, days: nextDays });
        else if (prevDays !== null && -prevDays <= promote.after) out.push({ id, date: prev, days: prevDays });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id.localeCompare(b.id)));
}
