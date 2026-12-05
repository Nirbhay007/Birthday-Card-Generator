/**
 * The English wish library in the shape the older pages read (WISH_CATEGORIES).
 *
 * The content itself lives one file per hub in src/content/wishes/en/ (see
 * src/content/schema.js); this module only reshapes it. Only live (approved)
 * hubs are listed. New code reads src/content/wishes/index.js directly.
 */
import wishHubs from '../content/wishes/en/index.js';
import { entryWishes, fillEntry, isLive } from '../content/schema.js';
import { WISH_HUB_SLUGS, wishHubPrefill } from './hubPrefill.js';

/**
 * Hub copy is written with the year it was authored in ("… Wishes (2026)").
 * withCurrentYear() swaps that year for the current one at render time, so
 * titles never go stale on 1 January: the hub pages revalidate daily.
 */
const AUTHORED_YEAR = 2026;
const AUTHORED_YEAR_RE = new RegExp(`\\b${AUTHORED_YEAR}\\b`, 'g');
export function withCurrentYear(text) {
  return typeof text === 'string' ? text.replace(AUTHORED_YEAR_RE, String(new Date().getFullYear())) : text;
}

function toCategory(entry) {
  const e = fillEntry(entry, { year: AUTHORED_YEAR });
  return {
    slug: e.slug,
    title: e.h1,
    navTitle: e.nav,
    shortDescription: e.short || e.description,
    metaTitle: e.title,
    metaDescription: e.description,
    intro: e.intro.join(' '),
    tips: e.tips,
    faqs: e.faqs.map((f) => ({ question: f.q, answer: f.a })),
    wishes: entryWishes(entry).map(({ id, text, tags }) => ({ id, text, tags })),
  };
}

export const WISH_CATEGORIES = wishHubs.filter(isLive).map(toCategory);

export function getCategoryBySlug(slug) {
  return WISH_CATEGORIES.find((category) => category.slug === slug);
}

export function getAllCategories() {
  return WISH_CATEGORIES;
}

/**
 * Hub slug → the generator's relationship value (the 'Relationship' radio
 * labels in CreateForm). Only slugs with an exact generator match are listed,
 * so writePrefill() never sends a relationship the form cannot select.
 * Derived from src/lib/hubPrefill.js, the one table behind every hub CTA.
 */
export const HUB_RELATIONSHIPS = Object.fromEntries(
  WISH_HUB_SLUGS.map((slug) => [slug, wishHubPrefill(slug).relationship]).filter(([, relationship]) => relationship),
);

/** The generator relationship for a hub slug, or null. */
export function getRelationshipForSlug(slug) {
  return HUB_RELATIONSHIPS[slug] || null;
}

/**
 * Collections grouped for the /wishes index. Every slug appears once; any
 * category added later and not listed here falls into a trailing "More" group.
 */
export const WISH_GROUPS = [
  { id: 'love', title: 'Love and romance', slugs: ['romantic', 'husband', 'wife', 'boyfriend', 'girlfriend', 'crush'] },
  { id: 'friends', title: 'Friends', slugs: ['best-friend', 'friend', 'funny', 'short-sweet'] },
  { id: 'family', title: 'Family', slugs: ['mom', 'dad', 'sister', 'brother', 'son', 'daughter', 'grandma', 'grandpa', 'uncle', 'aunt', 'cousin', 'nephew', 'niece', 'family', 'bhabhi', 'jiju', 'sister-in-law', 'brother-in-law', 'mother-in-law', 'father-in-law', 'daughter-in-law'] },
  { id: 'languages', title: 'In your language', slugs: ['marathi', 'tamil', 'telugu', 'bengali', 'punjabi', 'kannada'] },
  { id: 'work', title: 'Work and school', slugs: ['coworker', 'boss', 'teacher', 'employee'] },
  { id: 'moments', title: 'Captions, quotes and more', slugs: ['milestones', 'belated', 'captions', 'whatsapp-status', 'quotes', 'kids', 'myself', 'with-name'] },
];

/** [{ id, title, categories: [category] }] with every category placed exactly once. */
export function getGroupedCategories() {
  const bySlug = new Map(WISH_CATEGORIES.map((c) => [c.slug, c]));
  const placed = new Set();
  const groups = WISH_GROUPS.map((g) => {
    const categories = g.slugs.map((slug) => bySlug.get(slug)).filter(Boolean);
    categories.forEach((c) => placed.add(c.slug));
    return { id: g.id, title: g.title, categories };
  }).filter((g) => g.categories.length > 0);
  const rest = WISH_CATEGORIES.filter((c) => !placed.has(c.slug));
  if (rest.length) groups.push({ id: 'more', title: 'More collections', categories: rest });
  return groups;
}

/** The group a slug belongs to, or null. */
export function getGroupForSlug(slug) {
  return getGroupedCategories().find((g) => g.categories.some((c) => c.slug === slug)) || null;
}

/** Total number of wishes across every collection (derived, never hard-coded). */
export function getTotalWishCount() {
  return WISH_CATEGORIES.reduce((sum, c) => sum + (Array.isArray(c.wishes) ? c.wishes.length : 0), 0);
}
