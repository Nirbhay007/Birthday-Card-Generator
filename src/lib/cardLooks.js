/**
 * Card looks: the one catalogue of names, groups and swatches.
 *
 * Plain data, no React, no window, so it is safe in server components, route
 * handlers and client components alike. Ids follow PICKER_THEMES in
 * src/lib/entitlements.js (gating lives there, not here). Visual details per
 * look (CSS variables) live in src/app/themes.css; OG palettes in
 * src/lib/og.js (THEME_BG).
 *
 *   group: 'free'      the two free looks
 *          'signature' the original VIP looks
 *          'festival'  New Year, Christmas, Diwali
 *          'kids'      Dino Party, Space Explorer, Superhero
 *
 * `swatch` is a CSS background for tiles and chips; `chrome` is the browser
 * address-bar colour (the look's page background); `keepsake` is the
 * KeepsakeCard palette (gold | aurora | rose | cyan | sunset | pine | ember |
 * cosmos | comic | lime; the last five exist only in KeepsakeCard); `film` is
 * the same choice limited to the five palettes the Love Letter film canvas
 * knows (gold | aurora | rose | cyan | sunset), for surfaces that only have
 * those; `letter` is the paper, ink and edge colours of the handwritten
 * letter (src/components/card/HandwrittenMessage.js), checked at 10:1 or
 * better ink on paper.
 */
import { FREE_THEMES, PICKER_THEMES } from './entitlements';

