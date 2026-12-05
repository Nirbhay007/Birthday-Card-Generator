/**
 * Fire-and-forget product analytics.
 *
 * Keep this payload PII-free. The API allowlists the event names and never
 * stores cookies or IPs. `keepalive` lets an event sent during a navigation
 * (or right before a checkout redirect) still land.
 *
 * track(event, { path?, amount?, currency?, cardId?, label? })
 *   amount    MINOR units (paise / cents), an integer; send `currency` with it.
 *             (The donation event pay_click keeps whole rupees.)
 *   currency  'INR' | 'USD'
 *   cardId    the card an event is about (join key; not PII)
 *   label     short tag, ≤ 40 chars of [a-z0-9_:-] (a plan, an entry point)
 * A random per-tab `sessionId` (sessionStorage, never leaves the tab session)
 * is attached to every event so one visitor's steps can be joined.
 */
const SESSION_KEY = 'bgen-sid';

function randomId() {
    try {
        const bytes = new Uint8Array(12);
        crypto.getRandomValues(bytes);
        return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
        return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
    }
}

/** The per-tab analytics session id, or '' when storage is unavailable. */
export function getTrackSessionId() {
    if (typeof window === 'undefined') return '';
    try {
        let id = window.sessionStorage.getItem(SESSION_KEY);
        if (!id) {
            id = randomId();
            window.sessionStorage.setItem(SESSION_KEY, id);
        }
        return id;
    } catch {
        return '';
    }
}

export function track(event, extra = {}) {
    if (typeof window === 'undefined') return;
    try {
        // Callers may override `path` to group events that happen on a
        // per-card URL (e.g. '/b/[id]') instead of creating one analytics
        // bucket per card id. Invalid overrides fall back to the real path.
        const { path: pathOverride, ...rest } = extra;
        const path = typeof pathOverride === 'string' && pathOverride.startsWith('/')
            ? pathOverride
            : window.location.pathname;
        const sessionId = getTrackSessionId();
        const body = JSON.stringify({ event, path, ...(sessionId ? { sessionId } : {}), ...rest });
        fetch('/api/support/track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body,
            keepalive: true,
        }).catch(() => { });
    } catch { }
}
