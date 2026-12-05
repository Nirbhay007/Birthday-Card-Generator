/**
 * Related links for the tool pages: only hubs that are live (approved), so a
 * draft or placeholder is never linked. Server components only.
 */
import { getWishEntry } from '@/content/wishes/index.js';
import { getOccasionEntry } from '@/content/occasions/index.js';
import { isLive } from '@/content/schema.js';
import { occasionHubPath } from '@/lib/occasions.js';
import { wishPath } from '@/lib/i18n/locales.js';

/** { name, href } for a live English wish hub, else null. */
export function liveWishLink(slug) {
    const entry = getWishEntry('en', slug);
    return isLive(entry) ? { name: `${entry.nav} wishes`, href: wishPath('en', slug) } : null;
}

/** { name, href } for a live English occasion hub, else null. */
export function liveOccasionLink(id) {
    const entry = getOccasionEntry('en', id);
    return isLive(entry) ? { name: `${entry.nav} wishes`, href: occasionHubPath(id, 'en') } : null;
}

/** The non-null links of a list. */
export function compact(links) {
    return links.filter(Boolean);
}
