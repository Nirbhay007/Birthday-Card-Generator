/**
 * The words a card says for its occasion: Happy Birthday, Merry Christmas,
 * Happy Diwali... Pure (no imports), so the card, the server-rendered gate and
 * the opening modules all read the same table.
 *
 *   getCardCopy(occasion, lang) -> {
 *     id            'birthday' or the occasion id (null/unknown/'birthday' = birthday)
 *     heading       the line the card opens on. An occasion's heading is the one its
 *                   preview image prints (og.js OG_OCCASION_HEADING); a Hindi card
 *                   (lang 'hi') gets the Hindi greeting where there is one
 *     emoji         the occasion's emoji (the same as src/lib/occasions.js)
 *     surprise      'birthday surprise', 'Christmas surprise'... for labels
 *     shareTitle(name), shareText, description(name)
 *     gateLabel(name)      aria-label of the gift button: 'Open birthday surprise for Riya'
 *     gateSection(name)    aria-label of the gate: 'A birthday surprise for Riya'
 *     sealedSection(name)  aria-label of the sealed gate
 *     badge(planName)      'VIP Birthday Surprise'
 *     keepsakeLabel        'A Birthday Surprise'
 *     moment        'candles' (birthday, anniversary) | 'celebrate' (everything else)
 *     momentCta     the celebrate button's line ('Tap to light the diya'); '' for candles
 *     glyph         the celebrate button's 56 px glyph; '' for candles
 *     turning       true when the candles chip may say "Turning {age}" (birthday only)
 *     replyText     what the recipient sends back on WhatsApp
 *     ogHeading     the preview image's line (Latin only: Satori cannot shape Devanagari)
 *     filmDeck      the premium film's deck for this occasion, or null (birthday uses the
 *                   film's 'birthday' deck; see `id`)
 *   }
 *
 * A birthday in English reads exactly as it always has. cardLang changes the
 * greeting only: the card maker stays in English.
 */

const TABLE = {
    birthday: { heading: 'Happy Birthday', hi: 'जन्मदिन मुबारक', emoji: '🎂', surprise: 'birthday surprise', moment: 'candles' },
    anniversary: { heading: 'Happy Anniversary', hi: 'सालगिरह मुबारक', emoji: '💞', surprise: 'anniversary surprise', moment: 'candles', filmDeck: 'anniversary' },
    christmas: { heading: 'Merry Christmas', emoji: '🎄', surprise: 'Christmas surprise', cta: 'Tap to light the tree' },
    'new-year': { heading: 'Happy New Year', hi: 'नया साल मुबारक', emoji: '🎆', surprise: 'New Year surprise', cta: 'Tap to launch the fireworks' },
    'valentines-day': { heading: "Happy Valentine's Day", emoji: '💌', surprise: "Valentine's Day surprise", cta: 'Tap to send the love', filmDeck: 'valentine' },
    eid: { heading: 'Eid Mubarak', emoji: '🌙', surprise: 'Eid surprise', cta: 'Tap to light the lantern' },
    holi: { heading: 'Happy Holi', hi: 'होली मुबारक', emoji: '🎨', surprise: 'Holi surprise', cta: 'Tap to throw the colours' },
    'mothers-day': { heading: "Happy Mother's Day", emoji: '🌷', surprise: "Mother's Day surprise", cta: 'Tap to celebrate her' },
    'fathers-day': { heading: "Happy Father's Day", emoji: '👔', surprise: "Father's Day surprise", cta: 'Tap to celebrate him' },
    'friendship-day': { heading: 'Happy Friendship Day', emoji: '🤝', surprise: 'Friendship Day surprise', cta: 'Tap to celebrate', filmDeck: 'friendship' },
    'raksha-bandhan': { heading: 'Happy Raksha Bandhan', hi: 'रक्षाबंधन की शुभकामनाएं', emoji: '🪢', surprise: 'Raksha Bandhan surprise', cta: 'Tap to celebrate' },
    'teachers-day': { heading: "Happy Teachers' Day", emoji: '📚', surprise: "Teachers' Day surprise", cta: 'Tap to celebrate' },
    diwali: { heading: 'Happy Diwali', hi: 'शुभ दीपावली', emoji: '🪔', surprise: 'Diwali surprise', cta: 'Tap to light the diya' },
    wedding: { heading: 'Happy Wedding Day', emoji: '💍', surprise: 'wedding surprise', cta: 'Tap to celebrate' },
    graduation: { heading: 'Congratulations, Graduate', emoji: '🎓', surprise: 'graduation surprise', cta: 'Tap to toss the caps' },
    farewell: { heading: 'Farewell and Best Wishes', emoji: '👋', surprise: 'farewell surprise', cta: 'Tap to celebrate' },
    'get-well': { heading: 'Get Well Soon', emoji: '🌻', surprise: 'get well surprise', cta: 'Tap to send some sunshine' },
    'thank-you': { heading: 'Thank You', emoji: '🙏', surprise: 'thank-you surprise', cta: 'Tap to open your thanks' },
    congratulations: { heading: 'Congratulations', emoji: '🎉', surprise: 'congratulations surprise', cta: 'Tap to celebrate' },
    retirement: { heading: 'Happy Retirement', emoji: '🌅', surprise: 'retirement surprise', cta: 'Tap to start the next chapter' },
};

