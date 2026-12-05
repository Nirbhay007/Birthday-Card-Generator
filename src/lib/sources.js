/**
 * Where a card's creator came from: the allow-list for card.source.
 *
 * 'wishes/sister', 'ages/30', 'occasions/diwali', 'tools/age-calculator', and
 * the same four under a language prefix ('hi/wishes/sister',
 * 'hinglish/occasions/diwali'). Every writer (CreateForm, POST /api/birthday)
 * checks the same expression. 'hinglish/occasions/' plus 40 characters is 59,
 * inside the 60-character cap the route applies.
 *
 * Pure (no imports): scripts and specs can import it.
 */
export const CARD_SOURCE_RE = /^(?:(?:hi|hinglish)\/)?(?:wishes|ages|occasions|tools)\/[a-z0-9-]{1,40}$/;

export function isCardSource(value) {
    return typeof value === 'string' && CARD_SOURCE_RE.test(value);
}

/** { lang, kind, slug } for a valid source, else null. lang is 'en' without a prefix. */
export function parseCardSource(value) {
    if (!isCardSource(value)) return null;
    const parts = value.split('/');
    const lang = parts.length === 3 ? parts[0] : 'en';
    const [kind, slug] = parts.slice(-2);
    return { lang, kind, slug };
}
