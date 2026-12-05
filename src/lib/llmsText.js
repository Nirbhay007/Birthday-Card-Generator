/**
 * The text of /llms.txt and /llms-full.txt, built from the same modules the
 * site renders from, so it cannot drift: prices from pricing.js, looks from
 * cardLooks.js, openings from the editions catalogue, and every link from the
 * content registries (live hubs only: a draft is never listed).
 *
 * Features that wait for a switch (songs, reactions, the live party room,
 * occasion cards) appear only when their flag is on in this build, exactly as
 * they do on the site. Both routes are force-static, so this runs at build.
 *
 * Plain functions, no React: used by src/app/llms.txt and src/app/llms-full.txt.
 */
import {
    COUNTS, FEATURE_MATRIX, PASS_CARD_LIMIT, PASS_DAYS, PLANS, PREMIERE_ENABLED, PREMIERE_MIDNIGHT_LINE,
    REFUND_LIVE, REFUND_POLICY, SONG, SONGS_LIVE, groupSplit, priceOf, upgradeQuote,
} from './pricing';
import { OCCASION_CARDS_ENABLED, PARTY_LIVE, REACTIONS_LIVE } from './features';
import { CARD_LOOKS, LOOK_GROUPS } from './cardLooks';
import { EDITIONS } from './editions/catalog';
import { OCCASIONS } from './occasions';
import { AGE_PAGES, getTotalAgeWishCount, ordinal } from './ageWishesData';
import { WISH_CATEGORIES, getGroupedCategories, getTotalWishCount } from './wishesData';
import { LANGS, LOCALES, OCCASIONS_INDEX_PATH, landingPath, occasionPath, wishPath } from './i18n/locales';
import { SITE_NAME, absoluteUrl } from './site';
import { LANDING_ENTRIES } from '../content/landing/index.js';
import { OCCASION_ENTRIES } from '../content/occasions/index.js';
import { WISH_ENTRIES } from '../content/wishes/index.js';
import { TOOL_SLUGS, isLive, wishCount } from '../content/schema.js';

const CREATOR = '[@nirbhay007singh](https://x.com/nirbhay007singh)';

// Matrix rows that belong to a switch; the rest always show.
const FLAGGED_ROWS = { reaction: REACTIONS_LIVE, party: PARTY_LIVE };

const TOOLS = {
    'age-calculator': {
        name: 'Age calculator',
        line: 'Exact age in years, months and days, the weekday of birth, days lived, the next birthday and the 10,000th day. Runs on the device; nothing you enter is sent anywhere.',
    },
    'birthday-countdown': {
        name: 'Birthday countdown',
        line: 'Days, hours and minutes until a birthday, the weekday it falls on and the age they turn. Runs on the device; nothing you enter is sent anywhere, and the share link holds only the day and month.',
    },
};

const both = (tierId) => {
    const inr = priceOf(tierId, 'IN').label;
    const usd = priceOf(tierId, 'INTL').label;
    return { inr, usd, line: `${inr} (${usd} outside India)` };
};

const link = (name, path) => `[${name}](${absoluteUrl(path)})`;
const bullets = (items) => items.map((i) => `- ${i}`).join('\n');

function matrixRows() {
    return FEATURE_MATRIX.filter((row) => FLAGGED_ROWS[row.id] ?? true);
}

/** What a plan adds on top of the one before it, as plain phrases. */
function planAdds(plan, previous) {
    const out = [];
    for (const row of matrixRows()) {
        const v = row[plan];
        if (!v || (previous && row[previous] === v)) continue;
        out.push(v === true ? row.label : `${row.label}: ${v}`);
    }
    return out;
}

function planLadder() {
    const ladder = [['free', null], ['vip', 'free']];
    if (PREMIERE_ENABLED) ladder.push(['premiere', 'vip']);
    ladder.push(['group', PREMIERE_ENABLED ? 'premiere' : 'vip']);
    return ladder;
}

const TIER_OF = { vip: 'card_vip', premiere: 'card_premiere', group: 'group_card' };

function planPrice(plan) {
    if (plan === 'free') return { inr: '₹0', usd: '$0' };
    return both(TIER_OF[plan]);
}

