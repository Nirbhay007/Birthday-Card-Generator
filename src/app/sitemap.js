import { WISH_CATEGORIES } from '@/lib/wishesData';
import { AGE_PAGES } from '@/lib/ageWishesData';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

// Static dates — avoids telling Google every page is "always modified",
// which wastes crawl budget and can suppress rankings.
// Update these manually when you make meaningful content changes.
// 2026-12-01: the premium revamp rewrote /, every hub, /anniversary and /premium.
const LAST_MODIFIED_CORE = new Date('2026-12-01');
const LAST_MODIFIED_CONTENT = new Date('2026-12-01');
const LAST_MODIFIED_PREMIUM = new Date('2026-12-01');
const LAST_MODIFIED_LEGAL = new Date('2026-12-01');
// 2026-12-06: the growth round added /pass and /teams.
const LAST_MODIFIED_GROWTH = new Date('2026-12-06');

// Policy and help pages (Razorpay live mode and buyers need these).
const LEGAL_PATHS = ['/privacy', '/terms', '/refund-policy', '/contact'];

export default async function sitemap() {
  // Core static pages
  const routes = [
    {
      url: baseUrl,
      lastModified: LAST_MODIFIED_CORE,
      changeFrequency: 'daily',
      priority: 1.0,
      images: [`${baseUrl}/api/og?name=Friend&theme=fun`],
    },
    {
      url: `${baseUrl}/wishes`,
      lastModified: LAST_MODIFIED_CONTENT,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/ages`,
      lastModified: LAST_MODIFIED_CONTENT,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/anniversary`,
      lastModified: LAST_MODIFIED_CONTENT,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
  ];

  // Programmatic SEO category routes
  const wishesCategoryRoutes = WISH_CATEGORIES.map((category) => ({
    url: `${baseUrl}/wishes/${category.slug}`,
    lastModified: LAST_MODIFIED_CONTENT,
    changeFrequency: 'weekly',
    priority: 0.85,
  }));

  // Milestone-age programmatic routes
  const ageRoutes = AGE_PAGES.map((a) => ({
    url: `${baseUrl}/ages/${a.age}`,
    lastModified: LAST_MODIFIED_CONTENT,
    changeFrequency: 'weekly',
    priority: 0.85,
  }));

  // NOTE: personal /b/[id] greeting pages are intentionally excluded —
  // they are noindex UGC. Indexing hundreds of thin name-pages would
  // dilute crawl budget and site quality. Only ranking hubs are listed.

  // Premium landing
  const premiumRoutes = [
    {
      url: `${baseUrl}/premium`,
      lastModified: LAST_MODIFIED_PREMIUM,
      changeFrequency: 'weekly',
      priority: 0.85,
      images: [`${baseUrl}/api/og?name=Premium&theme=royal`],
    },
  ];

  // Birthday Pass and BirthdayGen for Teams. The /demo cards are noindex, so
  // they are deliberately not listed.
  const growthRoutes = [
    {
      url: `${baseUrl}/pass`,
      lastModified: LAST_MODIFIED_GROWTH,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${baseUrl}/teams`,
      lastModified: LAST_MODIFIED_GROWTH,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
  ];

  const legalRoutes = LEGAL_PATHS.map((path) => ({
    url: `${baseUrl}${path}`,
    lastModified: LAST_MODIFIED_LEGAL,
    changeFrequency: 'yearly',
    priority: 0.3,
  }));

  return [...routes, ...wishesCategoryRoutes, ...ageRoutes, ...premiumRoutes, ...growthRoutes, ...legalRoutes];
}