const titleCase = (text) => text.replace(/(^|[\s-])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase());
const article = (text) => (/^[aeiou]/i.test(text) ? 'An' : 'A');

const cache = new Map();

export function getCardCopy(occasion, lang) {
    const id = typeof occasion === 'string' && Object.prototype.hasOwnProperty.call(TABLE, occasion) ? occasion : 'birthday';
    const hindi = lang === 'hi';
    const key = `${id}:${hindi ? 'hi' : 'en'}`;
    const hit = cache.get(key);
    if (hit) return hit;

    const row = TABLE[id];
    const birthday = id === 'birthday';
    const candles = row.moment === 'candles';
    const heading = hindi && row.hi ? row.hi : row.heading;
    const surprise = row.surprise;
    const copy = {
        id,
        heading,
        emoji: row.emoji,
        surprise,
        shareTitle: (name) => `${heading} ${name || ''}! ${row.emoji}`.replace(/\s+!/, '!'),
        shareText: candles ? 'Open this on your phone and blow out the candles! ✨' : `Open this on your phone and ${row.cta.replace(/^Tap to /, '')}! ✨`,
        description: (name) => (birthday
            ? `A special birthday surprise for ${name} - open on your phone to blow out the candles! ✨`
            : `A special surprise for ${name} - open it on your phone! ✨`),
        gateLabel: (name) => `Open ${surprise} for ${name}`,
        gateSection: (name) => `${article(surprise)} ${surprise} for ${name}`,
        sealedSection: (name) => `A sealed ${surprise} for ${name}`,
        badge: (planName) => `${planName} ${titleCase(surprise)}`,
        keepsakeLabel: `${article(surprise)} ${titleCase(surprise)}`,
        moment: row.moment || 'celebrate',
        momentCta: row.cta || '',
        glyph: candles ? '' : row.emoji,
        turning: birthday,
        replyText: birthday
            ? 'I just blew out the candles on my birthday surprise. Thank you!'
            : candles
                ? `I just blew out the candles on our ${surprise}. Thank you!`
                : `I just opened my ${surprise}. Thank you!`,
        ogHeading: row.heading,
        filmDeck: row.filmDeck || null,
    };
    cache.set(key, copy);
    return copy;
}

/**
 * The greeting an opening's poster prints where a plain English birthday card
 * says "Happy Birthday" (EditionPoster `kicker`): '' for that card, so the
 * poster keeps its own text, else the card's heading.
 */
export function posterKicker(page) {
    const copy = getCardCopy(page?.occasion, page?.cardLang);
    return copy.id === 'birthday' && page?.cardLang !== 'hi' ? '' : copy.heading;
}