function plansTable() {
    const rows = planLadder().map(([plan, previous]) => {
        const { inr, usd } = planPrice(plan);
        const adds = planAdds(plan, previous).join('; ');
        const lead = previous ? `Everything in ${PLANS[previous].name}, plus: ` : '';
        return `| ${PLANS[plan].name} | ${inr} | ${usd} | ${lead}${adds} |`;
    });
    const universe = both('universe');
    rows.push(`| ${PLANS.universe.name} | ${universe.inr} | ${universe.usd} | ${PLANS.universe.tagline}. A separate product, not a card plan |`);
    return ['| Plan | India | Outside India | What it adds |', '|---|---|---|---|', ...rows].join('\n');
}

function upgradeLine() {
    const parts = [];
    const pair = (from, to, fromName, toName) => {
        if (from === 'premiere' && !PREMIERE_ENABLED) return;
        if (to === 'premiere' && !PREMIERE_ENABLED) return;
        const q = upgradeQuote(TIER_OF[to], from, 'IN');
        const qi = upgradeQuote(TIER_OF[to], from, 'INTL');
        parts.push(`${fromName} to ${toName} ${q.label} (${qi.label})`);
    };
    pair('vip', 'premiere', 'VIP', 'Premiere');
    pair('vip', 'group', 'VIP', 'Group card');
    pair('premiere', 'group', 'Premiere', 'Group card');
    return parts.join(', ');
}

/** Live wish collections of a language: [{ name, path }] (English also gets its descriptions in the full file). */
function liveWishHubs(lang) {
    return WISH_ENTRIES[lang]
        .filter(isLive)
        .map((e) => ({ name: e.nav || e.h1 || e.slug, path: wishPath(lang, e.slug), entry: e }));
}

function liveOccasionHubs(lang) {
    return OCCASION_ENTRIES[lang]
        .filter(isLive)
        .map((e) => ({ name: e.nav || OCCASIONS[e.slug]?.name || e.slug, path: occasionPath(lang, e.slug), entry: e }));
}

function liveLandings() {
    return ['hi', 'hinglish']
        .filter((lang) => isLive(LANDING_ENTRIES[lang]))
        .map((lang) => ({ lang, name: LOCALES[lang].nativeName, english: LOCALES[lang].name, path: landingPath(lang) }));
}

const POPULAR = ['best-friend', 'romantic', 'funny', 'mom', 'dad', 'sister', 'brother', 'husband', 'wife', 'girlfriend', 'boyfriend', 'belated', 'short-sweet'];

function passLine() {
    const price = both('pass');
    return `${price.line} for Premiere on up to ${PASS_CARD_LIMIT} of your cards for ${PASS_DAYS === 365 ? 'a year' : `${PASS_DAYS} days`}`;
}

function songLines() {
    if (!SONGS_LIVE) return [];
    const price = both('song');
    return [
        `**Their song**: an add-on at ${price.line} per card, on any plan. An AI-written, AI-sung birthday song of about ${SONG.lengthSec} seconds with their name in it, with ${SONG.takes} takes to choose from. It plays when they open the card, and the lyrics and music are labelled as made with AI. Lyrics can be drafted and previewed free (${SONG.freeDrafts} drafts); the recorded song is paid.`,
    ];
}

function oneLiner() {
    return `Free to make; one-time upgrades from ${both('card_vip').line}. No signup, no app, no subscription.`;
}

