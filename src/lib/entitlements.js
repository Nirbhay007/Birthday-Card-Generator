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
import { PLAN_RANK } from './planRank';
import { PARTY_LIVE, REACTIONS_LIVE } from './features';
import { toClientBorn } from './birthData';
import { toClientPhotos } from './memoryLane';
import { partyWindow } from './party/window';
import { parsePlace } from './places';

export const FREE_THEMES = ['fun', 'elegant'];
export const PICKER_THEMES = [
    'fun', 'elegant', 'royal', 'neon', 'midnight', 'princess', 'retro', 'sunset', 'holo', 'aurora',
    // Growth round: festival and kids looks (VIP). Catalogue: src/lib/cardLooks.js.
    'newyear', 'christmas', 'diwali', 'dino', 'space', 'superhero',
];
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
 * Openings (how the card opens). Gating: an opening needs its plan or higher;
 * Group and Pass cards (plan 'group' / 'premiere') get all five. The saved
 * pick of a card below the plan is kept and shown as the Gift box, like looks.
 */
export const EDITION_IDS = ['classic', 'popup', 'foil', 'plane', 'stardust'];
export const EDITION_PLAN = { classic: 'free', popup: 'vip', foil: 'vip', plane: 'premiere', stardust: 'premiere' };

/** Opening ids a card on `plan` may use. */
export function editionsFor(plan) {
    const rank = PLAN_RANK[plan] ?? 0;
    return EDITION_IDS.filter((id) => PLAN_RANK[EDITION_PLAN[id]] <= rank);
}

/** The saved opening if the card's plan allows it, else 'classic' (the Gift box). */
export function resolveActiveEdition(page, ent = getEntitlements(page)) {
    const saved = page?.edition;
    return typeof saved === 'string' && ent.editions.includes(saved) ? saved : 'classic';
}

/**
 * Occasion cards: a festival's own look is free on that occasion's card (a
 * Diwali card in a birthday look would be broken). Everything else is the
 * usual VIP look gate.
 */
export const OCCASION_LOOKS = { christmas: 'christmas', 'new-year': 'newyear', diwali: 'diwali' };

/** Is `theme` a free look for a card made for `occasion` (null = birthday)? */
export function isFreeLook(theme, occasion) {
    return FREE_THEMES.includes(theme) || (!!occasion && Object.prototype.hasOwnProperty.call(OCCASION_LOOKS, occasion) && OCCASION_LOOKS[occasion] === theme);
}

/** Looks made for children: no reaction recording is ever asked on these. */
export const KIDS_LOOKS = ['dino', 'space', 'superhero'];

/**
 * Why a card cannot ask for a reaction video, or null when it can:
 * 'plan' (needs Premiere), 'kids_look' (children's look) or 'under_18'
 * (the card's age is known and below 18). The owner's 18+ tick is separate.
 */
export function reactionBlock(page, ent = getEntitlements(page)) {
    if (!ent.reactions) return 'plan';
    if (KIDS_LOOKS.includes(resolveActiveTheme(page, ent))) return 'kids_look';
    if (page?.age != null && Number.isFinite(Number(page.age)) && Number(page.age) < 18) return 'under_18';
    return null;
}

