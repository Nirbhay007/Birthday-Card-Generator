/**
 * Entitlements: the ONLY place card gating rules live.
 *
 * Pure functions, no React, no window. Both the card page (src/app/b/[id])
 * and GET /api/birthday/[id] call buildClientPage(), so recipients and the
 * API always agree on what a card shows.
 *
 * Plans: free < vip < premiere < group (PLAN_RANK in pricing.js).
 * Legacy rows have plan = null and are derived from the old flags:
 *   isGroup → group, isVip || isVipPro → vip, otherwise free.
 */
import { PLAN_RANK } from './pricing';

export const FREE_THEMES = ['fun', 'elegant'];
export const PICKER_THEMES = ['fun', 'elegant', 'royal', 'neon', 'midnight', 'princess', 'retro', 'sunset', 'holo', 'aurora'];
export const VALID_THEMES = [...PICKER_THEMES, 'unicorn', 'minimal']; // legacy ids stay valid
export const FREE_TRACKS = ['classic', 'off'];
export const FREE_PHOTO_LIMIT = 3;
export const MAX_PHOTOS = 12;

const CARD_PLANS = ['vip', 'premiere', 'group'];

/** page.plan if one of vip|premiere|group; else isGroup → 'group'; else (isVip||isVipPro) → 'vip'; else 'free'. */
export function getPlan(page) {
    if (!page) return 'free';
    if (CARD_PLANS.includes(page.plan)) return page.plan;
    if (page.isGroup) return 'group';
    if (page.isVip || page.isVipPro) return 'vip';
    return 'free';
}

/**
 * Everything a card may do, derived from its plan.
 * vip+      : paid, allThemes, allTracks, allPhotos, keepsake, noPromo, customize, photosForever
 * premiere+ : midnightReveal, voiceNote, film, secretGift, openReceipt
 * scheduledDelivery: premiere+ OR legacy VIP rows (plan == null && (isVip || isVipPro))
 * groupWall : plan === 'group'
 */
export function getEntitlements(page) {
    const plan = getPlan(page);
    const rank = PLAN_RANK[plan];
    const paid = rank >= PLAN_RANK.vip;
    const premiere = rank >= PLAN_RANK.premiere;
    const legacyVip = page?.plan == null && !!(page?.isVip || page?.isVipPro);

    return {
        plan,
        rank,
        paid,
        allThemes: paid,
        allTracks: paid,
        allPhotos: paid,
        keepsake: paid,
        noPromo: paid,
        customize: paid,
        photosForever: paid,
        midnightReveal: premiere,
        voiceNote: premiere,
        film: premiere,
        secretGift: premiere,
        openReceipt: premiere,
        scheduledDelivery: premiere || legacyVip,
        groupWall: plan === 'group',
    };
}

/** paid → page.theme || 'royal'; free → page.theme if it is a free look, else 'fun'. */
export function resolveActiveTheme(page, ent = getEntitlements(page)) {
    const theme = page?.theme;
    if (ent.paid) return theme || 'royal';
    return FREE_THEMES.includes(theme) ? theme : 'fun';
}

/** paid → page.music || 'classic'; free → 'off' stays 'off', anything else plays 'classic'. */
export function resolveActiveMusic(page, ent = getEntitlements(page)) {
    const music = page?.music;
    if (ent.paid) return music || 'classic';
    return music === 'off' ? 'off' : 'classic';
}

function toIso(value) {
    if (!value) return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function toDateOnly(value) {
    const iso = toIso(value);
    return iso ? iso.slice(0, 10) : null;
}

/**
 * The exact allowlist sent to browsers. Never contains editToken,
 * reminderEmail, reminderPhone, ipAddress, source, firstViewedAt or
 * candleBlownAt.
 *
 * → { clientPage, visiblePhotos, lockedPhotosCount, ent }
 *   visiblePhotos: every photo for paid cards, the first 3 for free cards.
 */
export function buildClientPage(page) {
    const ent = getEntitlements(page);
    const plan = ent.plan;
    const allPhotos = Array.isArray(page?.photos) ? page.photos : [];
    const visiblePhotos = ent.allPhotos ? allPhotos : allPhotos.slice(0, FREE_PHOTO_LIMIT);
    const lockedPhotosCount = ent.allPhotos ? 0 : Math.max(0, allPhotos.length - FREE_PHOTO_LIMIT);

    const clientPage = {
        id: page?.id,
        recipientName: page?.recipientName,
        message: page?.message,
        age: page?.age,
        senderName: page?.senderName,
        relationship: page?.relationship,
        theme: resolveActiveTheme(page, ent),
        music: resolveActiveMusic(page, ent),
        originalTheme: page?.theme,
        originalMusic: page?.music,
        plan,
        isVip: ent.paid,
        isVipPro: ent.paid,
        isGroup: !!page?.isGroup || plan === 'group',
        birthdayDate: toDateOnly(page?.birthdayDate),
        loves: page?.loves,
        viewCount: page?.viewCount,
        lockedPhotosCount,
        photosCount: allPhotos.length,
        revealAt: ent.midnightReveal ? toIso(page?.revealAt) : null,
        voiceUrl: ent.voiceNote ? (page?.voiceUrl || null) : null,
        secretGift: ent.secretGift ? (page?.secretGift || null) : null,
        saved: {
            voice: !!page?.voiceUrl,
            reveal: !!page?.revealAt,
            secretGift: !!page?.secretGift,
        },
        ent: {
            allThemes: ent.allThemes,
            allTracks: ent.allTracks,
            allPhotos: ent.allPhotos,
            keepsake: ent.keepsake,
            noPromo: ent.noPromo,
            customize: ent.customize,
            scheduledDelivery: ent.scheduledDelivery,
            midnightReveal: ent.midnightReveal,
            voiceNote: ent.voiceNote,
            film: ent.film,
            secretGift: ent.secretGift,
            openReceipt: ent.openReceipt,
            groupWall: ent.groupWall,
        },
    };

    return { clientPage, visiblePhotos, lockedPhotosCount, ent };
}
