'use client';

/**
 * Stardust (Premiere opening): their photo bursts into stardust and comes
 * back as the message begins. Tap: the portrait explodes in a curl-swirl
 * (900 ms); the open stage mounts and the dust converges into a gold
 * porthole (1.1 s), then crossfades to the real photo. No photo or an
 * unreadable one: their name is the dust instead.
 *
 * Raw WebGL1 points at 'full' (about 13k particles, one draw call), canvas2D
 * at 'lite' (about 3k), and a plain poster crossfade for reduced motion
 * (EditionHost). No library.
 *
 * Budgets (gzip): <= 12 KB JS, <= 3 KB CSS, <= 2 KB poster CSS.
 * Loaded by EditionHost via registry.js.
 */

import { EDITION_HINTS } from '../registry';
import { STARDUST_OPEN_MS, StardustGate, StardustHero } from './Stardust';

const stardust = {
    id: 'stardust',
    hint: EDITION_HINTS.stardust,
    needs: 'photo',
    maxOpenMs: STARDUST_OPEN_MS + 100,
    Gate: StardustGate,
    Hero: StardustHero,
};

export default stardust;
