/**
 * Languages and the URL shape of every content page.
 *
 * English is unprefixed; Hindi lives under /hi and Roman-script Hindi under
 * /hinglish, with the same slugs in every language. Pure (no imports):
 * scripts and specs can import it.
 *
 *   /wishes            /hi                    /hinglish                 language landing
 *   /wishes/sister     /hi/wishes/sister      /hinglish/wishes/sister   relationship / special hub
 *   /occasions/diwali  /hi/occasions/diwali   /hinglish/occasions/diwali
 *   /anniversary       (English URL of the anniversary occasion)
 */
export const LANGS = ['en', 'hi', 'hinglish'];
export const DEFAULT_LANG = 'en';

/** hreflang 'hi-Latn': Google accepts script subtags (like zh-Hant). */
export const LOCALES = {
    en: { id: 'en', hreflang: 'en', htmlLang: 'en', prefix: '', ogLocale: 'en_US', name: 'English', nativeName: 'English' },
    hi: { id: 'hi', hreflang: 'hi', htmlLang: 'hi', prefix: '/hi', ogLocale: 'hi_IN', name: 'Hindi', nativeName: 'हिन्दी' },
    hinglish: { id: 'hinglish', hreflang: 'hi-Latn', htmlLang: 'hi-Latn', prefix: '/hinglish', ogLocale: 'hi_IN', name: 'Hinglish', nativeName: 'Hinglish' },
};

export function isLang(value) {
    return LANGS.includes(value);
}

/** Landing page of a language: the /wishes library in English. */
export function landingPath(lang) {
    return lang === 'en' ? '/wishes' : LOCALES[lang].prefix;
}

export function wishPath(lang, slug) {
    return `${LOCALES[lang].prefix}/wishes/${slug}`;
}

/** The anniversary hub keeps its English URL /anniversary. */
export function occasionPath(lang, id) {
    if (lang === 'en' && id === 'anniversary') return '/anniversary';
    return `${LOCALES[lang].prefix}/occasions/${id}`;
}

export const OCCASIONS_INDEX_PATH = '/occasions';

/**
 * Inverse of the helpers above. Accepts a pathname (no query or hash).
 * → { lang, kind: 'landing' | 'wishes' | 'occasions', slug } or null.
 */
export function parseSeoPath(pathname) {
    const path = String(pathname || '').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
    if (path === '/wishes') return { lang: 'en', kind: 'landing', slug: null };
    if (path === '/anniversary') return { lang: 'en', kind: 'occasions', slug: 'anniversary' };
    for (const lang of LANGS) {
        const prefix = LOCALES[lang].prefix;
        if (prefix && path === prefix) return { lang, kind: 'landing', slug: null };
        const rest = prefix ? (path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : null) : path;
        if (rest === null) continue;
        const m = rest.match(/^\/(wishes|occasions)\/([a-z0-9-]+)$/);
        if (m) return { lang, kind: m[1], slug: m[2] };
    }
    return null;
}
