/**
 * The story scenes in one place, with no heavy imports (this file is safe in
 * the card's main bundle): when a scene applies, and how to load it.
 *
 *   SCENES.nightSky.eligible(clientPage)         Premiere card with birth details, unsealed
 *   SCENES.memoryLane.eligible(clientPage, photos)  VIP+ card with two or more dated photos
 *   SCENES.x.load()                              () => import(...) of the scene module
 *
 * `clientPage` is the page from buildClientPage ({ ent, born, sealed, ... });
 * `photos` are client photos ({ id, url, year?, month?, caption? }).
 * The card mounts a scene with dynamic(() => import('./NightSkyScene'), { ssr: false })
 * or warms it with load() while idle.
 */

import { splitLanePhotos } from '@/lib/memoryLane';

export const SCENES = {
    nightSky: {
        id: 'nightSky',
        eligible: (clientPage) => !!(clientPage?.ent?.nightSky && clientPage.born && !clientPage.sealed),
        load: () => import('./NightSkyScene'),
    },
    memoryLane: {
        id: 'memoryLane',
        eligible: (clientPage, photos) => !!clientPage?.ent?.memoryLane && splitLanePhotos(photos, true).on,
        load: () => import('./MemoryLaneScene'),
    },
};
