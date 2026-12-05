/**
 * Small pure helpers for the live party UI: wording, colours, clock and
 * backoff maths. No imports, no React, so they run in Node tests.
 */

/** Participant colour index 0-11 (protocol k) → a CSS colour that reads on cards of every look. */
export function partyColor(k) {
    const index = Number.isInteger(k) ? ((k % 12) + 12) % 12 : 0;
    return `hsl(${index * 30 + 8} 78% 52%)`;
}

/**
 * The gate's live line for a status { count, names }: count excludes the
 * recipient. 1: "Meera is here live"; 2-3: all names; more: two names and
 * "N others". Returns '' when nobody is here.
 */
export function liveLine({ count = 0, names = [] } = {}) {
    const people = names.filter((name) => typeof name === 'string' && name.trim()).slice(0, 3);
    const total = Math.max(Number.isInteger(count) ? count : 0, people.length);
    if (total <= 0) return '';
    if (people.length === 0) return total === 1 ? '1 friend is here live' : `${total} friends are here live`;
    if (total === 1) return `${people[0]} is here live`;
    if (total <= 3 || people.length < 2) {
        const shown = people.slice(0, total);
        return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]} are here live`;
    }
    const others = total - 2;
    return `${people[0]}, ${people[1]} and ${others} other${others === 1 ? '' : 's'} are here live`;
}

/** 'Meera', 'Meera and Kabir', 'Meera and 3 others' for a join announcement. */
export function joinedLine(names) {
    const list = names.filter(Boolean);
    if (list.length === 0) return '';
    if (list.length === 1) return `${list[0]} joined`;
    if (list.length === 2) return `${list[0]} and ${list[1]} joined`;
    return `${list[0]} and ${list.length - 1} others joined`;
}

/**
 * The best clock offset (server minus client, ms) from ping samples
 * [{ sent, received, server }] (sent/received are client times). The sample
 * with the lowest round trip is the most trustworthy; the server's reading is
 * taken to be the middle of that trip. → { offset, rtt } or null.
 */
export function clockFromPings(samples) {
    let best = null;
    for (const sample of samples) {
        const rtt = sample.received - sample.sent;
        if (!Number.isFinite(rtt) || rtt < 0 || !Number.isFinite(sample.server)) continue;
        if (!best || rtt < best.rtt) best = { rtt, offset: sample.server - (sample.sent + rtt / 2) };
    }
    return best;
}

const BACKOFF_MS = [1000, 2000, 4000, 8000, 15000];

/** Reconnect delay for attempt 0, 1, 2 ...: 1/2/4/8/15 s, then 15 s, each ±30%. */
export function backoffDelay(attempt, random = Math.random) {
    const base = BACKOFF_MS[Math.min(Math.max(0, attempt), BACKOFF_MS.length - 1)];
    return Math.round(base * (0.7 + random() * 0.6));
}

const dayFormat = { day: 'numeric', month: 'short' };
const timeFormat = { hour: 'numeric', minute: '2-digit' };

/** "10:00 PM, 14 Dec" in the viewer's own time zone; '' for a bad date. */
export function formatWhen(iso, locale) {
    const ms = new Date(iso).getTime();
    if (!Number.isFinite(ms)) return '';
    try {
        const at = new Date(ms);
        return `${new Intl.DateTimeFormat(locale, timeFormat).format(at)}, ${new Intl.DateTimeFormat(locale, dayFormat).format(at)}`;
    } catch {
        return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    }
}

/** The text a nickname may be saved as on this device (never sent anywhere but the join call). */
export const NAME_KEYS = ['bgen_party_name', 'bgen_wish_name'];

export function readSavedName(storage) {
    try {
        for (const key of NAME_KEYS) {
            const value = (storage || window.localStorage).getItem(key);
            if (value && value.trim()) return value.trim().slice(0, 20);
        }
    } catch {
        // private mode
    }
    return '';
}

export function saveName(name, storage) {
    try {
        (storage || window.localStorage).setItem(NAME_KEYS[0], name);
    } catch {
        // private mode: they type it again next time
    }
}

/** A device id for the room (see the join route's `sid`): stable per card and role, never shown. */
export function readSid(cardId, role, storage) {
    try {
        const value = (storage || window.localStorage).getItem(`bgen_party_sid_${cardId}_${role}`);
        return value && /^[A-Za-z0-9_-]{8,40}$/.test(value) ? value : '';
    } catch {
        return '';
    }
}

export function saveSid(cardId, role, sid, storage) {
    try {
        (storage || window.localStorage).setItem(`bgen_party_sid_${cardId}_${role}`, sid);
    } catch {
        // a new id next time: the old socket just times out
    }
}

/** 'off' (no window), 'before', 'open' or 'after' for a party window { opensAt, closesAt } at `now` (ms). */
export function windowPhase(win, now) {
    if (!win) return 'off';
    const opens = win.opensAt ? Date.parse(win.opensAt) : NaN;
    const closes = win.closesAt ? Date.parse(win.closesAt) : NaN;
    if (Number.isFinite(opens) && now < opens) return 'before';
    if (Number.isFinite(closes) && now >= closes) return 'after';
    return 'open';
}

/** The next moment (ms) the window changes phase after `now`, or null. */
export function nextBoundary(win, now) {
    if (!win) return null;
    const edges = [win.opensAt, win.closesAt].map((iso) => (iso ? Date.parse(iso) : NaN)).filter((ms) => Number.isFinite(ms) && ms > now);
    return edges.length ? Math.min(...edges) : null;
}
