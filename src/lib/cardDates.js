/**
 * Calendar-day helpers for card dates.
 *
 * `birthdayDate` is stored as UTC midnight of the chosen calendar day, so it
 * must never be compared as an instant: 2026-11-01T00:00Z already reads as
 * "late yesterday" for a buyer in India at 05:30 on Nov 1. Compare calendar
 * days instead, in the app's primary market timezone, so the whole birthday
 * still counts as "today".
 */

const CARD_TIMEZONE = 'Asia/Kolkata';

export function calendarDay(date, timeZone = CARD_TIMEZONE) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    try {
        return new Intl.DateTimeFormat('en-CA', {
            timeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).format(d);
    } catch {
        return d.toISOString().slice(0, 10);
    }
}

/**
 * True while the occasion is today or still ahead. Undated cards stay
 * eligible because there is no occasion to be late for.
 */
export function isBirthdayRelevant(birthdayDate, now = new Date()) {
    if (!birthdayDate) return true;
    const day = calendarDay(birthdayDate);
    if (!day) return true;
    return calendarDay(now) <= day;
}

/* ── Free-card photo takedown ─────────────────────────────────────────────
   The date a free card's photos are taken down, computed from the REAL rule
   in src/app/api/cron/cleanup/route.js (keep the two in step):

     the cron runs daily at 04:00 UTC (worker.js CRON_ROUTES "0 4 * * *") and
     purges a card's photos when ALL of these hold at that run:
       - the card is free: plan null and isVip / isVipPro / isGroup all false
       - it has no reminderEmail (even an opted-out one keeps its photos)
       - createdAt < run - 7 days
       - birthdayDate is null, or birthdayDate < run - 7 days
     so the first run that can take them is the first 04:00 UTC strictly after
     max(createdAt + 7d, birthdayDate + 7d, now). */

export const FREE_MEDIA_DAYS = 7;
export const CLEANUP_HOUR_UTC = 4;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When the cleanup cron will take this card's photos down, as a Date, or null
 * when it never will (paid card, or a reminder email is saved). The caller
 * still checks the card has photos. A card already past its window gets the
 * next run, not a date in the past.
 *
 * `page` needs { createdAt, birthdayDate, reminderEmail, plan, isVip,
 * isVipPro, isGroup } as stored (a Prisma BirthdayPage row).
 */
export function photoTakedownAt(page, now = Date.now()) {
    if (!page) return null;
    if (page.isVip || page.isVipPro || page.isGroup || page.plan != null) return null;
    if (page.reminderEmail) return null;
    const created = new Date(page.createdAt).getTime();
    if (!Number.isFinite(created)) return null;
    let eligible = created + FREE_MEDIA_DAYS * DAY_MS;
    if (page.birthdayDate) {
        const birthday = new Date(page.birthdayDate).getTime();
        if (Number.isFinite(birthday)) eligible = Math.max(eligible, birthday + FREE_MEDIA_DAYS * DAY_MS);
    }
    const from = Math.max(eligible, now);
    const d = new Date(from);
    let run = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), CLEANUP_HOUR_UTC, 0, 0, 0);
    if (run <= from) run += DAY_MS;
    return new Date(run);
}
