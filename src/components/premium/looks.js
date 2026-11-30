/**
 * Premium looks (per-gift palettes) for the "Look and sound" step. The look
 * travels in the magic link as ?theme=<id> (ids are frozen: links already
 * sent must keep working). 'midnight' is the default velvet candlelight room;
 * the others repaint the universe through main[data-ptheme] in premium.css.
 * `keepsake` maps each look to a KeepsakeCard / film palette.
 */

export const PTHEMES = [
    { id: 'midnight', label: 'Candlelight', swatch: 'linear-gradient(135deg,#120E0C 30%,#3a2a1c 70%,#F2C14E)', keepsake: 'gold' },
    { id: 'aurora', label: 'Emerald Aurora', swatch: 'linear-gradient(135deg,#04261b,#34d399)', keepsake: 'aurora' },
    { id: 'rose', label: 'Rose Wine', swatch: 'linear-gradient(135deg,#3b0a22,#fb7185)', keepsake: 'rose' },
    { id: 'ocean', label: 'Starlight Cyan', swatch: 'linear-gradient(135deg,#04263b,#38bdf8)', keepsake: 'cyan' },
    { id: 'sunset', label: 'Ember Sunset', swatch: 'linear-gradient(135deg,#3a1503,#fb923c)', keepsake: 'sunset' },
];

export const PTHEME_IDS = PTHEMES.map((t) => t.id);

export function getPTheme(id) {
    return PTHEMES.find((t) => t.id === id) || PTHEMES[0];
}

/** Look id → canvas palette id shared by the film, album and keepsake. */
export function paletteFor(id) {
    return getPTheme(id).keepsake;
}
