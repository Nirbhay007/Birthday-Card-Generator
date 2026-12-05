import { SITE_URL, absoluteUrl } from '@/lib/site';
import { getAllSeoRoutes } from '@/lib/seoRoutes';

// Every indexable URL comes from getAllSeoRoutes() (src/lib/seoRoutes.js): the
// static pages (STATIC_ROUTES: add a new page there), the ages, the tools and
// every approved hub with its own lastmod and hreflang set. Drafts are not in
// it, and personal /b/[id] cards are noindex UGC that stay out on purpose.
export default function sitemap() {
  return getAllSeoRoutes().map((route) => {
    const entry = {
      url: absoluteUrl(route.path),
      lastModified: route.lastModified,
      changeFrequency: route.changeFrequency,
      priority: route.priority,
    };
    if (route.images) entry.images = route.images.map((path) => absoluteUrl(path).replaceAll('&', '&amp;'));
    if (route.languages) {
      entry.alternates = {
        languages: Object.fromEntries(Object.entries(route.languages).map(([hreflang, path]) => [hreflang, `${SITE_URL}${path}`])),
      };
    }
    return entry;
  });
}