/** /llms.txt: the short version, a summary and the pages worth knowing. */
export function buildLlmsTxt() {
    const popular = POPULAR.map((slug) => WISH_CATEGORIES.find((c) => c.slug === slug)).filter(Boolean);
    const landings = liveLandings();
    const occasions = liveOccasionHubs('en');
    const toolLines = TOOL_SLUGS.filter((s) => TOOLS[s]).map((s) => `- ${link(TOOLS[s].name, `/tools/${s}`)}: ${TOOLS[s].line}`);

    const sections = [];

    sections.push(`# ${SITE_NAME}

> ${SITE_NAME} (${absoluteUrl('/')}) is a free, no-signup web tool that turns a name, a message and a few photos into an interactive birthday website, shareable on WhatsApp in one tap. The recipient opens a gift, blows out real candles with the microphone (or a tap) and reads your message. ${oneLiner()}

The full documentation is in ${link('llms-full.txt', '/llms-full.txt')}.`);

    sections.push(`## What it does

${SITE_NAME} makes a private link (\`/b/[id]\`) that opens as a birthday experience:

${bullets([
    `**A gift reveal**: they tap a gift box with their name on it. ${EDITIONS.length} ways to open exist (${EDITIONS.map((e) => e.name).join(', ')}); the gift box is free.`,
    '**Real candle blowing**: the microphone hears a real breath and puts the candles out. A tap works without a mic.',
    '**Your message**: in the chosen look; on paid cards it can write itself in ink on paper.',
    `**Photos and music**: ${COUNTS.freePhotos} photos and the classic song are free; ${COUNTS.maxPhotos} photos and ${COUNTS.songs} background songs come with VIP.`,
    `**${CARD_LOOKS.length} looks**: ${COUNTS.freeLooks} free, ${COUNTS.vipLooks} with VIP and above.`,
])}`);

    sections.push(`## Plans (one-time prices, no subscription)

${plansTable()}

${bullets([
    'Every card is created free first; paying is optional and happens afterwards.',
    `Upgrades apply to the same link, even after it has been sent, and cost only the difference: ${upgradeLine()}.`,
    `Payments: UPI, cards and netbanking through Razorpay. ${REFUND_LIVE ? REFUND_POLICY.line : `Refund terms: ${absoluteUrl('/refund-policy')}`}`,
])}

### Other products
${bullets([
    `**${PLANS.pass.name}**: ${passLine()}. One payment, one private link, no account. Details: ${absoluteUrl('/pass')}`,
    `**${PLANS.universe.name}**: ${both('universe').line}. A cinematic love letter at its own link for a partner, an anniversary or a friend. Details: ${absoluteUrl('/premium')}`,
    `**${SITE_NAME} for Teams**: one Group card the whole team signs from one link, for HR, office managers and team leads. Details: ${absoluteUrl('/teams')}`,
    ...songLines(),
])}`);

    sections.push(`## Free tools

${toolLines.join('\n')}`);

    const wishesLines = [
        `- ${link('Birthday wishes library', '/wishes')}: ${getTotalWishCount()} copyable wishes in ${WISH_CATEGORIES.length} collections, by relationship and style`,
        `- ${link('Wishes by milestone age', '/ages')}: ${AGE_PAGES.length} ages, from the ${ordinal(Math.min(...AGE_PAGES.map((a) => Number(a.age))))} to the ${ordinal(Math.max(...AGE_PAGES.map((a) => Number(a.age))))} birthday`,
        ...popular.map((c) => `- ${link(c.navTitle, `/wishes/${c.slug}`)}`),
    ];
    sections.push(`## Wishes\n\n${wishesLines.join('\n')}`);

    if (occasions.length) {
        sections.push(`## Occasions beyond birthdays\n\n- ${link('All occasions', OCCASIONS_INDEX_PATH)}\n${occasions.map((o) => `- ${link(o.name, o.path)}`).join('\n')}`);
    }

    sections.push(`## Languages\n\n${landings.length
        ? landings.map((l) => `- ${link(`${l.name} (${l.english})`, l.path)}: birthday wishes written in ${l.english}`).join('\n')
        : 'The wishes library is in English today. Hindi and Hinglish collections are not published yet.'}`);

    sections.push(`## Privacy

${bullets([
    'No account, ever. Email or phone is collected only for reminders, receipts or scheduled delivery.',
    'Card pages (`/b/[id]`) are `noindex`, so names and photos never reach search results.',
    'Free-card photos are deleted 7 days after the birthday unless the free yearly reminder is on; paid cards keep theirs.',
    'No data selling and no advertising networks.',
    `Full policy: ${absoluteUrl('/privacy')}`,
])}`);

    sections.push(`## Optional

${bullets([
    `${link('Contact', '/contact')}, ${link('Terms', '/terms')}, ${link('Refund policy', '/refund-policy')}`,
    `Built by ${CREATOR}.`,
])}`);

    return `${sections.join('\n\n')}\n`;
}

