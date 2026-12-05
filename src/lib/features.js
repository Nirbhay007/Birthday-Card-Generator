/**
 * Feature flags for the features that need infrastructure the owner sets up
 * separately (queue, buckets, Durable Objects, third-party accounts).
 *
 * Off in production builds until the matching NEXT_PUBLIC_* variable is '1';
 * on in `next dev` and QA (NODE_ENV is not 'production'). An explicit '0' turns
 * a flag off even in dev, so the "flags off" experience can be tested.
 * NEXT_PUBLIC_* values are inlined at build time, so the same file works in
 * server and client code. With a flag off nothing renders and no route or
 * binding is touched.
 *
 * Openings, the memory lane and the night sky need no external infrastructure
 * and have no flag.
 */

const DEV = process.env.NODE_ENV !== 'production';

function flag(value) {
    if (value === '1') return true;
    if (value === '0') return false;
    return DEV;
}

/** "Their song": NEXT_PUBLIC_SONGS (runtime kill switch: SONGS_PAUSED=1). */
export const SONGS_LIVE = flag(process.env.NEXT_PUBLIC_SONGS);

/** Reaction replay (private R2 bucket REACTIONS): NEXT_PUBLIC_REACTIONS. */
export const REACTIONS_LIVE = flag(process.env.NEXT_PUBLIC_REACTIONS);

/** Live party room (PartyRoom Durable Object): NEXT_PUBLIC_PARTY. */
export const PARTY_LIVE = flag(process.env.NEXT_PUBLIC_PARTY);

/** Occasion cards beyond birthdays (Christmas, Diwali, ...): NEXT_PUBLIC_OCCASION_CARDS. */
export const OCCASION_CARDS_ENABLED = flag(process.env.NEXT_PUBLIC_OCCASION_CARDS);
