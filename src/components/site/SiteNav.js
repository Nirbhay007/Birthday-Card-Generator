import { LANDING_ENTRIES } from '@/content/landing/index.js';
import { isLive } from '@/content/schema.js';
import { LOCALES, landingPath } from '@/lib/i18n/locales.js';
import SiteNavClient from './SiteNavClient';

// Hindi and Hinglish are linked only once their landing page is approved:
// a draft is noindex and unlinked.
const LANG_ITEMS = [
    { id: 'hi', label: 'हिन्दी' },
    { id: 'hinglish', label: 'Hinglish' },
];

/**
 * SiteNav({ current }): the sticky marketing nav (server wrapper).
 *
 * The bar itself is SiteNavClient (menu state, scroll hairline, the create
 * button); this part only works out which language pages are live, so the
 * content registry never reaches the client. current:
 * 'home'|'wishes'|'ages'|'occasions'|'anniversary'|'tools'|'premium'|'legal'.
 */
export default function SiteNav({ current } = {}) {
    const langs = LANG_ITEMS
        .filter(({ id }) => isLive(LANDING_ENTRIES[id]))
        .map(({ id, label }) => ({ id, label, href: landingPath(id), lang: LOCALES[id].htmlLang }));
    return <SiteNavClient current={current} langs={langs} />;
}

export { SiteNav };
