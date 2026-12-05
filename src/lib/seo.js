/**
 * Helper utilities for generating Schema.org JSON-LD structured data
 * for search engines and AI engines (Google, Gemini, Perplexity, Bing, ChatGPT, Claude).
 *
 * Every price comes from src/lib/pricing.js (never typed by hand here).
 */
import { COUNTS, PREMIERE_ENABLED, priceOf } from './pricing';

const SITE_DATE_PUBLISHED = '2024-01-01';
// Static on purpose: a build-time `new Date()` made every deploy claim a fresh
// modification, which search engines learn to ignore.
const SITE_DATE_MODIFIED = '2026-12-01';

// Paid card plans that are actually on sale (Premiere hides behind its flag).
const SALE_TIERS = ['card_vip', ...(PREMIERE_ENABLED ? ['card_premiere'] : []), 'group_card'];
const ENTRY_PRICE = priceOf('card_vip', 'IN');
const TOP_PRICE = priceOf('group_card', 'IN');
const UNIVERSE_PRICE = priceOf('universe', 'IN');
const FROM_LINE = `Free to make; upgrades from ${ENTRY_PRICE.label}`;

/**
 * Serialize a JSON-LD object for safe inline <script> injection.
 *
 * JSON.stringify leaves "</script>" sequences intact, so any user-provided
 * string (a card message, a recipient name) could break out of the tag and
 * inject executable markup (stored XSS). Escaping < > & as \uXXXX keeps the
 * payload valid JSON while making tag breakout impossible.
 *
 * Always use this instead of JSON.stringify for dangerouslySetInnerHTML.
 */
export function serializeJsonLd(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

export function getWebSiteSchema(siteUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'BirthdayGen',
    alternateName: ['BirthdayGen - Free Birthday Website Maker', 'Birthday Generator', 'Birthday Card Generator'],
    url: siteUrl,
    description: `Create a free personalized birthday website with custom messages, photo galleries, music, and candles they blow out. ${FROM_LINE}.`,
    inLanguage: 'en-US',
    datePublished: SITE_DATE_PUBLISHED,
    dateModified: SITE_DATE_MODIFIED,
    publisher: {
      '@type': 'Organization',
      name: 'BirthdayGen',
      url: siteUrl,
      logo: {
        '@type': 'ImageObject',
        url: `${siteUrl}/icon.svg`,
      },
    },
  };
}

export function getOrganizationSchema(siteUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'BirthdayGen',
    url: siteUrl,
    logo: {
      '@type': 'ImageObject',
      url: `${siteUrl}/icon.svg`,
      width: 512,
      height: 512,
    },
    foundingDate: '2024',
    description: 'BirthdayGen creates free interactive personalized birthday websites with virtual candle blowing, photo galleries, music, and instant WhatsApp sharing.',
    sameAs: [
      'https://x.com/nirbhay007singh',
    ],
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      availableLanguage: 'English',
      url: `${siteUrl}/contact`,
    },
    knowsAbout: [
      'Birthday Websites',
      'Digital Birthday Cards',
      'Interactive Web Experiences',
      'Personalized Greetings',
      'Virtual Birthday Celebrations',
      'Virtual Candle Blowing Technology',
      'WhatsApp Birthday Sharing',
      'Free Online Card Maker',
    ],
  };
}

export function getSoftwareApplicationSchema(siteUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'BirthdayGen - Free Birthday Website Maker',
    operatingSystem: 'Any (Web Browser, iOS, Android, macOS, Windows)',
    applicationCategory: 'MultimediaApplication',
    applicationSubCategory: 'Interactive Greeting Card Generator',
    datePublished: SITE_DATE_PUBLISHED,
    dateModified: SITE_DATE_MODIFIED,
    url: siteUrl,
    offers: {
      '@type': 'AggregateOffer',
      lowPrice: 0,
      highPrice: TOP_PRICE.major,
      priceCurrency: ENTRY_PRICE.currency,
      // Free plus every paid card plan on sale.
      offerCount: 1 + SALE_TIERS.length,
      availability: 'https://schema.org/InStock',
      description: `${FROM_LINE}. One-time payments, no subscription, no account.`,
    },
    featureList: [
      'Gift-box surprise reveal with their name',
      'Candles they blow out with the microphone, or a tap',
      `${COUNTS.freeLooks} free looks + ${COUNTS.vipLooks} VIP looks`,
      `${COUNTS.freePhotos} photos free, up to ${COUNTS.maxPhotos} with VIP`,
      `Classic background song free, ${COUNTS.songs} background songs with VIP`,
      ...(PREMIERE_ENABLED ? ['Premiere midnight reveal, voice note, film'] : []),
      'Group card with a contributor link and a wishes wall',
      'WhatsApp-ready link with a personalized preview',
      'No account or signup required',
    ],
    description: `An interactive web tool to design and send a personalized birthday website with a gift reveal, photos, music and candles they blow out, in seconds. ${FROM_LINE}. No signup needed.`,
    screenshot: `${siteUrl}/api/og?name=Friend&theme=fun`,
    inLanguage: 'en-US',
  };
}

