/**
 * The /hi and /hinglish landing pages' content. English has none: /wishes is
 * its own page. Pure (relative imports only).
 */
import hi from './hi.js';
import hinglish from './hinglish.js';

export const LANDING_ENTRIES = { hi, hinglish };

/** The landing entry of 'hi' or 'hinglish', or undefined. */
export function getLanding(lang) {
    return LANDING_ENTRIES[lang];
}
