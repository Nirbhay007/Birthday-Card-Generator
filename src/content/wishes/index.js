/**
 * Every wish hub, every language (the lists live in <lang>/index.js, so a module that
 * needs only English imports only English). Pure (relative imports only).
 */
import { isLive, isRenderable } from '../schema.js';
import en from './en/index.js';
import hi from './hi/index.js';
import hinglish from './hinglish/index.js';

/** { en: [entry], hi: [entry], hinglish: [entry] } in display order. */
export const WISH_ENTRIES = { en, hi, hinglish };

const BY_LANG = Object.fromEntries(
    Object.entries(WISH_ENTRIES).map(([lang, list]) => [lang, new Map(list.map((e) => [e.slug, e]))]),
);

/** The wish entry of a language, or undefined. */
export function getWishEntry(lang, slug) {
    return BY_LANG[lang]?.get(slug);
}

/**
 * Entries of a language in display order: everything renderable (drafts
 * included, they render noindex) by default; only approved ones with { live: true }.
 * Placeholders and retired hubs are never listed.
 */
export function listWishEntries(lang, { live = false } = {}) {
    return (WISH_ENTRIES[lang] || []).filter(live ? isLive : isRenderable);
}
