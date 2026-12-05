/**
 * A pretend live party for the owner's rehearsal (?rehearse=group) and the
 * /demo/group card: three labelled "pretend friends" who wave their pointers,
 * send emoji and cheer when the gift opens and the candles go out. Entirely
 * client-side: no network, no room, no stored name.
 *
 * It speaks the same room-to-client frames as the real room (party/protocol.js:
 * hi, j, C, E, F, O/B-triggered cheers, S, P), so PartyLayer cannot tell the
 * difference. Participants carry `sim: 1`, which the UI turns into a
 * "(pretend)" label wherever a name is shown.
 *
 * Pure: timers and the clock are injected, so it runs in Node tests.
 */

export const PRETEND_FRIENDS = Object.freeze([
    Object.freeze({ p: 1, n: 'Meera', r: 'h', s: 0, k: 3, sim: 1 }),
    Object.freeze({ p: 2, n: 'Kabir', r: 'g', s: 0, k: 7, sim: 1 }),
    Object.freeze({ p: 3, n: 'Anya', r: 'g', s: 0, k: 10, sim: 1 }),
]);

/** A fourth friend who walks in a few seconds after you, to show a join. */
const LATE_FRIEND = Object.freeze({ p: 4, n: 'Rohan', r: 'g', s: 0, k: 1, sim: 1 });

// Stand-ins for a pretend friend who happens to share the viewer's name.
const SPARE_NAMES = ['Isha', 'Dev', 'Tara'];

/**
 * The pretend friends for a viewer called `name`: none of them shares it
 * (a "Meera" at Meera's own party would read as a bug, not a pretend friend).
 * → { friends, late }
 */
export function pretendCast(name) {
    const taken = String(name || '').trim().toLowerCase();
    const spare = SPARE_NAMES.filter((candidate) => candidate.toLowerCase() !== taken);
    let next = 0;
    const swap = (friend) => (friend.n.toLowerCase() === taken ? { ...friend, n: spare[next++] } : friend);
    return { friends: PRETEND_FRIENDS.map(swap), late: swap(LATE_FRIEND) };
}

/** What the gate's live line shows in a preview (same shape as /api/party/{id}/status). */
export function simulatedStatus(name) {
    const { friends } = pretendCast(name);
    return { live: true, count: friends.length, names: friends.map((friend) => friend.n), star: false };
}

/** The seat the viewer takes in a preview: the crown seat, like the real recipient. */
export const SIMULATED_ME_ID = 9;

const MAX_AMBIENT_MS = 5 * 60 * 1000;
const CURSOR_EVERY_MS = 150;
const SING_LEAD_MS = 3000;

export function createSimulatedParty({
    name = 'You',
    onMessage,
    pointers = true,
    setTimer = (fn, ms) => setTimeout(fn, ms),
    clearTimer = (id) => clearTimeout(id),
    now = Date.now,
    random = Math.random,
} = {}) {
    const handles = new Set();
    let closed = false;
    let ambientStop = 0;
    let started = false;
    let sang = false;
    const cast = pretendCast(name);
    let people = [...cast.friends];

    const later = (fn, ms) => {
        const id = setTimer(() => {
            handles.delete(id);
            if (!closed) fn();
        }, ms);
        handles.add(id);
        return id;
    };
    const emit = (msg) => {
        if (!closed) onMessage?.(msg);
    };
    const pick = () => people[Math.floor(random() * people.length)] || people[0];
    const guests = () => people.filter((person) => person.r === 'g');
    const cheer = (kinds) => {
        kinds.forEach(([delay, frame]) => later(() => emit(frame), delay));
    };

    // Smooth, repeatable drift: no state, just the clock.
    const cursorAt = (person, t) => {
        const phase = person.p * 1.7;
        return [
            person.p,
            Math.round((0.5 + 0.38 * Math.sin(t / 2300 + phase)) * 1000) / 1000,
            Math.round((0.38 + 0.26 * Math.sin(t / 3100 + phase * 1.3)) * 1000) / 1000,
        ];
    };

    const moveCursors = () => {
        if (closed || now() >= ambientStop) return;
        emit({ t: 'C', u: people.map((person) => cursorAt(person, now())) });
        later(moveCursors, CURSOR_EVERY_MS);
    };

    const chatter = () => {
        if (closed || now() >= ambientStop) return;
        const who = pick();
        const roll = random();
        if (roll < 0.55) emit({ t: 'E', p: who.p, k: Math.floor(random() * 8) });
        else if (roll < 0.8) emit({ t: 'F', p: who.p });
        later(chatter, 3200 + Math.floor(random() * 2200));
    };

    return {
        /** The room's first frame, a moment after "connecting". */
        start() {
            if (started || closed) return;
            started = true;
            later(() => {
                ambientStop = now() + MAX_AMBIENT_MS;
                emit({
                    t: 'hi',
                    me: { p: SIMULATED_ME_ID, n: name, r: 'g', s: 1, k: 5, sim: 0 },
                    peers: people,
                    now: now(),
                    cl: now() + 2 * 60 * 60 * 1000,
                    opened: false,
                    blown: false,
                    sing: null,
                });
                if (pointers) later(moveCursors, CURSOR_EVERY_MS);
                later(chatter, 2600);
                later(() => {
                    people = [...people, cast.late];
                    emit({ t: 'j', u: cast.late });
                }, 7000);
            }, 350);
        },

        /** What the viewer does; the pretend friends react the way real ones would. */
        send(msg) {
            if (closed || !msg) return false;
            switch (msg.t) {
                case 'p':
                    emit({ t: 'P', c: msg.c, s: now() });
                    break;
                case 'o': {
                    const [a, b] = guests();
                    cheer([
                        [500, { t: 'E', p: (a || pick()).p, k: 3 }],
                        [850, { t: 'F', p: (b || pick()).p }],
                        [1200, { t: 'E', p: PRETEND_FRIENDS[0].p, k: 0 }],
                    ]);
                    break;
                }
                case 'b':
                    cheer([
                        [300, { t: 'F', p: PRETEND_FRIENDS[1].p }],
                        [650, { t: 'E', p: PRETEND_FRIENDS[2].p, k: 4 }],
                        [1000, { t: 'F', p: PRETEND_FRIENDS[0].p }],
                    ]);
                    if (!sang) {
                        sang = true;
                        // The pretend host starts "Happy Birthday" once, so the preview shows singing together.
                        later(() => emit({ t: 'S', at: now() + SING_LEAD_MS }), 2600);
                    }
                    break;
                case 'e':
                    later(() => emit({ t: 'E', p: pick().p, k: Math.floor(random() * 8) }), 600);
                    break;
                case 'f':
                    later(() => emit({ t: 'F', p: pick().p }), 500);
                    break;
                default:
                    return false;
            }
            return true;
        },

        close() {
            closed = true;
            handles.forEach(clearTimer);
            handles.clear();
        },

        serverNow: () => now(),
    };
}