/**
 * Everything a card may do, derived from its plan.
 * vip+      : paid, allThemes, allTracks, allPhotos, keepsake, noPromo, customize, photosForever,
 *             soundscape (celebration sound effects), handwriting (inked letter),
 *             memoryLane (photos as a dated story), editions (openings, see editionsFor)
 * premiere+ : midnightReveal, voiceNote, film, secretGift, openReceipt, nightSky,
 *             reactions (reaction replay; reactionReplay is the same flag)
 * scheduledDelivery: premiere+ OR legacy VIP rows (plan == null && (isVip || isVipPro))
 * groupWall : plan === 'group'
 * party     : plan === 'group' (live party room; partyRoom is the same flag)
 * song      : the card has a published "Their song" (an add-on bought on any plan)
 * Whether reactions and the party are switched on at all is a feature flag
 * (features.js), applied in buildClientPage, not here.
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
        soundscape: paid,
        handwriting: paid,
        midnightReveal: premiere,
        voiceNote: premiere,
        film: premiere,
        secretGift: premiere,
        openReceipt: premiere,
        scheduledDelivery: premiere || legacyVip,
        groupWall: plan === 'group',
        editions: editionsFor(plan),
        memoryLane: paid,
        nightSky: premiere,
        reactions: premiere,
        reactionReplay: premiere,
        party: plan === 'group',
        partyRoom: plan === 'group',
        song: !!page?.songUrl,
    };
}

/** paid → page.theme || 'royal'; free → page.theme if it is a free look (see isFreeLook), else 'fun'. */
export function resolveActiveTheme(page, ent = getEntitlements(page)) {
    const theme = page?.theme;
    if (ent.paid) return theme || 'royal';
    return isFreeLook(theme, page?.occasion) ? theme : 'fun';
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
 * Premiere midnight lock still ahead (server clock)? While it is, the card's
 * contents stay on the server: see `sealed` in buildClientPage.
 */
export function isRevealPending(page, ent = getEntitlements(page), now = Date.now()) {
    if (!ent.midnightReveal || !page?.revealAt) return false;
    const t = new Date(page.revealAt).getTime();
    return Number.isFinite(t) && t > now;
}

/** Published "Their song" → what the card needs, or null. songInfo is JSON written by publishTake. */
function toClientSong(page) {
    const url = typeof page?.songUrl === 'string' ? page.songUrl : '';
    if (!url) return null;
    const info = page.songInfo && typeof page.songInfo === 'object' ? page.songInfo : {};
    return {
        url,
        title: typeof info.title === 'string' ? info.title.slice(0, 120) : '',
        lyricsUrl: typeof info.lyricsUrl === 'string' ? info.lyricsUrl : null,
        durationMs: Number.isFinite(info.durationMs) ? info.durationMs : null,
        timing: info.timing === 'word' || info.timing === 'line' ? info.timing : null,
        language: typeof info.language === 'string' && /^[a-z-]{2,12}$/.test(info.language) ? info.language : null,
    };
}

/**
 * The exact allowlist sent to browsers. Never contains editToken,
 * reminderEmail, reminderPhone, ipAddress, source, firstViewedAt or
 * candleBlownAt.
 *
 * buildClientPage(page, { reveal = false, now = Date.now() })
 * → { clientPage, visiblePhotos, clientPhotos, lockedPhotosCount, ent }
 *   visiblePhotos: every photo for paid cards, the first 3 for free cards.
 *   clientPhotos:  the same photos as { id, url } plus year, month and caption
 *                  when the card has the memory lane or `reveal` (the owner).
 *                  Use this, never the raw rows, for anything sent to a browser.
 *
 * Sealed (Premiere midnight reveal still ahead, and not `reveal`, which only
 * the owner's edit token earns): the message, photos, voice note and secret
 * gift are withheld and `sealed: true` is set, so nothing in the page source
 * spoils the surprise before 12:00 AM. The client fetches GET
 * /api/birthday/[id] when its countdown ends; the server answers unsealed
 * once its own clock has passed revealAt.
 */
export function buildClientPage(page, { reveal = false, now = Date.now() } = {}) {
    const ent = getEntitlements(page);
    const plan = ent.plan;
    const sealed = !reveal && isRevealPending(page, ent, now);
    const allPhotos = sealed ? [] : Array.isArray(page?.photos) ? page.photos : [];
    const visiblePhotos = ent.allPhotos ? allPhotos : allPhotos.slice(0, FREE_PHOTO_LIMIT);
    const lockedPhotosCount = ent.allPhotos ? 0 : Math.max(0, allPhotos.length - FREE_PHOTO_LIMIT);
    const savedEdition = EDITION_IDS.includes(page?.edition) ? page.edition : 'classic';
    const edition = resolveActiveEdition(page, ent);
    const editionPlan = EDITION_PLAN[savedEdition];
    const fromPlace = parsePlace(page?.fromPlace);
    const toPlace = parsePlace(page?.toPlace);

    const clientPage = {
        id: page?.id,
        recipientName: page?.recipientName,
        message: sealed ? '' : page?.message,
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
        voiceUrl: ent.voiceNote && !sealed ? (page?.voiceUrl || null) : null,
        secretGift: ent.secretGift && !sealed ? (page?.secretGift || null) : null,
        // How it opens. `edition` is what plays on this card's plan; `originalEdition`
        // is the saved pick (a paid opening on a lower plan shows as the Gift box).
        // The two cities travel only with a Paper plane that is showing.
        edition,
        originalEdition: savedEdition,
        places: edition === 'plane' && !sealed && (fromPlace || toPlace) ? { from: fromPlace, to: toPlace } : null,
        // Withheld while sealed and on every card without the night sky.
        born: ent.nightSky && !sealed ? toClientBorn(page) : null,
        song: ent.song && !sealed ? toClientSong(page) : null,
        // Birthday cards leave both null; occasion cards set them at creation.
        occasion: page?.occasion || null,
        cardLang: page?.cardLang || null,
        // Reaction replay: the recipient is asked only when it is on, allowed and attested.
        reactionAsk: REACTIONS_LIVE && page?.reactionAsk === true && !!page?.reactionAdultAt && !reactionBlock(page, ent),
        // Live party room: the join window, or null (not Group, switched off, or the feature is off).
        party: PARTY_LIVE && ent.party && page?.partyOff !== true ? partyWindow(page) : null,
        sealed,
        saved: {
            voice: !!page?.voiceUrl,
            reveal: !!page?.revealAt,
            secretGift: !!page?.secretGift,
            edition: savedEdition !== 'classic',
            places: !!(page?.fromPlace || page?.toPlace),
            // The plan the saved opening needs ('vip' | 'premiere'), even when the card has it.
            editionPlan: editionPlan === 'vip' || editionPlan === 'premiere' ? editionPlan : null,
            born: !!page?.bornOn,
            song: !!page?.songUrl,
            reaction: page?.reactionAsk === true,
        },
        ent: {
            allThemes: ent.allThemes,
            allTracks: ent.allTracks,
            allPhotos: ent.allPhotos,
            keepsake: ent.keepsake,
            noPromo: ent.noPromo,
            customize: ent.customize,
            soundscape: ent.soundscape,
            handwriting: ent.handwriting,
            scheduledDelivery: ent.scheduledDelivery,
            midnightReveal: ent.midnightReveal,
            voiceNote: ent.voiceNote,
            film: ent.film,
            secretGift: ent.secretGift,
            openReceipt: ent.openReceipt,
            groupWall: ent.groupWall,
            editions: ent.editions,
            memoryLane: ent.memoryLane,
            nightSky: ent.nightSky,
            song: ent.song,
            reactions: ent.reactions,
            reactionReplay: ent.reactionReplay,
            party: ent.party,
            partyRoom: ent.partyRoom,
        },
    };

    const clientPhotos = toClientPhotos(visiblePhotos, ent, { owner: reveal });
    return { clientPage, visiblePhotos, clientPhotos, lockedPhotosCount, ent };
}

/**
 * The owner's dress rehearsal (GET /api/birthday/[id]/preview): the card as it
 * would open on `plan`, with every saved input switched on (voice note, secret
 * gift, reveal time, all photos, the saved VIP look and song) and nothing
 * sealed. Same allowlist as buildClientPage, plus `rehearsal: true`. A card
 * already on `plan` or higher keeps its real plan (nothing to rehearse down).
 * Saved openings, birth details, reaction ask and party show too. Owner-only:
 * the route checks the edit token before calling this.
 */
export function buildPreviewPage(page, plan) {
    const current = getPlan(page);
    const target = CARD_PLANS.includes(plan) ? plan : 'vip';
    const shown = PLAN_RANK[current] >= PLAN_RANK[target] ? current : target;
    const built = buildClientPage({ ...page, plan: shown }, { reveal: true });
    return { ...built, clientPage: { ...built.clientPage, rehearsal: true } };
}
