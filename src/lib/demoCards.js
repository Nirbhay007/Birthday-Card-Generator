/**
 * Demo cards: /demo/vip, /demo/premiere, one per opening (/demo/popup, foil,
 * plane, stardust) and /demo/group (the live party with pretend friends).
 *
 * Fixed sample data for a card nobody owns (Riya, from Aman), built through
 * the same buildClientPage() the real card page uses, so a demo shows exactly
 * what the plan switches on and nothing more. There is no database row: the
 * ids start with "demo-", which no real card id does (they are cuids), and
 * the react route ignores them.
 *
 * Honest by construction: the people are made up, there is no voice file
 * (the sample is not a real recording), there is no song (a "Their song" is
 * written and sung for one person, and no sample of one exists to show), the
 * photos are the site's own illustrations and sample, and the page says
 * "Demo" (the ribbon from BirthdayExperience's `demo` prop plus DemoFooter).
 * The party's friends are labelled "pretend" by the party layer itself.
 */
import { buildClientPage } from '@/lib/entitlements';
import { PARTY_LIVE } from '@/lib/features';

// The only sample photo shipped in /public, and three illustrations (public/demo)
// that stand in for a dated memory lane.
const SAMPLE_PHOTO = '/sample-memory.jpg';

const MESSAGE = [
    'Riya, happy birthday.',
    'You turn ordinary Tuesdays into something worth remembering.',
    'Thank you for the late-night chai, the terrible puns, and for believing in me before I did.',
    'I hope this year is as kind to you as you are to everyone around you.',
    'Cake first. Everything else after.',
].join(' ');

const BASE = {
    recipientName: 'Riya',
    senderName: 'Aman',
    relationship: 'Partner',
    age: 25,
    message: MESSAGE,
    birthdayDate: null,
    loves: 0,
    viewCount: 0,
    revealAt: null,
    voiceUrl: null,
    photos: [{ id: 'demo-photo-1', url: SAMPLE_PHOTO, order: 0 }],
};

// "Through the years": three dated illustrations and the sample photo, undated (it stays in "More memories").
const LANE_PHOTOS = [
    { id: 'demo-lane-2009', url: '/demo/lane-2009.svg', takenYear: 2009, takenMonth: 6, caption: 'The cake leaned. You called it perfect.', order: 0 },
    { id: 'demo-lane-2014', url: '/demo/lane-2014.svg', takenYear: 2014, takenMonth: 11, caption: 'Kite day on the hill. The string snapped and you laughed.', order: 1 },
    { id: 'demo-lane-2019', url: '/demo/lane-2019.svg', takenYear: 2019, takenMonth: 5, caption: 'Our first trip, just us and the sea.', order: 2 },
    { id: 'demo-photo-1', url: SAMPLE_PHOTO, order: 3 },
];

const MUMBAI = { id: 'g1275339', n: 'Mumbai', cc: 'IN', lat: 19.1, lng: 72.9 };
const TORONTO = { id: 'g6167865', n: 'Toronto', cc: 'CA', lat: 43.7, lng: -79.4 };

const SECRET_GIFT = 'Dinner at your favourite place this Saturday. Table for two is booked.';

const DEMOS = {
    vip: {
        ...BASE,
        id: 'demo-vip',
        plan: 'vip',
        theme: 'royal',
        music: 'musicbox',
        photos: LANE_PHOTOS,
    },
    premiere: {
        ...BASE,
        id: 'demo-premiere',
        plan: 'premiere',
        theme: 'midnight',
        music: 'piano',
        secretGift: SECRET_GIFT,
        // The night sky she was born under: 14 March 2001, 9:40 PM, Pune.
        bornOn: '2001-03-14',
        bornTime: '21:40',
        bornPlace: 'Pune',
        bornLat: 18.5,
        bornLon: 73.9,
        bornTz: 'Asia/Kolkata',
    },
    // One card per opening.
    popup: { ...BASE, id: 'demo-popup', plan: 'vip', theme: 'princess', music: 'musicbox', edition: 'popup' },
    foil: { ...BASE, id: 'demo-foil', plan: 'vip', theme: 'holo', music: 'party', edition: 'foil' },
    plane: { ...BASE, id: 'demo-plane', plan: 'premiere', theme: 'sunset', music: 'acoustic', edition: 'plane', fromPlace: MUMBAI, toPlace: TORONTO },
    stardust: { ...BASE, id: 'demo-stardust', plan: 'premiere', theme: 'midnight', music: 'piano', edition: 'stardust' },
    // Group: the live party, with three pretend friends (client only; nothing is joined or sent).
    group: { ...BASE, id: 'demo-group', plan: 'group', isGroup: true, theme: 'aurora', music: 'party' },
};

export const DEMO_OPENINGS = ['popup', 'foil', 'plane', 'stardust'];

/** Every demo page. The party demo exists only while the live party does (flag off: /demo/group is a 404). */
export const DEMO_SLUGS = ['vip', 'premiere', ...DEMO_OPENINGS, ...(PARTY_LIVE ? ['group'] : [])];

export const DEMO_TITLES = {
    vip: 'See a VIP birthday card (demo)',
    premiere: 'See a Premiere birthday surprise (demo)',
    popup: 'See a pop-up birthday card (demo)',
    foil: 'See a holo foil birthday card (demo)',
    plane: 'See a paper plane birthday surprise (demo)',
    stardust: 'See a stardust birthday surprise (demo)',
    group: 'See a live party birthday card (demo)',
};

/** What each demo is, for DemoFooter: the plan to make it on and the line that names it. */
export const DEMO_INFO = {
    vip: { plan: 'vip', label: 'the VIP demo' },
    premiere: { plan: 'premiere', label: 'the Premiere demo' },
    popup: { plan: 'vip', label: 'the pop-up card' },
    foil: { plan: 'vip', label: 'the holo foil' },
    plane: { plan: 'premiere', label: 'the paper plane' },
    stardust: { plan: 'premiere', label: 'the stardust opening' },
    group: { plan: 'group', label: 'the live party' },
};

// The other demos each page points at (the ones a visitor will want next).
const NEXT_DEMOS = {
    vip: ['popup', 'foil', 'premiere'],
    popup: ['foil', 'vip', 'premiere'],
    foil: ['popup', 'vip', 'premiere'],
    premiere: ['plane', 'stardust', 'vip', 'group'],
    plane: ['stardust', 'premiere', 'vip', 'group'],
    stardust: ['plane', 'premiere', 'vip', 'group'],
    group: ['premiere', 'vip'],
};

export function isDemoPlan(plan) {
    return typeof plan === 'string' && DEMO_SLUGS.includes(plan);
}

/** → [{ slug, label }]: the demos DemoFooter links to from `slug` ("the paper plane"). */
export function demoLinks(slug) {
    return (NEXT_DEMOS[slug] || []).filter((s) => DEMO_SLUGS.includes(s)).slice(0, 3).map((s) => ({ slug: s, label: DEMO_INFO[s].label }));
}

/**
 * → { clientPage, photos } for a demo slug, or null for anything else.
 * clientPage carries isDemo: true (ReplyCard and the footer key off it).
 * photos are what a browser gets (clientPhotos: years and captions where the plan has the memory lane).
 */
export function getDemoCard(plan) {
    if (!isDemoPlan(plan)) return null;
    const { clientPage, clientPhotos } = buildClientPage(DEMOS[plan]);
    return {
        clientPage: { ...clientPage, isDemo: true },
        photos: clientPhotos,
    };
}
