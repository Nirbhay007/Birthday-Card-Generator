/**
 * When a card's live party room is open. Pure; no imports (the worker, route
 * handlers and specs all use it).
 *
 *   With a Premiere opening time (revealAt): 2 hours before to 24 hours after.
 *   Else with a birthday date: that date's UTC midnight minus 14 hours to plus
 *   38 hours, which covers the birthday in every time zone (UTC+14 to UTC-12)
 *   with two hours to spare.
 *   Else (no date): open any time; the room itself lasts 3 hours.
 */

const HOUR_MS = 60 * 60 * 1000;

/** How long a room with no date stays open once the first person joins. */
export const PARTY_ANYTIME_SESSION_MS = 3 * HOUR_MS;
/** An empty room closes after this long. */
export const PARTY_EMPTY_CLOSE_MS = 10 * 60 * 1000;

function toMs(value) {
    if (!value) return null;
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? ms : null;
}

/**
 * page ({ revealAt, birthdayDate }) → { opensAt, closesAt }, each an ISO
 * string, or null for "no bound". Always an object: whether a card has a
 * party at all is decided by the plan and the card's switch, not here.
 */
export function partyWindow(page) {
    const reveal = toMs(page?.revealAt);
    if (reveal !== null) {
        return { opensAt: new Date(reveal - 2 * HOUR_MS).toISOString(), closesAt: new Date(reveal + 24 * HOUR_MS).toISOString() };
    }
    const date = toMs(page?.birthdayDate);
    if (date !== null) {
        const d = new Date(date);
        const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
        return { opensAt: new Date(midnight - 14 * HOUR_MS).toISOString(), closesAt: new Date(midnight + 38 * HOUR_MS).toISOString() };
    }
    return { opensAt: null, closesAt: null };
}

/** Is `now` inside the window? A missing bound is open on that side. */
export function isPartyOpen(win, now = Date.now()) {
    if (!win) return false;
    const opens = toMs(win.opensAt);
    const closes = toMs(win.closesAt);
    return (opens === null || now >= opens) && (closes === null || now < closes);
}
