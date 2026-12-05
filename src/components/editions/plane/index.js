'use client';

/**
 * Paper plane (Premiere opening): an airmail card showing the route from the
 * sender's city to the recipient's. Tap: the paper plane flies it, hops twice
 * on landing and folds out into the letter. The hero keeps the route and
 * says it in one line ("From Mumbai to Toronto · about 12,500 km"). With
 * fewer than two cities it flies a sweeping arc over paper clouds; two cities
 * under 30 km apart get a loop-the-loop and "From across town".
 *
 * Reads page.places ({ from, to }, each { n, lat, lng } or null) and
 * /editions/land.v1.json (Natural Earth land, about 22 KB gzip, fetched when
 * the gate mounts; without it the card flies over plain paper).
 * Reduced motion never loads this module for the gate: the poster
 * (public/editions/plane-poster.v1.css) crossfades.
 *
 * Budgets (gzip): <= 10 KB JS, <= 3 KB CSS, <= 2 KB poster CSS.
 * Loaded by EditionHost via registry.js.
 */

import { EDITION_HINTS } from '../registry';
import { PLANE_OPEN_MS, PlaneGate, PlaneHero } from './PlaneFlight';

const plane = {
    id: 'plane',
    hint: EDITION_HINTS.plane,
    needs: 'places',
    maxOpenMs: PLANE_OPEN_MS + 150,
    Gate: PlaneGate,
    Hero: PlaneHero,
};

export default plane;
