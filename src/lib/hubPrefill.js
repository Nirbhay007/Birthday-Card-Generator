/**
 * What a hub hands the card generator: the one table behind "Use in card" and
 * every hub CTA. CreateForm resolves ?from= through getHubPrefill(), and the
 * content validator checks each hub's own `generator` against it, so a hub and
 * the form can never disagree about "Sister → Fairy Princess".
 *
 * Pure (relative imports only): scripts, specs and client components can import it.
 *
 *   getHubPrefill('wishes/sister')    → { relationship: 'Sister', theme: 'princess' }
 *   getHubPrefill('hi/wishes/sister') → the same, plus cardLang: 'hi'
 *   getHubPrefill('occasions/diwali') → { occasion: 'diwali', theme: 'diwali' }
 *   getHubPrefill('ages/30')          → { age: 30 }
 *
 * `theme` is a suggestion: CreateForm pre-picks it only when it is free for
 * that card (a festival's own look is free on its occasion's card); a paid look
 * is offered, never selected.
 */
import { CARD_SOURCE_RE } from './sources.js';

/** The values the generator's "Relationship" picker accepts (create/RelationshipPicker.js). */
export const GENERATOR_RELATIONSHIPS = [
    'Mom', 'Dad', 'Best Friend', 'Partner', 'Sister', 'Brother', 'Wife', 'Husband',
    'Boyfriend', 'Girlfriend', 'Son', 'Daughter', 'Grandma', 'Grandpa', 'Friend', 'Colleague', 'Boss', 'Teacher',
];

/** The generator's look ids (PICKER_THEMES in entitlements.js). */
export const GENERATOR_THEMES = [
    'fun', 'elegant', 'royal', 'neon', 'midnight', 'princess', 'retro', 'sunset', 'holo', 'aurora',
    'newyear', 'christmas', 'diwali', 'dino', 'space', 'superhero',
];

/** Wish hubs, by slug (the same in every language). */
const WISHES = {
    'best-friend': { relationship: 'Best Friend', theme: 'fun' },
    friend: { relationship: 'Friend', theme: 'fun' },
    funny: { relationship: 'Friend', theme: 'fun' },
    'short-sweet': { relationship: 'Friend', theme: 'fun' },
    romantic: { relationship: 'Partner', theme: 'royal' },
    crush: { relationship: 'Partner', theme: 'fun' },
    mom: { relationship: 'Mom', theme: 'princess' },
    dad: { relationship: 'Dad', theme: 'elegant' },
    sister: { relationship: 'Sister', theme: 'princess' },
    brother: { relationship: 'Brother', theme: 'retro' },
    husband: { relationship: 'Husband', theme: 'royal' },
    wife: { relationship: 'Wife', theme: 'royal' },
    boyfriend: { relationship: 'Boyfriend', theme: 'midnight' },
    girlfriend: { relationship: 'Girlfriend', theme: 'princess' },
    son: { relationship: 'Son', theme: 'retro' },
    daughter: { relationship: 'Daughter', theme: 'princess' },
    grandma: { relationship: 'Grandma', theme: 'elegant' },
    grandpa: { relationship: 'Grandpa', theme: 'elegant' },
    coworker: { relationship: 'Colleague', theme: 'elegant' },
    employee: { relationship: 'Colleague', theme: 'elegant' },
    boss: { relationship: 'Boss', theme: 'elegant' },
    teacher: { relationship: 'Teacher', theme: 'elegant' },
    // No exact generator match for these relationships: the theme still helps.
    bhabhi: { relationship: null, theme: 'princess' },
    jiju: { relationship: null, theme: 'retro' },
    'sister-in-law': { relationship: null, theme: 'princess' },
    'brother-in-law': { relationship: null, theme: 'retro' },
    'mother-in-law': { relationship: null, theme: 'elegant' },
    'father-in-law': { relationship: null, theme: 'elegant' },
    'daughter-in-law': { relationship: null, theme: 'princess' },
    kids: { relationship: null, theme: 'dino' },
    shayari: { relationship: null, theme: 'royal' },
    'with-name': { relationship: null, theme: 'fun' },
    family: { relationship: null, theme: 'fun' },
    milestones: { relationship: null, theme: 'royal' },
    belated: { relationship: null, theme: 'fun' },
    myself: { relationship: null, theme: 'fun' },
    captions: { relationship: null, theme: 'fun' },
    'whatsapp-status': { relationship: null, theme: 'fun' },
    quotes: { relationship: null, theme: 'elegant' },
    uncle: { relationship: null, theme: 'elegant' },
    aunt: { relationship: null, theme: 'princess' },
    cousin: { relationship: null, theme: 'fun' },
    nephew: { relationship: null, theme: 'retro' },
    niece: { relationship: null, theme: 'princess' },
    marathi: { relationship: null, theme: 'royal' },
    tamil: { relationship: null, theme: 'royal' },
    telugu: { relationship: null, theme: 'royal' },
    bengali: { relationship: null, theme: 'royal' },
    punjabi: { relationship: null, theme: 'royal' },
    kannada: { relationship: null, theme: 'royal' },
};

/** Occasion hubs: the occasion rides along, and a festival gets its own look. */
const OCCASION_THEMES = {
    anniversary: 'royal',
    christmas: 'christmas',
    'new-year': 'newyear',
    'valentines-day': 'princess',
    eid: 'elegant',
    holi: 'fun',
    'mothers-day': 'princess',
    'fathers-day': 'elegant',
    'friendship-day': 'fun',
    'raksha-bandhan': 'fun',
    'teachers-day': 'elegant',
    diwali: 'diwali',
    wedding: 'royal',
    graduation: 'royal',
    farewell: 'elegant',
    'get-well': 'fun',
    'thank-you': 'fun',
    congratulations: 'fun',
    retirement: 'elegant',
};

/** What a hub slug hands over, without the language: { relationship, theme } or null. */
export function wishHubPrefill(slug) {
    const row = WISHES[slug];
    return row ? { ...row } : null;
}

/** { occasion, theme } for an occasion id, or null. */
export function occasionHubPrefill(id) {
    return OCCASION_THEMES[id] ? { occasion: id, theme: OCCASION_THEMES[id] } : null;
}

/** Every wish-hub slug with a prefill row (for tests and the validator). */
export const WISH_HUB_SLUGS = Object.keys(WISHES);
export const OCCASION_HUB_IDS = Object.keys(OCCASION_THEMES);

/**
 * Resolve a card source ('wishes/sister', 'hi/occasions/diwali', 'ages/30') to
 * the generator values it implies, or null when the source is unknown.
 * { relationship?, theme?, occasion?, age?, cardLang? }; relationship is null
 * when the hub has no exact generator match.
 */
export function getHubPrefill(source) {
    if (typeof source !== 'string' || !CARD_SOURCE_RE.test(source)) return null;
    const parts = source.split('/');
    const lang = parts.length === 3 ? parts[0] : 'en';
    const [kind, slug] = parts.slice(-2);
    let base = null;
    if (kind === 'wishes') base = wishHubPrefill(slug);
    else if (kind === 'occasions') base = occasionHubPrefill(slug);
    else if (kind === 'ages' && /^\d{1,3}$/.test(slug)) {
        const age = parseInt(slug, 10);
        base = age >= 1 && age <= 120 ? { age } : null;
    }
    if (!base) return null;
    return lang === 'hi' ? { ...base, cardLang: 'hi' } : base;
}