function looksSection() {
    const out = [`Free looks cost nothing; the rest come with VIP and above. ${CARD_LOOKS.length} in all.`];
    for (const group of LOOK_GROUPS) {
        const looks = CARD_LOOKS.filter((l) => l.group === group.id);
        if (!looks.length) continue;
        const tag = group.id === 'free' ? 'no upgrade needed' : 'VIP and above';
        out.push(`\n**${group.label}** (${tag}): ${looks.map((l) => `${l.name} (\`${l.id}\`)`).join(', ')}`);
    }
    return out.join('\n');
}

function openingsSection() {
    const rows = EDITIONS.map((e) => `- **${e.name}** (${e.tag}): ${e.line}${e.note ? ` ${e.note}` : ''}`);
    return `How the card opens is the sender's choice. ${EDITIONS.length} openings:\n\n${rows.join('\n')}`;
}

function scenesSection() {
    const memoryLane = FEATURE_MATRIX.find((r) => r.id === 'memoryLane');
    const sky = FEATURE_MATRIX.find((r) => r.id === 'nightSky');
    const items = [];
    if (memoryLane) {
        items.push(`**Memory lane** (VIP and above): the photos arrive along a line of years, with a caption on each, ending on today. Dates can be read from the photos or typed in.`);
    }
    if (sky) {
        items.push(`**The sky the night they were born** (Premiere and above): from the birth date (and, if given, the time and place), it shows the real moon phase that night, then their name lights up star by star. They can save the image.`);
    }
    return items.length ? `After the candles, a card can tell a short story.\n\n${bullets(items)}` : '';
}

function photoTruth() {
    return bullets([
        `Free cards show ${COUNTS.freePhotos} photos; up to ${COUNTS.maxPhotos} can be uploaded and photos ${COUNTS.freePhotos + 1} to ${COUNTS.maxPhotos} switch on with VIP.`,
        `Paid cards (VIP, ${PREMIERE_ENABLED ? 'Premiere, ' : ''}Group card) show all ${COUNTS.maxPhotos} and keep them forever.`,
        'Free-card photos are removed 7 days after the birthday, unless the free yearly reminder is on.',
    ]);
}

function wishDirectory() {
    const groups = getGroupedCategories();
    const lines = groups.map((g) => `- **${g.title}**: ${g.categories.map((c) => link(c.navTitle, `/wishes/${c.slug}`)).join(', ')}`);
    return `${getTotalWishCount()} copyable wishes in ${WISH_CATEGORIES.length} English collections.\n\n${lines.join('\n')}\n- ${link('Browse all collections', '/wishes')}`;
}

function ageDirectory() {
    const ages = [...AGE_PAGES].sort((a, b) => Number(a.age) - Number(b.age));
    return `Dedicated pages for ${ages.length} milestone ages, ${getTotalAgeWishCount()} wishes in all:\n\n${ages.map((a) => link(ordinal(a.age), `/ages/${a.age}`)).join(', ')}\n\n- ${link('Browse all ages', '/ages')}`;
}

function occasionSection() {
    const hubs = liveOccasionHubs('en');
    const parts = [];
    if (hubs.length) {
        parts.push(`Wishes, messages and ideas for occasions beyond birthdays (${link('all occasions', OCCASIONS_INDEX_PATH)}):\n\n${hubs.map((h) => `- ${link(h.name, h.path)}: ${wishCount(h.entry)} wishes`).join('\n')}`);
    }
    if (OCCASION_CARDS_ENABLED) {
        const names = Object.values(OCCASIONS).map((o) => o.name);
        parts.push(`The card maker also makes cards for other occasions (${names.join(', ')}), not only birthdays.`);
    }
    return parts.join('\n\n');
}

function languageSection() {
    const landings = liveLandings();
    if (!landings.length) {
        return 'The wishes library is in English today. Hindi (हिन्दी) and Hinglish collections are not published yet; this file will list them once they are.';
    }
    const lines = landings.map((l) => {
        const wishes = liveWishHubs(l.lang);
        const occ = liveOccasionHubs(l.lang);
        const detail = [wishes.length ? `${wishes.length} wish collections` : '', occ.length ? `${occ.length} occasions` : ''].filter(Boolean).join(', ');
        return `- ${link(`${l.name} (${l.english})`, l.path)}${detail ? `: ${detail}` : ''}`;
    });
    const hubs = LANGS.filter((lang) => lang !== 'en').flatMap((lang) => liveWishHubs(lang).map((h) => `  - ${link(`${LOCALES[lang].name}: ${h.name}`, h.path)}`));
    return `${lines.join('\n')}${hubs.length ? `\n${hubs.join('\n')}` : ''}`;
}

function toolsSection() {
    return `Free, no signup, and private: both run in the browser and nothing you enter is sent anywhere.\n\n${TOOL_SLUGS.filter((s) => TOOLS[s]).map((s) => `- ${link(TOOLS[s].name, `/tools/${s}`)}: ${TOOLS[s].line}`).join('\n')}`;
}

function faqSection() {
    const vip = both('card_vip');
    const lines = [];
    const q = (question, answer) => lines.push(`### ${question}\n${answer}`);
    q(`What is ${SITE_NAME}?`, 'A free birthday website maker. It makes an interactive page (gift reveal, your message, photos, music and microphone-powered candle blowing) that you share as a link. No signup needed.');
    q('How does the candle blowing work?', "With permission, the page listens to the microphone through the browser's Web Audio API and detects the sound of a breath. The flames go out with smoke and confetti. If the mic is off or unavailable, a tap blows them out.");
    q(`Is ${SITE_NAME} free?`, `Yes. Making, previewing and sharing a card is free. One-time upgrades start at ${vip.line}; there is no subscription.`);
    q('Can I upgrade after sending the link?', `Yes. Upgrades apply to the same link immediately, and you pay only the difference between plans.`);
    q('Do I need an account?', 'No. There is no account, password or sign-up, including for paid plans.');
    q(`What is the ${PLANS.pass.name}?`, `${passLine()}. It is bought once and redeemed on your own cards with a private key; there is no account.`);
    if (PREMIERE_ENABLED) {
        q('What does Premiere add over VIP?', `${PREMIERE_MIDNIGHT_LINE}, with a live countdown until then. It also adds your voice note (up to ${COUNTS.voiceSeconds} seconds), a birthday film, a secret gift they scratch to reveal (up to ${COUNTS.secretGiftChars} characters), the night-sky scene, an open receipt and scheduled delivery.`);
    }
    q('What is a Group card?', `One link everyone can sign. Their wishes appear on a wall inside the card, and the owner can hide any wish. It includes everything in ${PREMIERE_ENABLED ? 'Premiere' : 'VIP'}. ${groupSplit(6, 'IN').label}; friends settle up among themselves and ${SITE_NAME} never collects money from contributors.`);
    if (SONGS_LIVE) {
        q('What is "Their song"?', `A paid add-on for one card: an AI-written, AI-sung birthday song with their name, about ${SONG.lengthSec} seconds, ${SONG.takes} takes. It is separate from the ${COUNTS.songs} background songs that VIP offers as the card's music.`);
    }
    q('How do I share a card on WhatsApp?', "After the card is made, tap the WhatsApp button. A chat opens with a link preview showing the recipient's name and look.");
    q('How long does a card stay online?', 'The link stays online. On free cards, photos are removed 7 days after the birthday unless the free yearly reminder is on; paid cards keep their photos.');
    q('Is my data private?', `Yes. No data is sold and there are no advertising networks. Card pages are \`noindex\`. Details: ${absoluteUrl('/privacy')}`);
    q('Does it work on a phone?', "Yes. It is built mobile-first for Android Chrome, iOS Safari and WhatsApp's in-app browser. Nothing to download.");
    return lines.join('\n\n');
}

/** /llms-full.txt: the long version. */
export function buildLlmsFullTxt() {
    const reactionLine = REACTIONS_LIVE
        ? 'On Premiere and above the sender can ask the recipient (18 or older) to record a short reaction. The recipient decides: nothing is recorded unless they accept, and nothing is uploaded until they tap Send. Only the sender can watch it.'
        : '';
    const partyLine = PARTY_LIVE
        ? 'On a Group card, friends can join a live party room around the opening: names and emoji reactions, with no camera or microphone.'
        : '';

    const sections = [
        ['Overview', `${SITE_NAME} turns a text message or a PDF into something that opens on any phone.

${bullets([
    '**Real candle blowing**: the Web Audio API listens to the microphone, with a tap fallback.',
    '**Gift reveal**: they tap a gift box with their name on it and it bursts open.',
    `**Photos and music**: a mobile-first gallery and ${COUNTS.songs} background songs on paid cards.`,
    '**No friction**: free to create, no app, no account, no password.',
    "**WhatsApp-ready**: link previews show the recipient's name and look.",
])}`],

        ['Plans and pricing', `All payments are one-time; there is no subscription. Every card is created free first and upgraded on the same link.

${plansTable()}

Upgrades cost only the difference: ${upgradeLine()}.

${bullets([
    `Payments: UPI, cards and netbanking, secured by Razorpay. ${REFUND_LIVE ? REFUND_POLICY.line : `Refund terms: ${absoluteUrl('/refund-policy')}`}`,
    `Group card split: ${groupSplit(6, 'IN').label} (${groupSplit(6, 'INTL').each} each outside India). Friends settle up among themselves.`,
    ...(PREMIERE_ENABLED ? [`Premiere: ${PREMIERE_MIDNIGHT_LINE}. The opening time is the sender's local midnight.`] : []),
    ...(reactionLine ? [reactionLine] : []),
    ...(partyLine ? [partyLine] : []),
])}

### Photos
${photoTruth()}

### ${PLANS.pass.name}
${passLine()}.

${bullets(PLANS.pass.outcomes)}

### ${PLANS.universe.name}
${both('universe').line}. A separate product at ${absoluteUrl('/premium')}: a cinematic page with a long letter, up to 6 reasons and 3 promises, a photo album, a film and a keepsake. Write and preview it free; unlock it to share.

### ${SITE_NAME} for Teams
One Group card the whole team signs from one link, for HR, office managers and team leads. Colleagues add a wish from their own phones with no account; the birthday person opens one card. ${link('Teams page', '/teams')}.${SONGS_LIVE ? `

### Their song
${songLines()[0].replace('**Their song**: an ', 'An ')}` : ''}`],

        ['Looks', looksSection()],
        ['Openings', openingsSection()],
        ['Story scenes', scenesSection()],

        ['How it works', `${bullets([
    `Open ${link('the generator', '/#create')}.`,
    'Enter their name, the birthday and your name.',
    'Write a message, or pick one from the wishes library, and choose a look and a song.',
    `Add photos if you like (${COUNTS.freePhotos} show on a free card, up to ${COUNTS.maxPhotos} with VIP and above).`,
    'Tap the button to make the card and get a private link.',
    'Share it on WhatsApp or copy the link. Upgrade the same link later if you want to.',
])}

About a minute from start to link.`],

        ['What the birthday person sees', `${bullets([
    'A gift box with their name; tap to open.',
    'A cake with lit candles; blow into the microphone, or tap.',
    "The sender's message in the look's typography (on paid cards it can write itself in ink).",
    'Photos, and the music if the sender chose one.',
    ...(PREMIERE_ENABLED ? ["Premiere cards can open at midnight, play the sender's voice note and a birthday film, and end with a secret gift to scratch."] : []),
    'Group cards show a wall of wishes from everyone who signed.',
])}

The recipient never sees prices or upgrade prompts on a paid card.`],

        ['Free tools', toolsSection()],
        ['Wish directory', wishDirectory()],
        ['Milestone ages', ageDirectory()],
        ['Occasions', occasionSection()],
        ['Hindi and Hinglish', languageSection()],
        ['Frequently asked questions', faqSection()],

        ['Accessibility', bullets([
    'Works in any modern browser with no plugins.',
    'Microphone access is optional; a tap always works.',
    'High-contrast looks are available, including Classic Ivory and Arctic Aurora.',
    'Interactive elements work with a keyboard, and animations respect the reduced-motion setting.',
])],

        ['Privacy', bullets([
    'No account or password, ever.',
    'Photos and voice notes are stored only to show the card; on free cards they are deleted 7 days after the birthday unless the yearly reminder is on.',
    'Email or phone is collected only for reminders, receipts or scheduled delivery.',
    'Card pages (`/b/[id]`) are `noindex`.',
    'No data selling and no advertising networks. Analytics are anonymous product events with no personal data.',
    `Full policy: ${absoluteUrl('/privacy')}`,
])],

        ['Contact', bullets([
    `Creator: Nirbhay Singh, ${CREATOR}`,
    `Website: ${absoluteUrl('/')}`,
    `Support: ${absoluteUrl('/contact')}`,
])],
    ];

    const numbered = sections
        .filter(([, body]) => body)
        .map(([title, body], i) => `## ${i + 1}. ${title}\n\n${body}`);

    const intro = `# ${SITE_NAME}: documentation (llms-full.txt)

> ${SITE_NAME} (${absoluteUrl('/')}) is a free web-based birthday website maker and interactive digital greeting card generator. Creators make a page with photos, music, a personal message and real microphone-activated candle blowing, then share one link. ${oneLiner()}

Built by ${CREATOR}. The short version is ${link('llms.txt', '/llms.txt')}.`;

    return `${[intro, ...numbered].join('\n\n---\n\n')}\n`;
}
