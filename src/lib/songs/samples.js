/**
 * "Their song": the genre samples ("Sample" buttons in the studio and on /songs).
 *
 * A sample is a short pre-made clip that shows a STYLE. It is never somebody's
 * song, and the UI labels it "Sample". Nothing here is invented: the list is
 * empty until real clips exist, and with no clip for a genre no Sample button
 * is drawn for it (the style cards still work).
 *
 * To add one: make a 10-20 second clip (a real render of that style, from the
 * same provider the songs use), drop it in public/songs/samples/<id>.mp3 (the
 * file is served by the static assets, with the site's long cache) and list it:
 *
 *   { id: 'bollywood', genre: 'bollywood', src: '/songs/samples/bollywood.mp3', durationSec: 14 }
 *
 * `genre` is one of bollywood | acoustic | pop | lofi | kids | sufi. One sample
 * per genre is plenty; the first one listed wins.
 *
 * Pure: no imports.
 */

/** @type {Array<{ id: string, genre: string, src: string, durationSec?: number }>} */
export const SAMPLES = [];

/** The sample for a genre, or null. */
export function sampleFor(genre, list = SAMPLES) {
    return list.find((s) => s.genre === genre && typeof s.src === 'string' && s.src.startsWith('/')) || null;
}

/** True when at least one sample exists. */
export function hasSamples(list = SAMPLES) {
    return list.some((s) => typeof s.src === 'string' && s.src.startsWith('/'));
}
