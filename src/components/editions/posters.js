/**
 * The poster: one still frame per opening, the first thing every card with an
 * opening shows. It is the server-rendered gate (GiftGateStatic `opening`),
 * the loading state while the opening's chunk arrives, and the 'still' frame
 * for reduced motion, so all three look the same.
 *
 *   <span class="ed-poster ed-poster--{id}" aria-hidden>
 *     <span class="ed-poster-art" />        (--ed-photo on the root for stardust)
 *     <span class="ed-poster-name">Maya</span>
 *     <span class="ed-poster-meta">Made only for Maya · 12 Dec 2026</span>
 *   </span>
 *   + <link rel="stylesheet" href="/editions/{id}-poster.v1.css" precedence="edition">
 *
 * React 19 hoists that link into <head> and de-duplicates it, so the poster
 * CSS (<= 2 KB gz per opening) is only fetched by cards that use the opening.
 * The root carries data-big (the age, else the first letter), --ed-big (its
 * length) and --ed-chars (the longest word of the name) for the poster CSS to
 * draw with. `kicker` is the greeting an occasion card prints where a birthday
 * card says "Happy Birthday" (e.g. "Merry Christmas"): it becomes data-kicker,
 * which a poster stylesheet reads with `content: attr(data-kicker)`; without it
 * the attribute is absent and the stylesheet keeps its own text. It defaults to
 * the card's own greeting (occasionCopy.js posterKicker), so every poster of an
 * occasion card, on the server and inside an opening, agrees.
 * Spans, not divs, because the poster sits inside the gate's <button>.
 *
 * Server-compatible and hook-free. Keep it tiny: it ships on every card.
 */

import { Suspense } from 'react';
import { EDITION_MODULE_IDS } from './registry';
import { posterKicker } from '@/lib/occasionCopy';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'YYYY-MM-DD' → '12 Dec 2026'. Own formatter: Intl differs between Node and browsers (hydration). '' when absent or invalid. */
export function formatDay(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(typeof value === 'string' ? value : '');
    if (!m || +m[2] < 1 || +m[2] > 12) return '';
    return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
}

/** The small print under the art; the foil stamp, the plane's postmark. */
export function posterMeta(id, page) {
    const name = page?.recipientName || 'Friend';
    const day = formatDay(page?.birthdayDate);
    const tail = day ? ` · ${day}` : '';
    if (id === 'foil') return `Made only for ${name}${tail}`;
    if (id === 'plane') return `${(page?.places?.from?.n || 'Air mail').toUpperCase()}${tail}`;
    if (id === 'popup') return `A pop-up card for ${name}`;
    return `Made for ${name}`;
}

/** The photo as the poster's CSS background: cross-origin hosts go through Next's image route (384 px), as the stardust canvas reads them. */
function posterPhoto(url) {
    if (!/^https?:\/\//i.test(url) || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/i.test(url)) return url;
    return `/_next/image?url=${encodeURIComponent(url)}&w=384&q=75`;
}

/** First photo of a card's photos ([{ url } | 'url', ...]) as a URL string, or ''. */
export function firstPhotoUrl(photos) {
    const first = Array.isArray(photos) ? photos[0] : null;
    return (typeof first === 'string' ? first : first?.url) || '';
}

export function EditionPoster({ id, page, photoUrl = '', kicker = posterKicker(page) }) {
    if (!EDITION_MODULE_IDS.includes(id)) return null;
    const name = page?.recipientName || 'Friend';
    const age = Number(page?.age) > 0 ? String(page.age) : '';
    const big = age || Array.from(name)[0]?.toUpperCase() || '';
    const longest = Math.max(1, ...name.split(/[\s-]+/).map((word) => Array.from(word).length));
    const style = { '--ed-chars': longest, '--ed-big': Math.max(1, Array.from(big).length) };
    if (id === 'stardust' && photoUrl) style['--ed-photo'] = `url("${posterPhoto(photoUrl)}")`;
    return (
        <span className={`ed-poster ed-poster--${id}`} aria-hidden="true" style={style} data-big={big} data-kicker={kicker || undefined}>
            <Suspense fallback={null}>
                <link rel="stylesheet" href={`/editions/${id}-poster.v1.css`} precedence="edition" />
            </Suspense>
            <span className="ed-poster-art" />
            <span className="ed-poster-name">{name}</span>
            <span className="ed-poster-meta">{posterMeta(id, page)}</span>
        </span>
    );
}
