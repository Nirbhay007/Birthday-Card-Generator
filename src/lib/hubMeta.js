/**
 * Metadata and JSON-LD for the content hubs (wishes, occasions, the /hi and
 * /hinglish landings), so every template shares one title pattern, one
 * canonical/hreflang source and one set of schemas. Server components only.
 *
 *   export async function generateMetadata({ params }) {
 *       return hubMetadata({ type: 'wishes', lang, entry, path });
 *   }
 *   const schemas = hubSchemas({ type: 'wishes', lang, entry, path });   // render each with serializeJsonLd
 *
 * Share images come from the segment's opengraph-image.js / twitter-image.js
 * files, so no image fields are set here.
 */
import { SITE_NAME, SITE_URL, absoluteUrl } from './site.js';
import { alternatesFor } from './seoRoutes.js';
import { LOCALES, OCCASIONS_INDEX_PATH, landingPath, occasionPath, wishPath } from './i18n/locales.js';
import { ui } from './i18n/ui.js';
import { fillEntry, isLive } from '../content/schema.js';
import { getBreadcrumbSchema, getCollectionSchema, getFAQSchema } from './seo.js';

const filled = (entry, n, year) => fillEntry(entry, { ...(n !== undefined ? { n } : {}), ...(year !== undefined ? { year } : {}) });

/**
 * Next metadata for a hub page. `type` is 'wishes' | 'occasions' | 'landing';
 * `path` its pathname. A draft is noindex (and has no hreflang); `n` overrides
 * the {n} count (landings count their language's wishes).
 */
export function hubMetadata({ type, lang, entry, path, n, year }) {
    const e = filled(entry, n, year);
    const { canonical, languages } = alternatesFor(path);
    const url = absoluteUrl(canonical);
    const base = {
        title: e.title,
        description: e.description,
        alternates: languages ? { canonical, languages } : { canonical },
        openGraph: {
            title: `${e.title} | ${SITE_NAME}`,
            description: e.description,
            url,
            siteName: SITE_NAME,
            type: type === 'landing' ? 'website' : 'article',
            locale: LOCALES[lang].ogLocale,
        },
        twitter: { card: 'summary_large_image', title: `${e.title} | ${SITE_NAME}`, description: e.description },
    };
    // Replaces the root layout's robots object whole, so googleBot is noindex too.
    return isLive(entry) ? base : { ...base, robots: { index: false, follow: false } };
}

/** Breadcrumb trail of a hub: Home › Wishes (or Occasions) › the hub. */
export function hubCrumbs({ type, lang, entry }) {
    const s = ui(lang);
    const home = { name: s.crumbHome, url: '/' };
    if (type === 'landing') return [home, { name: entry.nav, url: landingPath(lang) }];
    const parent = type === 'occasions'
        ? { name: s.crumbOccasions, url: lang === 'en' ? OCCASIONS_INDEX_PATH : landingPath(lang) }
        : { name: s.crumbWishes, url: landingPath(lang) };
    const own = type === 'occasions' ? occasionPath(lang, entry.slug) : wishPath(lang, entry.slug);
    return [home, parent, { name: entry.nav, url: own }];
}

/**
 * JSON-LD objects of a hub: BreadcrumbList, CollectionPage and, when the page
 * shows FAQs, FAQPage (render the same FAQs visibly). No per-wish ItemList.
 */
export function hubSchemas({ type, lang, entry, path, n, year }) {
    const e = filled(entry, n, year);
    const schemas = [
        getBreadcrumbSchema(SITE_URL, hubCrumbs({ type, lang, entry: e })),
        getCollectionSchema(SITE_URL, {
            title: e.h1,
            metaTitle: e.title,
            metaDescription: e.description,
            canonicalUrl: absoluteUrl(alternatesFor(path).canonical),
            inLanguage: LOCALES[lang].htmlLang,
            dateModified: e.updated,
        }),
    ];
    if (e.faqs?.length) schemas.push(getFAQSchema(e.faqs));
    return schemas;
}