const LOOK_DATA = {
    fun: { name: 'Fun & Colorful', group: 'free', swatch: 'linear-gradient(135deg,#fff0f5,#ffd6e8 55%,#f472b6)', chrome: '#ffe8e7', keepsake: 'rose', film: 'rose', letter: { paper: '#fffaf3', ink: '#3a2352', edge: '#f9a8d4' } },
    elegant: { name: 'Classic Ivory', group: 'free', swatch: 'linear-gradient(135deg,#fdfbf7,#f3efe6 55%,#c9a227)', chrome: '#f6f3eb', keepsake: 'gold', film: 'gold', letter: { paper: '#fbf6ea', ink: '#26304a', edge: '#d4af37' } },
    royal: { name: 'Royal Gold', group: 'signature', swatch: 'linear-gradient(135deg,#1a0f2e,#4c1d95 60%,#f5c518)', chrome: '#1a0b31', keepsake: 'gold', film: 'gold', letter: { paper: '#f8efd8', ink: '#2d1655', edge: '#d9a520' } },
    neon: { name: 'Cyber Neon', group: 'signature', swatch: 'linear-gradient(135deg,#070814,#0e1126 55%,#00f2fe)', chrome: '#0c0e21', keepsake: 'cyan', film: 'cyan', letter: { paper: '#0b1024', ink: '#e6fbff', edge: '#00f2fe' } },
    midnight: { name: 'Cosmic Galaxy', group: 'signature', swatch: 'linear-gradient(135deg,#0b1026,#312e81 60%,#a5b4fc)', chrome: '#0d1230', keepsake: 'cyan', film: 'cyan', letter: { paper: '#101a45', ink: '#eaedff', edge: '#818cf8' } },
    princess: { name: 'Fairy Princess', group: 'signature', swatch: 'linear-gradient(135deg,#fff5f7,#fecdd3 55%,#be185d)', chrome: '#ffe8f0', keepsake: 'rose', film: 'rose', letter: { paper: '#fff5f8', ink: '#6b1840', edge: '#f472b6' } },
    retro: { name: 'Retro Arcade', group: 'signature', swatch: 'linear-gradient(135deg,#2b2b2b,#0f0f0f 55%,#39ff14)', chrome: '#181926', keepsake: 'sunset', film: 'sunset', letter: { paper: '#0e1220', ink: '#d9ffd1', edge: '#39ff14' } },
    sunset: { name: 'Sunset Luxe', group: 'signature', swatch: 'linear-gradient(135deg,#1f0b24,#32113a 55%,#ff9052)', chrome: '#2c0f33', keepsake: 'sunset', film: 'sunset', letter: { paper: '#fff1e3', ink: '#4a1d3b', edge: '#ff9052' } },
    holo: { name: 'Holographic Dream', group: 'signature', swatch: 'linear-gradient(135deg,#0b1026,#131a3d 50%,#7dd3fc 80%,#f0abfc)', chrome: '#111736', keepsake: 'cyan', film: 'cyan', letter: { paper: '#f4f7ff', ink: '#1e2a5a', edge: '#7dd3fc' } },
    aurora: { name: 'Arctic Aurora', group: 'signature', swatch: 'linear-gradient(135deg,#f2f8ff,#dbeafe 55%,#047857)', chrome: '#e2eefe', keepsake: 'aurora', film: 'aurora', letter: { paper: '#f3fbf8', ink: '#0b4036', edge: '#34d399' } },
    // Festival looks.
    newyear: { name: 'New Year Sparkle', group: 'festival', swatch: 'linear-gradient(135deg,#0a0a14,#1c1a2e 55%,#e8c766)', chrome: '#0a0a14', keepsake: 'gold', film: 'gold', letter: { paper: '#fbf4e2', ink: '#14131f', edge: '#e8c766' } },
    christmas: { name: 'Christmas Eve', group: 'festival', swatch: 'linear-gradient(135deg,#0f2a1d,#1b4a32 55%,#e5484d)', chrome: '#0f2a1d', keepsake: 'pine', film: 'aurora', letter: { paper: '#fbf3e4', ink: '#12402a', edge: '#c42d36' } },
    diwali: { name: 'Diwali Lights', group: 'festival', swatch: 'linear-gradient(135deg,#2a0a12,#5b1020 55%,#ffb020)', chrome: '#2a0a12', keepsake: 'ember', film: 'sunset', letter: { paper: '#fff1d6', ink: '#5b1020', edge: '#f59e0b' } },
    // Kids looks.
    dino: { name: 'Dino Party', group: 'kids', swatch: 'linear-gradient(135deg,#ecfccb,#a3e635 55%,#ea580c)', chrome: '#ecfccb', keepsake: 'lime', film: 'aurora', letter: { paper: '#fbffe9', ink: '#234207', edge: '#84cc16' } },
    space: { name: 'Space Explorer', group: 'kids', swatch: 'linear-gradient(135deg,#050a1f,#1e1b4b 55%,#fb923c)', chrome: '#050a1f', keepsake: 'cosmos', film: 'cyan', letter: { paper: '#0a1230', ink: '#eef2ff', edge: '#fb923c' } },
    superhero: { name: 'Superhero', group: 'kids', swatch: 'linear-gradient(135deg,#1e3a8a,#2f55c8 50%,#dc2626 80%,#facc15)', chrome: '#1e3a8a', keepsake: 'comic', film: 'cyan', letter: { paper: '#fff6c9', ink: '#172554', edge: '#dc2626' } },
};

export const LOOK_GROUPS = [
    { id: 'free', label: 'Free' },
    { id: 'signature', label: 'Signature' },
    { id: 'festival', label: 'Festival' },
    { id: 'kids', label: 'Kids' },
];

/** Every picker look, in picker order: { id, name, group, vip, swatch, chrome, keepsake, film, letter }. */
export const CARD_LOOKS = PICKER_THEMES.map((id) => ({
    id,
    ...(LOOK_DATA[id] || { name: id, group: 'signature', swatch: '#888', chrome: '#ffffff', keepsake: 'gold', film: 'gold', letter: { paper: '#fbf6ea', ink: '#26304a', edge: '#d4af37' } }),
    vip: !FREE_THEMES.includes(id),
}));

const LEGACY = { unicorn: 'princess', minimal: 'elegant' };

/** Look for any id (legacy ids map to their successor; unknown → 'fun'). */
export function getLook(id) {
    const key = LOOK_DATA[id] ? id : LEGACY[id] || 'fun';
    return CARD_LOOKS.find((l) => l.id === key) || CARD_LOOKS[0];
}

export function lookName(id) {
    return getLook(id).name;
}

/** Looks of one group, in picker order. */
export function looksInGroup(groupId) {
    return CARD_LOOKS.filter((l) => l.group === groupId);
}
