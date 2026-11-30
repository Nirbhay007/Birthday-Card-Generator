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
      priceCurrency: 'INR',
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
      `Classic birthday song free, ${COUNTS.songs} songs with VIP`,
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
    offers: {
      '@type': 'Offer',
      price: '0.00',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
    author: {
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

export function getFAQSchema(faqs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };
}

export function getHowToSchema(siteUrl) {
  return {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: 'How to Create a Personalized Birthday Website with BirthdayGen',
    description: 'Step-by-step guide to generating a custom interactive birthday website with photos, personal message, music, and virtual candle blowing.',
    totalTime: 'PT2M',
    estimatedCost: {
      '@type': 'MonetaryAmount',
      currency: 'USD',
      value: '0',
    },
    step: [
      {
        '@type': 'HowToStep',
        position: 1,
        name: 'Enter Recipient Details',
        text: 'Type the recipient name, birthday date, and a heartfelt personal message.',
        url: `${siteUrl}/#create`,
      },
      {
        '@type': 'HowToStep',
        position: 2,
        name: 'Customize Theme & Media',
        text: `Pick a look (Fun & Colorful and Classic Ivory are free; ${COUNTS.vipLooks} more come with VIP), choose a song and add up to ${COUNTS.maxPhotos} photos.`,
        url: `${siteUrl}/#create`,
      },
      {
        '@type': 'HowToStep',
        position: 3,
        name: 'Generate & Share',
        text: 'Generate the free birthday page and share the link on WhatsApp, by email or anywhere else. Upgrade later if you want more; the link stays the same.',
        url: `${siteUrl}/#create`,
      },
    ],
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

export function getGreetingCardSchema(siteUrl, pageData) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CreativeWork',
    additionalType: 'https://schema.org/VisualArtwork',
    name: `Happy Birthday ${pageData.recipientName}!`,
    description: pageData.message || `A personalized digital birthday greeting page for ${pageData.recipientName}.`,
    url: `${siteUrl}/b/${pageData.id}`,
    dateCreated: pageData.createdAt ? new Date(pageData.createdAt).toISOString() : new Date().toISOString(),
    author: {
      '@type': 'Organization',
      name: 'BirthdayGen',
      url: siteUrl,
    },
    interactionStatistic: {
      '@type': 'InteractionCounter',
      interactionType: 'https://schema.org/ViewAction',
      userInteractionCount: pageData.viewCount > 0 ? pageData.viewCount : 1,
    },
  };
}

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
    })),
  };
}

export function getCollectionSchema(siteUrl, category) {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: category.metaTitle || category.title,
    description: category.metaDescription || category.shortDescription,
    url: category.canonicalUrl || `${siteUrl}/wishes/${category.slug}`,
    dateModified: SITE_DATE_MODIFIED,
    publisher: {
      '@type': 'Organization',
      name: 'BirthdayGen',
      url: siteUrl,
    },
  };
}

/**
 * VideoObject schema for the app demo video.
 * Set NEXT_PUBLIC_DEMO_VIDEO_URL env var to the publicly hosted video URL
 * (e.g. a YouTube link or Vercel Blob URL after uploading birthday.mov).
 */
export function getVideoObjectSchema(siteUrl) {
  const videoUrl = process.env.NEXT_PUBLIC_DEMO_VIDEO_URL;
  if (!videoUrl) return null;

  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: 'BirthdayGen Demo — Create a Free Personalized Birthday Website',
    description:
      'Watch how BirthdayGen lets you build an interactive birthday website in under 30 seconds — gift reveal, mic-powered candle blowing, photo gallery, custom music and instant WhatsApp sharing.',
    thumbnailUrl: `${siteUrl}/api/og?name=Friend&theme=fun`,
    contentUrl: videoUrl,
    embedUrl: videoUrl,
    uploadDate: '2024-09-01T00:00:00+05:30',
    duration: 'PT1M',
    publisher: {
      '@type': 'Organization',
      name: 'BirthdayGen',
      logo: {
        '@type': 'ImageObject',
        url: `${siteUrl}/icon.svg`,
      },
    },
    inLanguage: 'en-US',
  };
}