export function getWebApplicationSchema(siteUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'BirthdayGen',
    url: siteUrl,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'All',
    browserRequirements: 'Requires JavaScript. Works on Chrome, Firefox, Safari, Edge.',
    description: `Free browser-based birthday website maker. Create an interactive birthday page with photos, candle blowing, music and custom messages, shareable on WhatsApp instantly. ${FROM_LINE}.`,
    datePublished: SITE_DATE_PUBLISHED,
    dateModified: SITE_DATE_MODIFIED,
    // Same currency and "free to make" claim as the SoftwareApplication offer.
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: ENTRY_PRICE.currency,
      availability: 'https://schema.org/InStock',
      description: `${FROM_LINE}.`,
    },
    author: {
      '@type': 'Organization',
      name: 'BirthdayGen',
      url: siteUrl,
    },
  };
}

/**
 * The three site-wide objects (WebSite, Organization, WebApplication). They are
 * rendered once, on the homepage: not in the root layout, so card pages and
 * every hub stop carrying them.
 */
export function getSiteSchemas(siteUrl) {
  return [getWebSiteSchema(siteUrl), getOrganizationSchema(siteUrl), getWebApplicationSchema(siteUrl)];
}

/** A free tool page: WebApplication with a zero price and no rating. tool: { name, description, path } */
export function getToolSchema(siteUrl, tool) {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: tool.name,
    description: tool.description,
    url: `${siteUrl}${tool.path}`,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'All',
    browserRequirements: 'Requires JavaScript. Works on Chrome, Firefox, Safari, Edge.',
    isAccessibleForFree: true,
    inLanguage: 'en',
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: ENTRY_PRICE.currency,
      availability: 'https://schema.org/InStock',
    },
    publisher: {
      '@type': 'Organization',
      name: 'BirthdayGen',
      url: siteUrl,
    },
  };
}

export function getProductSchema(siteUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: 'BirthdayGen Love Letter Universe',
    description: `A private, cinematic love letter at its own link: a long letter, reasons and promises, a photo album, a film and a keepsake. For partners, anniversaries and birthdays. One-time ${UNIVERSE_PRICE.label}.`,
    url: `${siteUrl}/premium`,
    brand: {
      '@type': 'Brand',
      name: 'BirthdayGen',
    },
    image: `${siteUrl}/api/og?name=Premium&theme=royal`,
    offers: {
      '@type': 'Offer',
      priceCurrency: UNIVERSE_PRICE.currency,
      price: String(UNIVERSE_PRICE.major),
      availability: 'https://schema.org/InStock',
      url: `${siteUrl}/premium`,
    },
    category: 'Digital Greeting & Celebration',
  };
}

/** faqs: [{ question, answer }] or the content files' [{ q, a }]. Render the same text visibly. */
export function getFAQSchema(faqs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question ?? faq.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer ?? faq.a,
      },
    })),
  };
}

export function getBreadcrumbSchema(siteUrl, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: item.url.startsWith('http') ? item.url : `${siteUrl}${item.url}`,
    })),
  };
}

/**
 * Index pages list their hubs: each item carries its URL (absolute, or a path
 * resolved against siteUrl). Hubs themselves no longer ship a per-wish list.
 */
export function getItemListSchema(siteUrl, name, items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.text ? item.text.slice(0, 80) : item.name,
      description: item.text || item.description,
      ...(item.url ? { url: item.url.startsWith('http') ? item.url : `${siteUrl}${item.url}` } : {}),
    })),
  };
}

/** category: { metaTitle | title, metaDescription | shortDescription, canonicalUrl | slug, inLanguage?, dateModified? } */
export function getCollectionSchema(siteUrl, category) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: category.metaTitle || category.title,
    description: category.metaDescription || category.shortDescription,
    url: category.canonicalUrl || `${siteUrl}/wishes/${category.slug}`,
    ...(category.inLanguage ? { inLanguage: category.inLanguage } : {}),
    dateModified: category.dateModified || SITE_DATE_MODIFIED,
    publisher: {
      '@type': 'Organization',
      name: 'BirthdayGen',
      url: siteUrl,
    },
  };
}
