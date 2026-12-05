/**
 * Small helpers the hub templates share: the card source of a hub, the
 * generator hand-off of its CTA and the heading a festival card carries.
 * Server-safe, no React.
 */
import { isFreeLook } from '@/lib/entitlements';
import { LOCALES } from '@/lib/i18n/locales';

/** 'wishes/sister' (English) or 'hi/wishes/sister': the card source a hub stamps on a card made from it. */
export function cardSource(lang, kind, slug) {
    const prefix = LOCALES[lang].prefix.replace(/^\//, '');
    return `${prefix ? `${prefix}/` : ''}${kind}/${slug}`;
}

/**
 * What a hub's "Make a free card" writes for the generator (lib/prefill.js
 * drops anything it does not accept). Keys a hub does not set are sent as null
 * so a hand-off left over from another hub cannot leak into this card.
 * The look is only suggested when it is free for the card (a festival's own
 * look is free on its occasion's card).
 */
export function ctaPrefill({ lang, generator = {}, occasion = null, date = null }) {
    const theme = generator.theme && isFreeLook(generator.theme, occasion) ? generator.theme : null;
    return {
        source: occasion ? 'occasion' : lang === 'en' ? 'hub' : 'lang',
        relationship: generator.relationship || null,
        theme,
        occasion,
        date,
        cardLang: lang === 'hi' ? 'hi' : null,
    };
}

/** The tracked CTA label of a hub: wish_create (English wishes), occasion_create, lang_hub_create. */
export function ctaLabel({ lang, occasion }) {
    if (occasion) return 'occasion_create';
    return lang === 'en' ? 'wish_create' : 'lang_hub_create';
}

/**
 * The line a festival card opens with, for the previews only (the card itself
 * takes its copy from occasionCopy.js once that lands). Null for an occasion
 * without a card heading of its own.
 */
export const PREVIEW_HEADINGS = {
    christmas: 'Merry Christmas',
    'new-year': 'Happy New Year',
    'valentines-day': "Happy Valentine's Day",
    eid: 'Eid Mubarak',
    holi: 'Happy Holi',
    'mothers-day': "Happy Mother's Day",
    'fathers-day': "Happy Father's Day",
    'friendship-day': 'Happy Friendship Day',
    'raksha-bandhan': 'Happy Raksha Bandhan',
    'teachers-day': "Happy Teachers' Day",
    diwali: 'Happy Diwali',
    wedding: 'Congratulations',
    graduation: 'Congratulations',
    farewell: 'Farewell',
    'get-well': 'Get Well Soon',
    'thank-you': 'Thank You',
    congratulations: 'Congratulations',
    retirement: 'Happy Retirement',
    anniversary: 'Happy Anniversary',
};
