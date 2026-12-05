/**
 * The openings (editions) that have a module, and how to load one.
 *
 * Light on purpose: BirthdayExperience imports it statically (budget: registry
 * + poster markup <= 1.5 KB gz on every card), so it holds ids, copy and
 * loaders only. Each opening's code is its own chunk, fetched when a card that
 * uses it reaches the gate; classic (Gift box) cards load none of it.
 *
 * An opening module is the default export of ./<id>/index.js:
 *
 *   {
 *     id, hint, maxOpenMs,
 *     needs,        // 'photo' | 'places' | 'sensors' | null
 *     Gate({ page, photos, quality, phase, onDone }),   // phase: 'idle' | 'opening'
 *     GateExtras?({ page, quality }),                   // outside the button, e.g. the tilt chip
 *     Hero?({ page, photos, quality, onReplay }),
 *     Effects?({ page, quality }),                      // open stage: anchors + moments only
 *   }
 *
 * `hint` must equal EDITION_HINTS[id]; the host shows the registry's copy
 * until the module has loaded, so the pill never changes text.
 */

/** Openings with a module; 'classic' (the Gift box) has none. Order = plan order. */
export const EDITION_MODULE_IDS = ['popup', 'foil', 'plane', 'stardust'];

/** All five, as entitlements.js EDITION_IDS names them (kept apart so this file stays dependency-free). */
export const EDITION_IDS = ['classic', ...EDITION_MODULE_IDS];

/** The pill under the opening ("Tap the gift" is the Gift box's own). */
export const EDITION_HINTS = {
    popup: 'Tap the card',
    foil: 'Tap the card',
    plane: 'Tap to send it',
    stardust: 'Tap the photo',
};

/** Openings that need WebGL; without it they run at 'lite' (capability.js). */
export const EDITION_WEBGL = { stardust: true };

/**
 * Openings driven by the tilt of the phone. The host starts the sensors at
 * mount and writes --ed-tx / --ed-ty (-1..1) on the gate, and on the hero
 * once the card is open; their modules just use the variables.
 */
export const EDITION_SENSORS = { popup: true, foil: true };

/** id → () => import('./<id>'): one chunk per opening, fetched only by a card that uses it. */
export const EDITION_LOADERS = {
    popup: () => import('./popup'),
    foil: () => import('./foil'),
    plane: () => import('./plane'),
    stardust: () => import('./stardust'),
};

/** → the id when `value` names an opening with a module, else null (classic, null, unknown). */
export function editionId(value) {
    return EDITION_MODULE_IDS.includes(value) ? value : null;
}

const loaded = new Map();
const pending = new Map();

/** The module if it is already loaded, else null (synchronous: no flash on the open stage). */
export function peekEdition(id) {
    return loaded.get(id) || null;
}

/** Load (once) and resolve an opening's module. Rejects for unknown ids and chunk errors; a retry is allowed. */
export function loadEdition(id) {
    const loader = EDITION_LOADERS[id];
    if (!loader) return Promise.reject(new Error(`Unknown opening: ${id}`));
    if (loaded.has(id)) return Promise.resolve(loaded.get(id));
    let promise = pending.get(id);
    if (!promise) {
        promise = loader()
            .then((mod) => {
                const edition = mod?.default || mod;
                loaded.set(id, edition);
                return edition;
            })
            .finally(() => pending.delete(id));
        pending.set(id, promise);
    }
    return promise;
}

/** Fetch the chunk ahead of the tap (idle time); errors are the gate's to handle later. */
export function preloadEdition(id) {
    if (!editionId(id)) return;
    loadEdition(id).catch(() => { });
}
