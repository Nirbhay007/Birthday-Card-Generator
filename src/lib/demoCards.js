/**
 * Demo cards: /demo/vip and /demo/premiere.
 *
 * Fixed sample data for a card nobody owns (Riya, from Aman), built through
 * the same buildClientPage() the real card page uses, so a demo shows exactly
 * what the plan switches on and nothing more. There is no database row: the
 * ids start with "demo-", which no real card id does (they are cuids), and
 * the react route ignores them.
 *
 * Honest by construction: the people are made up, there is no voice file
 * (the sample is not a real recording), the one photo is the site's own
 * sample, and the page says "Demo" (the ribbon from BirthdayExperience's
 * `demo` prop plus DemoFooter).
 */
import { buildClientPage } from '@/lib/entitlements';

export const DEMO_PLANS = ['vip', 'premiere'];

// The only sample photo shipped in /public.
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

const DEMOS = {
    vip: {
        ...BASE,
        id: 'demo-vip',
        plan: 'vip',
        theme: 'royal',
        music: 'musicbox',
    },
    premiere: {
        ...BASE,
        id: 'demo-premiere',
        plan: 'premiere',
        theme: 'midnight',
        music: 'piano',
        secretGift: 'Dinner at your favourite place this Saturday. Table for two is booked.',
    },
};

export const DEMO_TITLES = {
    vip: 'See a VIP birthday card (demo)',
    premiere: 'See a Premiere birthday surprise (demo)',
};

export function isDemoPlan(plan) {
    return typeof plan === 'string' && Object.prototype.hasOwnProperty.call(DEMOS, plan);
}

/**
 * → { clientPage, photos } for 'vip' | 'premiere', or null for anything else.
 * clientPage carries isDemo: true (ReplyCard and the footer key off it).
 */
export function getDemoCard(plan) {
    if (!isDemoPlan(plan)) return null;
    const { clientPage, visiblePhotos } = buildClientPage(DEMOS[plan]);
    return {
        clientPage: { ...clientPage, isDemo: true },
        photos: visiblePhotos.map((p) => ({ id: p.id, url: p.url })),
    };
}
