/**
 * What every hub route file shares, so the English and the Hindi and Hinglish
 * route trees stay thin:
 *
 *   export const revalidate = 86400;
 *   export const dynamicParams = false;
 *   export const generateStaticParams = () => wishStaticParams('hi');
 *   export const generateMetadata = ({ params }) => wishHubMetadata('hi', params);
 *   export default async function Page({ params }) { return renderWishHub('hi', params); }
 *
 * Only renderable entries get a page (src/content/schema.js isRenderable): an
 * approved hub is indexable, a draft renders noindex, a placeholder is a 404.
 * Segment config (revalidate, dynamicParams) stays literal in each page file,
 * because Next reads it statically.
 */
import { notFound } from 'next/navigation';
import { isRenderable } from '@/content/schema';
import { getOccasionEntry, listOccasionEntries } from '@/content/occasions/index';
import { getLanding } from '@/content/landing/index';
import { getWishEntry, listWishEntries } from '@/content/wishes/index';
import { hubMetadata } from '@/lib/hubMeta';
import { landingPath, occasionPath, wishPath } from '@/lib/i18n/locales';
import LangIndexPage, { landingHubs } from './LangIndexPage';
import OccasionHubPage from './OccasionHubPage';
import WishHubPage from './WishHubPage';

const NOINDEX = { robots: { index: false, follow: false } };

export function wishStaticParams(lang) {
    return listWishEntries(lang).map((e) => ({ slug: e.slug }));
}

export async function wishHubMetadata(lang, params) {
    const { slug } = await params;
    const entry = getWishEntry(lang, slug);
    if (!isRenderable(entry)) return NOINDEX;
    return hubMetadata({ type: 'wishes', lang, entry, path: wishPath(lang, slug) });
}

export async function renderWishHub(lang, params) {
    const { slug } = await params;
    const entry = getWishEntry(lang, slug);
    if (!isRenderable(entry)) notFound();
    return <WishHubPage lang={lang} entry={entry} path={wishPath(lang, slug)} />;
}

/**
 * Occasion hubs. The English anniversary hub is /anniversary (its own page), so
 * it is not part of the /occasions/[slug] tree; in Hindi and Hinglish it is.
 */
export function occasionStaticParams(lang) {
    return listOccasionEntries(lang)
        .filter((e) => !(lang === 'en' && e.slug === 'anniversary'))
        .map((e) => ({ slug: e.slug }));
}

export async function occasionHubMetadata(lang, params) {
    const { slug } = await params;
    const entry = getOccasionEntry(lang, slug);
    if (!isRenderable(entry) || (lang === 'en' && slug === 'anniversary')) return NOINDEX;
    return hubMetadata({ type: 'occasions', lang, entry, path: occasionPath(lang, slug) });
}

export async function renderOccasionHub(lang, params) {
    const { slug } = await params;
    const entry = getOccasionEntry(lang, slug);
    if (!isRenderable(entry) || (lang === 'en' && slug === 'anniversary')) notFound();
    return <OccasionHubPage lang={lang} entry={entry} path={occasionPath(lang, slug)} />;
}

/** /hi and /hinglish: metadata counts the language's approved wishes. */
export function landingMetadata(lang) {
    const entry = getLanding(lang);
    if (!isRenderable(entry)) return NOINDEX;
    const n = landingHubs(lang).wishes.reduce((sum, h) => sum + h.n, 0);
    return hubMetadata({ type: 'landing', lang, entry, path: landingPath(lang), n });
}

export function renderLanding(lang) {
    const entry = getLanding(lang);
    if (!isRenderable(entry)) notFound();
    return <LangIndexPage lang={lang} entry={entry} path={landingPath(lang)} />;
}
