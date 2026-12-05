/**
 * All content in one list, for the sitemap, the route list and the validator.
 * Pure (relative imports only).
 */
import { CONTENT_LANGS } from './schema.js';
import { WISH_ENTRIES } from './wishes/index.js';
import { OCCASION_ENTRIES } from './occasions/index.js';
import { LANDING_ENTRIES } from './landing/index.js';

/**
 * Every entry, placeholders and retired hubs included:
 * [{ key, type: 'wishes' | 'occasions' | 'landing', lang, slug, file, entry }]
 * key is 'wishes/en/sister' or 'landing/hi'; file is the repo path.
 */
export function allContentEntries() {
    const out = [];
    for (const lang of CONTENT_LANGS) {
        for (const entry of WISH_ENTRIES[lang]) {
            out.push({ key: `wishes/${lang}/${entry.slug}`, type: 'wishes', lang, slug: entry.slug, file: `src/content/wishes/${lang}/${entry.slug}.js`, entry });
        }
    }
    for (const lang of CONTENT_LANGS) {
        for (const entry of OCCASION_ENTRIES[lang]) {
            out.push({ key: `occasions/${lang}/${entry.slug}`, type: 'occasions', lang, slug: entry.slug, file: `src/content/occasions/${lang}/${entry.slug}.js`, entry });
        }
    }
    for (const [lang, entry] of Object.entries(LANDING_ENTRIES)) {
        out.push({ key: `landing/${lang}`, type: 'landing', lang, slug: null, file: `src/content/landing/${lang}.js`, entry });
    }
    return out;
}
