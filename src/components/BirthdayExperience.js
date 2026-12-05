'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Crown } from 'lucide-react';
import CelebrationBackground from '@/components/CelebrationBackground';
import CandleBlower from '@/components/CandleBlower';
import AudioPlayer from '@/components/AudioPlayer';
import GiftGate from '@/components/card/GiftGate';
import { GateBadge, GateHint, gateLine } from '@/components/card/GiftGateStatic';
import RevealCountdown from '@/components/card/RevealCountdown';
import HeartsBurst from '@/components/card/HeartsBurst';
import ReplyCard, { trackOnce } from '@/components/card/ReplyCard';
import { useBackToClose } from '@/hooks/useBackToClose';
import { trackShare } from '@/lib/shareTracking';
import { track } from '@/lib/track';
import { EDITION_IDS, EDITION_PLAN, getEntitlements, isFreeLook, resolveActiveEdition, resolveActiveMusic, resolveActiveTheme } from '@/lib/entitlements';
// planRank, not pricing: the recipient bundle must not carry the price catalogue.
import { PLAN_RANK } from '@/lib/planRank';
import { getLook } from '@/lib/cardLooks';
import { PARTY_LIVE } from '@/lib/features';
import { getCardCopy } from '@/lib/occasionCopy';
// Light on purpose (ids, copy, poster markup): every card carries them; the openings and scenes themselves are lazy.
import { EditionPoster, firstPhotoUrl } from '@/components/editions/posters';
import { EDITION_HINTS, editionId, preloadEdition } from '@/components/editions/registry';
import { SCENES } from '@/components/scenes/registry';
import { nameWords, revealTimings } from '@/lib/editions/moments';
import { mergePhotoMeta, splitLanePhotos } from '@/lib/memoryLane';

// Heavy or conditional pieces load on demand (client-only page section).
// Everything owner-only (the dock, the creator notice, the upgrade nudge, and
// with them Price, the pricing copy and the plan recommender) is one lazy
// chunk behind ownerView: a recipient never downloads it.
const Ambience = dynamic(() => import('@/components/ambience/Ambience'), { ssr: false });
const PhotoGallery = dynamic(() => import('@/components/PhotoGallery'), { ssr: false });
const VoiceNotePlayer = dynamic(() => import('@/components/card/VoiceNotePlayer'), { ssr: false });
const SecretGift = dynamic(() => import('@/components/card/SecretGift'), { ssr: false });
const FilmLauncher = dynamic(() => import('@/components/card/FilmLauncher'), { ssr: false });
const GroupWishes = dynamic(() => import('@/components/GroupWishes'), { ssr: false });
const KeepsakeCard = dynamic(() => import('@/components/premium/KeepsakeCard'), { ssr: false });
const DeliveryScheduler = dynamic(() => import('@/components/DeliveryScheduler'), { ssr: false });
const PostCreationModal = dynamic(() => import('@/components/PostCreationModal'), { ssr: false });
const VipCustomizerModal = dynamic(() => import('@/components/VipCustomizerModal'), { ssr: false });
const PremiereSettingsSheet = dynamic(() => import('@/components/card/PremiereSettingsSheet'), { ssr: false });
const OwnerDock = dynamic(() => import('@/components/card/OwnerDock'), { ssr: false });
const CreatorNotice = dynamic(() => import('@/components/card/OwnerDock').then((m) => m.CreatorNotice), { ssr: false });
const ProofBanner = dynamic(() => import('@/components/card/OwnerDock').then((m) => m.ProofBanner), { ssr: false });
// Owner-only and demo-only surfaces: the dress rehearsal, the try-on tray and
// the demo ribbon. Their own chunks, so recipients never download them.
const TryOnSheet = dynamic(() => import('@/components/card/TryOnSheet'), { ssr: false });
const RehearsalRibbon = dynamic(() => import('@/components/card/RehearsalRibbon'), { ssr: false });
const RehearsalEndCard = dynamic(() => import('@/components/card/RehearsalEndCard'), { ssr: false });
const RehearsalPlaceholder = dynamic(() => import('@/components/card/RehearsalEndCard').then((m) => m.RehearsalPlaceholder), { ssr: false });
// Paid-card extras (src/components/card/CelebrationSounds.js, HandwrittenMessage.js),
// loaded only when the card's plan has them.
const CelebrationSounds = dynamic(() => import('@/components/card/CelebrationSounds'), { ssr: false });
const HandwrittenMessage = dynamic(() => import('@/components/card/HandwrittenMessage'), { ssr: false });
// Scenes of the open card (src/components/scenes): the Premiere night sky and the
// VIP memory lane, each its own chunk, mounted only when the card has them.
const NightSkyScene = dynamic(() => import('@/components/scenes/NightSkyScene'), { ssr: false });
const MemoryLaneScene = dynamic(() => import('@/components/scenes/MemoryLaneScene'), { ssr: false });
const LaneOwnerButton = dynamic(() => import('@/components/scenes/lane/LaneOwnerButton'), { ssr: false });
// "Their song" (a vinyl card after the message), the occasion cards' tap-to-celebrate moment, and the
// reaction / live-party layer: each its own chunk, mounted only on a card that has it.
const TheirSongCard = dynamic(() => import('@/components/song/TheirSongCard'), { ssr: false });
const CelebrateMoment = dynamic(() => import('@/components/card/CelebrateMoment'), { ssr: false });
const SocialLayer = dynamic(() => import('@/components/social/SocialLayer'), { ssr: false });

// OwnerDock's stack height before it has measured itself (it reports the real
// one through onHeight): the page reserves this much room at the bottom.
const DOCK_HEIGHT = 84;
// RehearsalRibbon's bar. --ribbon-h carries it (the safe area sits on top of it
// inside the ribbon) so the music chip and the page content clear it.
const RIBBON_HEIGHT = 40;

// ── URL / ownership flags. This component only ever renders on the client
// (page.js wraps it in <ClientOnly> behind the static gate), so reading
// window in state initializers cannot cause a hydration mismatch.
//
// The FIRST read takes the search string from useSearchParams(): after a
// client-side navigation (CreateForm's router.push to ?created=1), this
// component renders inside the transition, before the router has pushed the
// new URL, so window.location still points at the previous page. Later reads
// (handlers, effects) run after the URL is committed and use window.location.

function query(search) {
    try { return new URLSearchParams(typeof search === 'string' ? search : window.location.search); } catch { return new URLSearchParams(); }
}

function isPreviewUrl(q = query()) {
    if (!q.has('preview')) return false;
    const v = (q.get('preview') || '').toLowerCase();
    return v === '' || v === '1' || v === 'true' || v === 'yes' || v === 'on';
}

function isViewerParam(q = query()) {
    return q.has('viewer') || q.get('as') === 'recipient';
}

/**
 * Owner evidence lives on the creator's device only: the owner key
 * (bgen_owner_<id>) or the edit token, both written at create or checkout.
 */
function readOwnerKey(pageId) {
    try {
        return !!(localStorage.getItem(`bgen_owner_${pageId}`) || localStorage.getItem(`bgen_edit_token_${pageId}`));
    } catch {
        return false;
    }
}

/**
 * URL flags never make anyone an owner. ?customize, ?edit, ?owner and
 * ?preview are left in the creator's address bar (upgrade returns, the
 * dock's preview), where the share menu or a copied link carries them to
 * the recipient. ?viewer=1 / ?as=recipient switch an owner to their view.
 */
function checkIsOwner(pageId, q = query()) {
    if (typeof window === 'undefined') return false;
    if (isViewerParam(q)) return false;
    return readOwnerKey(pageId);
}

function isCreatedParam(q = query()) {
    return q.has('created') || q.has('new') || q.has('manage');
}

function isResumeParam(q = query()) {
    return !!q.get('resume') && !!q.get('rt');
}

/**
 * ?owner=1 rides on the buyer's own email links (Premiere and Group
 * receipts, checkout recovery). It never makes anyone an owner, but a visit
 * from it is not the recipient opening the card: nothing is counted for the
 * rest of this browser session (views, candles, love).
 */
function readOwnerHint(pageId, q) {
    const key = `bgen_owner_hint_${pageId}`;
    try {
        if (q.has('owner')) {
            sessionStorage.setItem(key, '1');
            return true;
        }
        return !!sessionStorage.getItem(key);
    } catch {
        return q.has('owner');
    }
}

/** What the post-create sheet needs from the URL, read once at mount. */
function modalQueryOf(q) {
    const warning = Number.parseInt(q.get('uploadWarning') || '0', 10);
    return {
        uploadWarning: Number.isFinite(warning) && warning > 0 ? warning : 0,
        resume: q.get('resume') || '',
        rt: q.get('rt') || '',
    };
}

/**
 * ?party=1 is the live party's guest link. A guest is a friend, not the birthday
 * person: nothing they do counts (views, candles, love). The flag is remembered for
 * this tab's session, so reloading or leaving the address bar's query behind keeps it.
 */
function readPartyGuest(pageId, q) {
    const key = `bgen_party_guest_${pageId}`;
    try {
        if (q.get('party') === '1') {
            sessionStorage.setItem(key, '1');
            return true;
        }
        return !!sessionStorage.getItem(key);
    } catch {
        return q.get('party') === '1';
    }
}

const REHEARSE_PLANS = ['vip', 'premiere', 'group'];

/** ?rehearse=vip|premiere|group → the plan, else null. Only the owner's own device acts on it. */
function rehearseParam(q) {
    const v = (q.get('rehearse') || '').trim().toLowerCase();
    return REHEARSE_PLANS.includes(v) ? v : null;
}

/** A demo card (<BirthdayExperience demo />): no owner, no params, no writes. */
const DEMO_FLAGS = {
    preview: false,
    viewer: false,
    owner: false,
    ownerKey: false,
    ownerHint: false,
    created: false,
    resume: false,
    modalQuery: { uploadWarning: 0, resume: '', rt: '' },
    vipQuery: false,
    freshQuery: false,
    customize: false,
    schedule: false,
    proofDismissed: false,
    rehearse: null,
    partyGuest: false,
};

function readFlags(pageId, preview, search) {
    const q = query(search);
    const ownerKey = readOwnerKey(pageId);
    let proofDismissed = false;
    try {
        proofDismissed = !!localStorage.getItem(`bgen-proof-dismissed-${pageId}`);
    } catch { }
    return {
        preview: !!preview || isPreviewUrl(q),
        // ?viewer=1 is the owner previewing as them. For anyone else it is
        // ignored: they are the recipient, and their visit counts.
        viewer: ownerKey && isViewerParam(q),
        owner: checkIsOwner(pageId, q),
        ownerKey,
        // The buyer on a device without owner evidence (see readOwnerHint).
        ownerHint: !ownerKey && readOwnerHint(pageId, q),
        created: isCreatedParam(q),
        resume: isResumeParam(q),
        // Passed to PostCreationModal as `query`; the address bar is cleaned at mount.
        modalQuery: modalQueryOf(q),
        vipQuery: q.has('vip'),
        freshQuery: q.has('fresh'),
        customize: q.has('customize'),
        schedule: q.get('schedule') === '1',
        proofDismissed,
        // The owner's dress rehearsal (?rehearse=premiere). Ignored for everyone
        // else: a recipient holding the creator's address-bar link sees the
        // plain card, and the param is stripped from their bar at mount.
        rehearse: ownerKey && !isViewerParam(q) ? rehearseParam(q) : null,
        partyGuest: readPartyGuest(pageId, q),
    };
}

// One-shot flags, consumed into `flags` on the first render. They are
// dropped from the address bar after mount so a copied or shared link never
// carries them, and so Back never lands on a URL that reopens the sheet.
// created / new / manage / uploadWarning / resume / rt (the post-create
// sheet's inputs, handed to it as `query`) are dropped for everyone: a
// recipient who got the creator's address-bar link must not pass them on.
const ONE_SHOT_PARAMS = ['vip', 'fresh', 'customize', 'schedule', 'edit', 'owner', 'created', 'new', 'manage', 'uploadWarning', 'resume', 'rt'];

const SIX_HOURS = 6 * 60 * 60 * 1000;

function revealPending(page) {
    if (!page?.revealAt) return false;
    const t = new Date(page.revealAt).getTime();
    return Number.isFinite(t) && t > Date.now();
}

function photoUrl(p) {
    return typeof p === 'string' ? p : (p?.url || '');
}

function readToken(pageId) {
    try { return localStorage.getItem(`bgen_edit_token_${pageId}`) || ''; } catch { return ''; }
}

async function fetchCard(pageId, token) {
    const headers = { 'Cache-Control': 'no-cache' };
    if (token) headers['x-edit-token'] = token;
    const r = await fetch(`/api/birthday/${pageId}?fresh=${Date.now()}`, { cache: 'no-store', headers });
    return r.json();
}

function planOf(page) {
    return getEntitlements(page || {}).plan;
}

/** A recipient moment, for the celebration sounds on paid cards (CelebrationSounds listens). */
function moment(kind) {
    try { window.dispatchEvent(new CustomEvent('bgen:moment', { detail: { kind } })); } catch { }
}

/** A toast from an owner moment, loaded on demand so recipients never carry it. */
function notify(options) {
    import('@/components/ui/toast').then(({ toast }) => toast(options)).catch(() => { });
}

const EDITION_HOST_TIMEOUT_MS = 4000;
const RECORD_COUNT = 3;
const RECORD_HOLD_MS = 4000;
const RECORD_GIVE_UP_MS = 20000;

/** The opening an owner is trying on or rehearsing: the id, and the cities only a Paper plane uses. */
function openingOf(id, places) {
    return { edition: id, places: id === 'plane' ? places : null };
}

/** The higher of two plan ids ('free' < 'vip' < 'premiere' < 'group'); a missing one loses. */
function higherPlan(a, b) {
    return (PLAN_RANK[b] || 0) > (PLAN_RANK[a] || 0) ? b : a;
}

// The opening engine (EditionGate, EditionHero, EditionEffects), fetched once, and only for
// a card that opens with something other than the Gift box.
let editionHostModule = null;
let editionHostPromise = null;
function loadEditionHost() {
    if (editionHostModule) return Promise.resolve(editionHostModule);
    if (!editionHostPromise) {
        editionHostPromise = import('@/components/editions/EditionHost')
            .then((mod) => {
                editionHostModule = mod;
                return mod;
            })
            .catch((error) => {
                editionHostPromise = null;
                throw error;
            });
    }
    return editionHostPromise;
}

/**
 * The engine for `id` (an opening's id, or null for the Gift box), with the
 * opening's own chunk warmed alongside it. `failed` turns true on a chunk
 * error, or when the recipient has waited at the gate for over 4 s, and then
 * stays true: the classic Gift box takes over and a late arrival never swaps
 * the gate back mid-tap, so the card always opens.
 */
function useEditionHost(id, waiting) {
    const [host, setHost] = useState(editionHostModule);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (!id || host || failed) return undefined;
        let alive = true;
        preloadEdition(id);
        loadEditionHost()
            .then((mod) => { if (alive) setHost(mod); })
            .catch(() => { if (alive) setFailed(true); });
        return () => { alive = false; };
    }, [id, host, failed]);

    useEffect(() => {
        if (!id || !waiting || host || failed) return undefined;
        const timer = window.setTimeout(() => setFailed(true), EDITION_HOST_TIMEOUT_MS);
        return () => window.clearTimeout(timer);
    }, [id, waiting, host, failed]);

    return { host: id ? host : null, failed };
}

/**
 * The gate while the opening engine loads: the same poster the server painted,
 * as a real button. A tap is remembered (window.__bgcTap) and EditionGate plays
 * it the moment it is ready, whether or not the server's early-tap script ran.
 */
function OpeningPlaceholder({ id, page, photos }) {
    const name = page.recipientName || 'Friend';
    const copy = getCardCopy(page.occasion, page.cardLang);
    return (
        <section className={`bgc-gate ed-gate ed-gate--${id}`} aria-label={copy.gateSection(name)}>
            <div className="flex flex-col items-center gap-5">
                <GateBadge page={page} />
                <h1 className="bgc-gate-name">{name}</h1>
                <p className="bgc-gate-from">{gateLine(page)}</p>
                <button
                    type="button"
                    className="bgc-gift-btn ed-gate-btn mt-3"
                    data-early-gift=""
                    aria-label={copy.gateLabel(name)}
                    onClick={() => { try { window.__bgcTap = Date.now(); } catch { } }}
                >
                    <span className="ed-stage">
                        <EditionPoster id={id} page={page} photoUrl={id === 'stardust' ? firstPhotoUrl(photos) : ''} />
                    </span>
                    <GateHint>{EDITION_HINTS[id]}</GateHint>
                </button>
            </div>
        </section>
    );
}

function RevealHeader({ page, paid, headingRef, handwriting = false, heading = 'Happy Birthday' }) {
    const name = page.recipientName || 'Friend';
    const words = nameWords(name);
    // The reveal's timing lives in one place, so the openings' sign-off cue cannot drift from it.
    const { parts, longest, lettersEnd, sentenceStart, step, senderDelay } = revealTimings(page);

    return (
        <header className="text-center">
            {paid ? (
                <Crown size={26} strokeWidth={1.75} className="bgc-ink bgc-rise mx-auto mb-2" aria-hidden="true" />
            ) : null}
            {/* Focus lands here when the gift opens (tabIndex -1), so keyboard
                and screen-reader users continue from the reveal. */}
            <h1 ref={headingRef} tabIndex={-1} className="bgc-heading bgc-rise m-0 text-[2rem] font-bold leading-tight focus:outline-none sm:text-[2.75rem]">{heading}</h1>
            <p className="bgc-name mt-1" style={{ '--name-chars': longest }}>
                <span aria-hidden="true">
                    {words.map((word, wi) => (
                        <React.Fragment key={wi}>
                            {word.spaceBefore ? ' ' : null}
                            <span className="bgc-word">
                                {word.letters.map(({ ch, i }) => (
                                    <span key={i} className="bgc-letter" style={{ '--i': Math.min(i, 24) }}>
                                        {ch}
                                    </span>
                                ))}
                            </span>
                        </React.Fragment>
                    ))}
                </span>
                <span className="sr-only">{name}</span>
            </p>
            {parts.length ? (
                <div className="bgc-panel bgc-rise mx-auto mt-7 max-w-xl rounded-[28px] px-5 py-6 text-left sm:px-8 sm:text-center" data-ed-anchor="message" style={{ '--d': `${Math.min(lettersEnd, 520)}ms` }}>
                    {handwriting ? (
                        // Paid cards (ent.handwriting): the message writes itself in ink.
                        <HandwrittenMessage
                            text={page.message}
                            recipientName={page.recipientName}
                            senderName={page.senderName}
                            theme={page.theme}
                            className="m-0 text-[1.125rem] leading-[1.7] sm:text-[1.25rem]"
                        />
                    ) : (
                        <p className="m-0 text-[1.125rem] leading-[1.7] sm:text-[1.25rem]" style={{ textWrap: 'pretty', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                            {parts.map((s, i) => (
                                <span
                                    key={i}
                                    className="bgc-sentence"
                                    style={{ animationDelay: `${sentenceStart + Math.min(1200, i * step)}ms` }}
                                >
                                    {s}
                                </span>
                            ))}
                        </p>
                    )}
                </div>
            ) : null}
            {page.senderName ? (
                <p className="bgc-heading bgc-rise m-0 mt-6 text-lg sm:text-xl" style={{ '--d': `${senderDelay}ms` }}>
                    With all my love, {page.senderName}
                </p>
            ) : null}
        </header>
    );
}

/**
 * BirthdayExperience({ page, photos, shareSlot, audioSlot, preview, demo })
 *
 * The recipient's card, from gift to footer, plus every owner-only surface.
 * Order after the reveal: header → voice note → cake → (after the candles)
 * secret gift, film, reply → photos → group wishes → keepsake → hearts →
 * owner proof / delivery → footer. Recipients never see a price, a lock or
 * an upgrade prompt.
 *
 * Three ways the card shown differs from the card saved (the REAL one, which
 * every owner decision, the dock and the upgrade sheet still read):
 *   - dress rehearsal (?rehearse=vip|premiere|group, or 'Preview it as them'
 *     in the dock and the upgrade sheet; owner device only): GET
 *     /api/birthday/[id]/preview returns the card as it would open on that
 *     plan, and the owner sees the whole recipient experience on it. Nothing
 *     is written (no views, candles, loves, wishes); only track() events.
 *     Missing Premiere inputs show a placeholder that opens the setup sheet.
 *     A gold ribbon says 'Preview · only you can see this'; the end card
 *     offers 'Switch this on for {name} · <price>'. No timers press on it.
 *   - try-on (free-plan owners, the dock's Preview menu): the tray repaints
 *     the card with any look or song, client side, saving nothing until
 *     'Keep this look'.
 *   - demo: see below.
 *
 * Demo cards (static /demo/[plan] pages):
 *   <BirthdayExperience demo page={clientPage} photos={photos} />
 *   page    a buildClientPage-shaped object: id, recipientName, senderName,
 *           message, age, theme, music, plan, isVip, isGroup, birthdayDate,
 *           revealAt (set it for Premiere to play the short 3-2-1 seal
 *           crack; null for none), voiceUrl, secretGift, ent { ... as
 *           getEntitlements gives }, sealed: false. Rendered exactly as a
 *           recipient would see it.
 *   photos  [{ id?, url } | 'url', ...] (shown in full; the gate is yours)
 *   The caller renders it inside <main className="bgc-main" data-theme={theme}>
 *   with card-experience.css loaded, as /b/[id] does. Demo mode never fetches,
 *   writes or counts anything (no views, candles, loves, owner surfaces, no
 *   edit token read); it shows a 'Demo card · Make one like this' ribbon
 *   linking to /#create.
 */
export default function BirthdayExperience(props) {
    // Demo cards skip useSearchParams, so a static /demo page needs no Suspense
    // boundary for it (and nothing in the URL can change what a demo shows).
    return props.demo ? <Experience {...props} search="" /> : <LiveExperience {...props} />;
}

function LiveExperience(props) {
    const searchParams = useSearchParams();
    return <Experience {...props} search={searchParams?.toString() || ''} />;
}

function Experience({ page, photos, shareSlot, audioSlot, preview = false, demo = false, search = '' }) {
    const [clientVipData, setClientVipData] = useState(null);
    // The owner block of GET /api/birthday/[id] (opens, loves, saved Premiere inputs and openings).
    const [ownerData, setOwnerData] = useState(null);
    // The real card: what is saved and paid for.
    const realPage = clientVipData?.page || page;
    const realPhotos = useMemo(() => {
        const list = clientVipData?.photos || photos || [];
        // Demo callers may pass plain URLs.
        return demo ? list.map((p, i) => (typeof p === 'string' ? { id: `demo-${i}`, url: p } : p)) : list;
    }, [clientVipData, photos, demo]);
    const pageId = realPage.id || page.id;

    const [flags] = useState(() => (demo ? DEMO_FLAGS : readFlags(page.id, preview, search)));
    const [isOwner, setIsOwner] = useState(flags.owner);
    const ownerView = isOwner && !flags.viewer;
    const previewMode = flags.preview;
    // A buyer who opened their receipt on another device sees the card as
    // the recipient would, but nothing they do is counted.
    const ownerHint = flags.ownerHint && !isOwner;
    // A friend who opened the live party's guest link (?party=1): not the birthday person, so
    // never a recipient view (no view, candle or love is counted for a guest).
    const partyGuest = !demo && flags.partyGuest && !isOwner;
    // Demo cards count nothing: they are never a "recipient view" that writes.
    const recipientView = !demo && !isOwner && !previewMode && !flags.viewer && !ownerHint && !partyGuest;

    // Dress rehearsal: { plan, status: 'loading' | 'ready', data: { page, photos, status } }.
    // A param for a plan the card already has is ignored (nothing to rehearse).
    const [rehearsal, setRehearsal] = useState(() => {
        if (!flags.rehearse || PLAN_RANK[flags.rehearse] <= PLAN_RANK[planOf(page)]) return null;
        return { plan: flags.rehearse, edition: null, status: 'loading', data: null };
    });
    const rehearsing = ownerView && !!rehearsal;
    const rehearsalData = rehearsing && rehearsal.status === 'ready' ? rehearsal.data : null;
    // Try-on: { theme?, music?, edition? } painted over the real card, never saved until kept.
    const [trial, setTrial] = useState(null);
    const trialVip = !!trial?.theme && !isFreeLook(trial.theme, realPage.occasion);

    // The owner's saved cities for a Paper plane (the card page only carries them
    // once the plan shows the plane), so a try-on or rehearsal can draw the route.
    const ownerPlaces = useMemo(() => {
        const owner = ownerData?.owner;
        const from = owner && 'fromPlace' in owner ? owner.fromPlace : realPage.places?.from;
        const to = owner && 'toPlace' in owner ? owner.toPlace : realPage.places?.to;
        return from || to ? { from: from || null, to: to || null } : null;
    }, [ownerData, realPage.places]);

    // The card shown. An opening the owner is trying on, or rehearsing without having
    // saved it, replaces the card's own.
    const rehearsalEdition = rehearsal?.edition || null;
    const activePage = useMemo(() => {
        if (rehearsalData) {
            return rehearsalEdition ? { ...rehearsalData.page, ...openingOf(rehearsalEdition, ownerPlaces) } : rehearsalData.page;
        }
        if (trial) {
            return {
                ...realPage,
                theme: trial.theme || realPage.theme,
                music: trial.music || realPage.music,
                ...(trial.edition ? openingOf(trial.edition, ownerPlaces) : null),
            };
        }
        return realPage;
    }, [rehearsalData, rehearsalEdition, trial, realPage, ownerPlaces]);
    const activePhotos = rehearsalData ? rehearsalData.photos : realPhotos;
    // How the shown card opens: an opening id, or null for the Gift box.
    const openingId = editionId(activePage.edition);

    // What the shown card can do vs. what the real card can do. Owner
    // decisions (customize, scheduling, the dock) read the real one.
    const ent = useMemo(() => ({ ...getEntitlements(activePage), ...(activePage.ent || {}) }), [activePage]);
    const realEnt = useMemo(() => ({ ...getEntitlements(realPage), ...(realPage.ent || {}) }), [realPage]);
    // The memory lane takes the dated photos (VIP and up); the rest stay in the gallery.
    const lane = useMemo(() => splitLanePhotos(activePhotos, !!ent.memoryLane), [activePhotos, ent.memoryLane]);
    // Premiere with birth details: the sky the night they were born plays after the candles.
    const skyEligible = SCENES.nightSky.eligible({ ...activePage, ent });
    // The words this card says for its occasion (Happy Birthday, Merry Christmas, ...).
    const copy = getCardCopy(activePage.occasion, activePage.cardLang);
    const celebrates = copy.moment === 'celebrate';
    // "Their song" replaces the card's music (the chip still mutes it); an owner's try-on of another song goes on top.
    const song = activePage.song?.url ? activePage.song : null;
    const songPlays = !!song && !trial?.music;
    const plan = realEnt.plan || planOf(realPage);
    const paid = !!realEnt.paid;
    // Dressed as a paid card: the real plan, the rehearsal's, or a VIP look being tried on.
    const shownPaid = !!ent.paid || trialVip;

    // Sealed for this viewer: everyone but the owner (an owner previewing as
    // them included) waits for the server to hand over the unsealed card.
    // The tappable gift never shows before that.
    const sealedWait = !!realPage.sealed && !ownerView;
    // Server clock minus this phone's clock (from the Date header of the
    // unseal fetches), so a phone running fast or slow counts down to the
    // real midnight.
    const [clockOffset, setClockOffset] = useState(0);

    const [stage, setStage] = useState(() => {
        // A demo Premiere card plays the short seal crack when it has a reveal time.
        if (demo) return page.revealAt && !page.sealed ? 'countdown' : 'gate';
        const ownerHere = flags.owner && !flags.viewer;
        // The owner coming to schedule delivery (PremiereSetup's link,
        // ?schedule=1) goes straight to the scheduler, past the midnight
        // countdown and the gift.
        if (ownerHere && flags.schedule) return 'open';
        // Owners preview by their own clock (and can skip). Everyone else
        // follows the server: a sealed page always starts at the countdown,
        // an unsealed one never does, whatever this phone's clock says.
        if (ownerHere ? revealPending(page) : page.sealed) return 'countdown';
        return 'gate';
    });
    // The opening engine, once the card has one to play (fetched while a sealed card counts down, too).
    const { host: editionHost, failed: editionFailed } = useEditionHost(openingId, stage === 'gate' && !sealedWait);
    const [candleDone, setCandleDone] = useState(false);
    const [heartCount, setHeartCount] = useState(page.loves || 0);
    const [ownerLoading, setOwnerLoading] = useState(flags.owner && !flags.viewer);
    const [showCreatorNotice, setShowCreatorNotice] = useState(true);
    const [copiedNotice, setCopiedNotice] = useState(false);
    const [proofDismissed, setProofDismissed] = useState(flags.proofDismissed);
    const [voiceAudio, setVoiceAudio] = useState(null);
    // Try-on tray and the audio player's "play what I tapped" counter.
    const [trayOpen, setTrayOpen] = useState(false);
    const [trayMounted, setTrayMounted] = useState(false);
    const [trialBusy, setTrialBusy] = useState(false);
    const [tryNonce, setTryNonce] = useState(0);
    // The room the dock (or the try-on tray) takes at the bottom; they report it.
    const [dockH, setDockH] = useState(DOCK_HEIGHT);
    // Bumped to mount a fresh gate: "Replay the opening", and a try-on of another opening.
    const [gateNonce, setGateNonce] = useState(0);
    // The owner's "Record the opening": { n } counts 3-2-1, then { n: 0 } while it plays and holds.
    const [recording, setRecording] = useState(null);

    // ?created=1 opens the post-create sheet (prices, share, upgrade) only in
    // the creator's own browser: a link copied from the address bar must
    // never show a recipient the sheet. Signed ?resume&rt links stay open to
    // any device (the buyer may open the recovery email elsewhere).
    const initialModal = (flags.created && flags.ownerKey) || flags.resume;
    const [vipModal, setVipModal] = useState(() => ({ open: initialModal, entry: flags.resume ? 'resume' : 'created', plan: null }));
    const [vipModalMounted, setVipModalMounted] = useState(initialModal);
    const [customizerOpen, setCustomizerOpen] = useState(false);
    const [customizerMounted, setCustomizerMounted] = useState(false);
    const [premiereOpen, setPremiereOpen] = useState(false);
    const [premiereMounted, setPremiereMounted] = useState(false);

    const ownerViewRef = useRef(ownerView);
    const entRef = useRef(realEnt);
    const stageRef = useRef(stage);
    // The stage to return to when the dress rehearsal ends.
    const stageBeforeRef = useRef(rehearsal ? { stage } : null);
    const rehearsingRef = useRef(rehearsing);
    const endRehearsalRef = useRef(null);
    // 'open' when an opening try-on pulled an open card back to its gate: closing the tray returns there.
    const trayStageRef = useRef(null);
    const recordingRef = useRef(false);
    const ownerPlacesRef = useRef(ownerPlaces);
    const blowTrackedRef = useRef(false);
    const candlePostedRef = useRef(false);
    const viewPostedRef = useRef(false);
    const loveInFlightRef = useRef(false);
    const lovedRef = useRef(false);
    const vipOpenRef = useRef(initialModal);
    const sheetTrackedRef = useRef(false);
    const voiceRef = useRef(null);
    const voiceTimer = useRef(0);
    const customizeFlagRef = useRef(flags.customize);
    const copiedTimer = useRef(0);
    const headingRef = useRef(null);
    const focusHeadingRef = useRef(false);

    useEffect(() => {
        ownerViewRef.current = ownerView;
        entRef.current = realEnt;
        stageRef.current = stage;
        rehearsingRef.current = rehearsing;
        ownerPlacesRef.current = ownerPlaces;
        recordingRef.current = !!recording;
    });

    // Drop the one-shot flags from the address bar (they are in `flags`). Runs
    // before the sheet's useBackToClose below, so the entry it pushes copies
    // the clean URL. replaceState(null) keeps Next's own history state.
    useEffect(() => {
        if (demo) return;
        try {
            const url = new URL(window.location.href);
            let changed = false;
            ONE_SHOT_PARAMS.forEach((key) => {
                if (url.searchParams.has(key)) {
                    url.searchParams.delete(key);
                    changed = true;
                }
            });
            // ?rehearse stays while this device is rehearsing (Exit strips it).
            // Anyone else carrying it (a copied link) loses it here.
            if (!flags.rehearse && url.searchParams.has('rehearse')) {
                url.searchParams.delete('rehearse');
                changed = true;
            }
            if (changed) window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
        } catch { }
        // Read-once flags: the mount-time value is the point.
    }, [demo, flags.rehearse]);

    // Live theme synchronization to <main data-theme="...">
    useEffect(() => {
        if (!activePage?.theme) return;
        try {
            document.querySelector('main[data-theme]')?.setAttribute('data-theme', activePage.theme);
        } catch { }
    }, [activePage?.theme]);

    // ── Upgrade hot-swap: optimistic first, then the real data.
    useEffect(() => {
        if (demo) return undefined;
        const onActivated = (e) => {
            // The card is now really on the new plan: the rehearsal and any
            // try-on have nothing left to preview.
            endRehearsalRef.current?.();
            setTrial(null);
            setTrayOpen(false);
            setTryNonce(0);
            const nextPlan = ['vip', 'premiere', 'group'].includes(e?.detail?.plan) ? e.detail.plan : 'vip';
            // Paying makes this browser the owner only where the card was
            // made (it holds the edit token). A buyer paying from a recovery
            // link elsewhere would get Customize and setup, which the server
            // refuses (403) without the token.
            const canEdit = !!readToken(pageId);
            try {
                sessionStorage.setItem(`bgen_vip_${pageId}`, '1');
                if (canEdit) localStorage.setItem(`bgen_owner_${pageId}`, '1');
                localStorage.removeItem(`bgen_pending_vip_${pageId}`);
            } catch { }
            if (canEdit) setIsOwner(true);
            setClientVipData((prev) => {
                const base = prev?.page || page;
                const currentRank = PLAN_RANK[planOf(base)] || 0;
                const planToUse = PLAN_RANK[nextPlan] >= currentRank ? nextPlan : planOf(base);
                const nextEnt = getEntitlements({ plan: planToUse, isVip: true, isVipPro: true, isGroup: planToUse === 'group' });
                // The opening the owner saved while it was locked now plays (with the cities the owner saved).
                const nextEdition = resolveActiveEdition({ edition: base.originalEdition || base.edition }, nextEnt);
                return {
                    page: {
                        ...base,
                        plan: planToUse,
                        isVip: true,
                        isVipPro: true,
                        isGroup: base.isGroup || planToUse === 'group',
                        theme: base.originalTheme || base.theme || 'royal',
                        music: e?.detail?.track || base.originalMusic || base.music || 'classic',
                        ...openingOf(nextEdition, ownerPlacesRef.current),
                        lockedPhotosCount: 0,
                        ent: { ...(base.ent || {}), ...nextEnt },
                    },
                    photos: prev?.photos || photos,
                };
            });
            const token = readToken(pageId);
            const refetch = (attempt = 1) => {
                fetchCard(pageId, token)
                    .then((data) => {
                        if (data?.success && data.page) {
                            setClientVipData((prev) => {
                                // Never downgrade the optimistic plan with a stale read.
                                const fresh = data.page;
                                const prevRank = PLAN_RANK[planOf(prev?.page)] || 0;
                                if ((PLAN_RANK[planOf(fresh)] || 0) < prevRank && attempt < 3) return prev;
                                return { page: fresh, photos: data.photos || prev?.photos || photos };
                            });
                            if (data.owner) setOwnerData({ owner: data.owner });
                            const missingPhotos = (data.photos?.length || 0) < (data.page.photosCount || 0);
                            if (attempt < 3 && (missingPhotos || !data.page.isVip)) setTimeout(() => refetch(attempt + 1), 700);
                        } else if (attempt < 3) {
                            setTimeout(() => refetch(attempt + 1), 700);
                        }
                    })
                    .catch(() => { if (attempt < 3) setTimeout(() => refetch(attempt + 1), 700); });
            };
            refetch(1);
        };
        window.addEventListener('bgen:vip_activated', onActivated);
        return () => window.removeEventListener('bgen:vip_activated', onActivated);
    }, [demo, pageId, page, photos]);

    // ── Owner / upgrade-return refresh. Recipients make NO extra DB fetch:
    // only owners, ?vip / ?fresh returns and a pending order trigger it.
    useEffect(() => {
        let pendingJson = null;
        let vipSession = false;
        try {
            pendingJson = localStorage.getItem(`bgen_pending_vip_${pageId}`);
            vipSession = !!sessionStorage.getItem(`bgen_vip_${pageId}`);
        } catch { }
        const shouldFetch = !demo && ((flags.owner && !flags.viewer) || flags.vipQuery || flags.freshQuery || !!pendingJson || (vipSession && flags.ownerKey));
        if (!shouldFetch) return undefined;
        let alive = true;
        const token = readToken(pageId);
        fetchCard(pageId, token)
            .then((data) => {
                if (!alive) return;
                setOwnerLoading(false);
                if (!data?.success || !data.page) return;
                const fresh = data.page;
                const freshPhotos = data.photos || [];
                if (flags.owner && !flags.viewer) {
                    setOwnerData({ owner: data.owner || null });
                    const loves = Number(data.owner?.loves ?? fresh.loves);
                    if (Number.isFinite(loves)) setHeartCount(loves);
                }
                const improved = (PLAN_RANK[planOf(fresh)] || 0) > (PLAN_RANK[planOf(page)] || 0)
                    || freshPhotos.length > (photos?.length || 0)
                    || (!!page.sealed && !fresh.sealed)
                    || (flags.owner && (fresh.theme !== page.theme || fresh.music !== page.music
                        || fresh.voiceUrl !== page.voiceUrl || fresh.revealAt !== page.revealAt || fresh.secretGift !== page.secretGift
                        || fresh.originalEdition !== page.originalEdition));
                if (improved) {
                    setClientVipData({ page: fresh, photos: freshPhotos.length ? freshPhotos : photos });
                    // An upgrade return makes this browser the owner only with
                    // owner evidence (owner key or edit token): a stale render
                    // opened from a forwarded ?vip=1 link must not turn a
                    // recipient into the creator, and a buyer who paid from a
                    // recovery link on another device cannot edit (403).
                    if (fresh.isVip && (flags.vipQuery || pendingJson)) {
                        try {
                            if (pendingJson) localStorage.removeItem(`bgen_pending_vip_${pageId}`);
                            if (flags.ownerKey) {
                                sessionStorage.setItem(`bgen_vip_${pageId}`, '1');
                                localStorage.setItem(`bgen_owner_${pageId}`, '1');
                            }
                        } catch { }
                        if (flags.ownerKey) setIsOwner(true);
                    }
                } else if (pendingJson) {
                    // A checkout may still be settling: ask the order status once.
                    try {
                        const pending = JSON.parse(pendingJson);
                        if (pending?.orderId && pending?.pollToken) {
                            fetch(`/api/premium/order/status?orderId=${encodeURIComponent(pending.orderId)}&token=${encodeURIComponent(pending.pollToken)}`)
                                .then((r) => r.json())
                                .then((statusData) => {
                                    if (!alive || !statusData?.paid) return;
                                    return fetchCard(pageId, token).then((d2) => {
                                        if (!alive || !d2?.success || !d2.page) return;
                                        setClientVipData({ page: d2.page, photos: d2.photos || photos });
                                        const canEdit = !!readToken(pageId);
                                        try {
                                            sessionStorage.setItem(`bgen_vip_${pageId}`, '1');
                                            if (canEdit) localStorage.setItem(`bgen_owner_${pageId}`, '1');
                                            localStorage.removeItem(`bgen_pending_vip_${pageId}`);
                                        } catch { }
                                        if (canEdit) setIsOwner(true);
                                    });
                                })
                                .catch(() => { });
                        }
                    } catch { }
                }
            })
            .catch(() => { if (alive) setOwnerLoading(false); });
        return () => { alive = false; };
    }, [demo, pageId, flags, page, photos]);

    // A friendly nudge after an upgrade return (?vip=1). The toast and the
    // plan's display name are fetched only for this owner moment, so the
    // recipient's page carries neither.
    const vipToastRef = useRef(false);
    useEffect(() => {
        if (!flags.vipQuery || !paid || !ownerView || vipToastRef.current) return;
        vipToastRef.current = true;
        const description = realEnt.customize ? 'Same link, now upgraded. Tap Customize to change the look or song.' : 'Same link, now upgraded.';
        Promise.all([import('@/components/ui/toast'), import('@/lib/pricing')])
            .then(([{ toast }, { PLANS }]) => {
                toast({ title: `${PLANS?.[plan]?.name || 'VIP'} is on`, description, tone: 'success' });
            })
            .catch(() => { });
    }, [flags.vipQuery, paid, ownerView, plan, realEnt.customize]);

    // ── Owner surfaces: upgrade sheet, customizer, Premiere settings.
    const openVipModal = useCallback((detail = {}) => {
        track('upgrade_cta_click', { path: `/b/[id]${detail.plan ? `#${detail.plan}` : ''}` });
        vipOpenRef.current = true;
        setVipModalMounted(true);
        setVipModal({ open: true, entry: 'upgrade', plan: detail.plan || null });
    }, []);

    const openCustomizer = useCallback(() => {
        setCustomizerMounted(true);
        setCustomizerOpen(true);
    }, []);

    useEffect(() => {
        const onOpenVip = (e) => {
            // Recipients never see an upgrade prompt, whoever dispatches it.
            if (!ownerViewRef.current) return;
            openVipModal(e?.detail || {});
        };
        const onCustomize = (e) => {
            if (!ownerViewRef.current) return;
            if (entRef.current.customize) {
                // Tell the post-create sheet it was handled in place, so it
                // skips its ?customize=1 hard-navigation fallback.
                e?.preventDefault?.();
                openCustomizer();
                return;
            }
            // Fired right after an upgrade whose hot-swap has not landed yet:
            // let the sheet fall back to a fresh render of the paid card.
            if (e?.cancelable && e?.detail?.source === 'post_create') return;
            openVipModal({ plan: 'vip', source: 'customize' });
        };
        window.addEventListener('vip:open', onOpenVip);
        window.addEventListener('vip:customize', onCustomize);
        return () => {
            window.removeEventListener('vip:open', onOpenVip);
            window.removeEventListener('vip:customize', onCustomize);
        };
    }, [openVipModal, openCustomizer]);

    // ?customize=1 opens the customizer for paid owners (once the plan is known).
    useEffect(() => {
        if (!customizeFlagRef.current || !ownerView || !realEnt.customize) return undefined;
        // The flag is consumed inside the frame callback, so a StrictMode
        // re-run of this effect (cleanup + run) still opens it once.
        const raf = window.requestAnimationFrame(() => {
            if (!customizeFlagRef.current) return;
            customizeFlagRef.current = false;
            openCustomizer();
        });
        return () => window.cancelAnimationFrame(raf);
    }, [ownerView, realEnt.customize, openCustomizer]);

    // Closing is one path whoever asked for it: the sheet's own controls
    // (X, Escape, swipe, 'Continue with free card'), an upgrade, or Back (via
    // useBackToClose). `via` is what the funnel records as sheet_close.
    // The owner block (opened, candles, when the photos come down) is read again
    // after the sheet: a reminder saved in it keeps the photos, so the dock's
    // 'photos come down' tip must not outlive that.
    const refreshOwner = useCallback(() => {
        const token = readToken(pageId);
        if (!token || !ownerViewRef.current) return;
        fetchCard(pageId, token)
            .then((data) => { if (data?.success && data.owner) setOwnerData({ owner: data.owner }); })
            .catch(() => { });
    }, [pageId]);

    const closeVipModal = useCallback((via) => {
        if (!vipOpenRef.current) return;
        vipOpenRef.current = false;
        setVipModal((m) => ({ ...m, open: false }));
        track('sheet_close', { label: via, cardId: pageId });
        if (via !== 'rehearse') refreshOwner();
    }, [pageId, refreshOwner]);

    const handleCloseVipModal = (result) => closeVipModal(result?.upgraded ? 'upgraded' : 'close');

    // The post-create sheet is the page's front layer: Back closes it (and the
    // address bar is already clean, so Back can never reopen it or loop).
    const sheetShown = vipModal.open && vipModalMounted && (ownerView || initialModal);
    useBackToClose(sheetShown, () => closeVipModal('back'), 'post-create');
    useBackToClose(ownerView && customizerMounted && customizerOpen, () => setCustomizerOpen(false), 'customizer');
    useBackToClose(ownerView && premiereMounted && premiereOpen, () => setPremiereOpen(false), 'premiere-settings');


    const openPremiereSheet = useCallback(() => {
        setPremiereMounted(true);
        setPremiereOpen(true);
    }, []);

    // ── Dress rehearsal (owner only). The shown card becomes the preview
    // route's card for the chosen plan; the real card, the dock and the upgrade
    // sheet keep reading the saved one. ?rehearse=<plan> mirrors the state in
    // the address bar (a refresh keeps it) and Exit strips it.
    const setRehearseParam = useCallback((value) => {
        try {
            const url = new URL(window.location.href);
            if (value) url.searchParams.set('rehearse', value);
            else url.searchParams.delete('rehearse');
            window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
        } catch { }
    }, []);

    const stopVoice = useCallback(() => {
        window.clearTimeout(voiceTimer.current);
        try { voiceRef.current?.pause(); } catch { }
        voiceRef.current = null;
        setVoiceAudio(null);
    }, []);

    const endRehearsal = useCallback(() => {
        if (!rehearsingRef.current) return;
        rehearsingRef.current = false;
        setRehearsal(null);
        setRehearseParam(null);
        stopVoice();
        setCandleDone(false);
        const before = stageBeforeRef.current;
        stageBeforeRef.current = null;
        if (before) setStage(before.stage);
        try { window.scrollTo({ top: 0 }); } catch { }
    }, [setRehearseParam, stopVoice]);

    useEffect(() => {
        endRehearsalRef.current = endRehearsal;
    });

    // `options.edition` rehearses that opening instead of the saved one (the plan
    // sheet's "See it open" chips); `options` may also be an event, which has none.
    const startRehearsal = useCallback((target, options) => {
        if (!ownerViewRef.current || rehearsingRef.current) return;
        const next = REHEARSE_PLANS.includes(target) ? target : 'vip';
        const edition = typeof options?.edition === 'string' && EDITION_IDS.includes(options.edition) ? options.edition : null;
        stageBeforeRef.current = { stage: stageRef.current };
        rehearsingRef.current = true;
        // A try-on in progress gives way to the rehearsal.
        trayStageRef.current = null;
        setTrayOpen(false);
        setTrial(null);
        setTryNonce(0);
        setRehearseParam(next);
        setRehearsal({ plan: next, edition, status: 'loading', data: null });
        try { window.scrollTo({ top: 0 }); } catch { }
    }, [setRehearseParam]);

    const rehearsalPlan = rehearsal?.plan;
    const rehearsalStatus = rehearsal?.status;
    useEffect(() => {
        if (!ownerView || rehearsalStatus !== 'loading') return undefined;
        let alive = true;
        const token = readToken(pageId);
        const request = token
            ? fetch(`/api/birthday/${pageId}/preview?plan=${encodeURIComponent(rehearsalPlan)}`, { cache: 'no-store', headers: { 'x-edit-token': token } })
                .then((r) => (r.ok ? r.json() : null))
            : Promise.resolve(null);
        request
            .catch(() => null)
            .then((data) => {
                if (!alive) return;
                if (!data?.success || !data.page) {
                    notify({
                        title: "Couldn't open the preview",
                        description: 'Open this card on the phone you made it on, then try again.',
                        tone: 'error',
                    });
                    endRehearsalRef.current?.();
                    return;
                }
                stopVoice();
                setCandleDone(false);
                setRehearsal((r) => (r && r.status === 'loading'
                    ? { ...r, status: 'ready', data: { page: data.page, photos: data.photos || [], status: data.status || null } }
                    : r));
                // A saved reveal time still ahead plays as a short 3-2-1 crack,
                // with a skip; otherwise straight to the gift.
                const sealedAhead = !!data.page.ent?.midnightReveal && revealPending(data.page);
                setStage(sealedAhead ? 'countdown' : 'gate');
                // What the dock reads for its tips stays current too.
                if (data.status) {
                    setOwnerData((d) => ({
                        owner: {
                            ...(d?.owner || {}),
                            firstViewedAt: data.status.openedAt,
                            candleBlownAt: data.status.candleBlownAt,
                            viewCount: data.status.viewCount,
                            photoExpiresAt: data.status.photoExpiresAt,
                        },
                    }));
                }
                track('rehearsal_open', { cardId: pageId, label: rehearsalPlan });
            });
        return () => { alive = false; };
    }, [ownerView, rehearsalStatus, rehearsalPlan, pageId, stopVoice]);

    const onRehearsalEnd = useCallback(() => {
        track('rehearsal_end', { cardId: pageId, label: rehearsalPlan });
    }, [pageId, rehearsalPlan]);

    const switchOnFromRehearsal = () => {
        track('rehearsal_cta_click', { cardId: pageId, label: rehearsalPlan });
        openVipModal({ plan: rehearsalPlan, source: 'rehearsal' });
    };

    // 'Preview it as them' from the upgrade sheet: close it, then rehearse.
    const rehearseFromSheet = useCallback((target, options) => {
        if (options?.edition) track('edition_preview', { cardId: pageId, label: `sheet:${options.edition}` });
        closeVipModal('rehearse');
        startRehearsal(target, options);
    }, [closeVipModal, startRehearsal, pageId]);

    // ── Try-on (free-plan owners): a look or song painted over the real card,
    // saved only by 'Keep'. Closing the tray puts the card back.
    const openTray = useCallback(() => {
        if (!ownerViewRef.current || rehearsingRef.current) return;
        track('tryon_open', { cardId: pageId, label: 'dock' });
        setTrayMounted(true);
        setTrayOpen(true);
    }, [pageId]);

    // Back to the start of the card: its gate, with the candles unlit again. Used by
    // "Replay the opening" and when the tray shows another opening on the owner's card.
    const backToGate = useCallback(() => {
        setCandleDone(false);
        setGateNonce((n) => n + 1);
        setStage('gate');
        try { window.scrollTo({ top: 0 }); } catch { }
    }, []);

    const closeTray = useCallback(() => {
        setTrayOpen(false);
        setTrial(null);
        setTryNonce(0);
        // An opening try-on took the open card back to its gate: put it back.
        const back = trayStageRef.current;
        trayStageRef.current = null;
        if (back) setStage((s) => (s === 'gate' ? back : s));
    }, []);
    useBackToClose(ownerView && trayMounted && trayOpen, closeTray, 'try-on');

    const tryOn = useCallback((pick) => {
        setTrial((prev) => ({ ...(prev || {}), ...pick }));
        // A song tap also starts that song (AudioPlayer tryNonce).
        if (pick.music) setTryNonce((n) => n + 1);
        // An opening tap replays the gate on the owner's own card ("Tap the card above to open it").
        if (typeof pick.edition === 'string' && EDITION_IDS.includes(pick.edition)) {
            track('edition_preview', { cardId: pageId, label: `tryon:${pick.edition}` });
            if (stageRef.current === 'open') trayStageRef.current = 'open';
            if (stageRef.current !== 'gate') backToGate();
            else setGateNonce((n) => n + 1);
        }
    }, [pageId, backToGate]);

    const resetTrial = useCallback(() => {
        setTrial(null);
        setTryNonce(0);
    }, []);

    // ── "Record the opening" (owner only, from the dock): the card's chrome steps
    // aside, 3-2-1 counts down over the closed card, the opening plays and the
    // hero holds for a few seconds, for the phone's own screen recorder. Nothing is
    // captured or sent by us.
    const startRecording = useCallback(() => {
        if (!ownerViewRef.current || rehearsingRef.current || recordingRef.current) return;
        trayStageRef.current = null;
        setTrayOpen(false);
        setTrial(null);
        setTryNonce(0);
        backToGate();
        setRecording({ n: RECORD_COUNT });
    }, [backToGate]);

    const cancelRecording = useCallback(() => setRecording(null), []);

    const recordingN = recording ? recording.n : null;
    useEffect(() => {
        if (recordingN == null || recordingN <= 0) return undefined;
        const timer = window.setTimeout(() => {
            if (recordingN > 1) {
                setRecording({ n: recordingN - 1 });
                return;
            }
            setRecording({ n: 0 });
            // The count is the tap: the gate, whichever it is (Gift box or an opening), opens.
            try { document.querySelector('.bgc-gate button.bgc-gift-btn')?.click(); } catch { }
        }, 1000);
        return () => window.clearTimeout(timer);
    }, [recordingN]);

    // While it plays: hold on the hero once the card is open, and never get stuck.
    const recordingPlays = recordingN === 0;
    useEffect(() => {
        if (!recordingPlays) return undefined;
        const timer = window.setTimeout(() => setRecording(null), stage === 'open' ? RECORD_HOLD_MS : RECORD_GIVE_UP_MS);
        return () => window.clearTimeout(timer);
    }, [recordingPlays, stage]);

    // A saved opening (the PATCH response `page`, from Keep or from the tray's
    // "Add cities") onto the card: what it will play, the cities, and `saved`.
    // The card still shows the Gift box until the plan includes the opening.
    const applySavedOpening = useCallback((saved) => {
        if (!saved || typeof saved.edition !== 'string') return;
        setClientVipData((prev) => {
            const base = prev?.page || page;
            const edition = resolveActiveEdition({ edition: saved.edition }, getEntitlements(base));
            const cities = saved.fromPlace || saved.toPlace ? { from: saved.fromPlace || null, to: saved.toPlace || null } : null;
            return {
                page: {
                    ...base,
                    originalEdition: saved.edition,
                    ...openingOf(edition, cities),
                    saved: { ...(base.saved || {}), ...(saved.saved || {}) },
                },
                photos: prev?.photos || photos,
            };
        });
        setOwnerData((d) => ({
            owner: { ...(d?.owner || {}), edition: saved.edition, fromPlace: saved.fromPlace || null, toPlace: saved.toPlace || null },
        }));
    }, [page, photos]);

    // Keep: save the picks with the existing PATCH (a free card may store a VIP
    // look or a paid opening; it shows the free fallback until paid), then open
    // checkout at the plan the picks need: VIP for a VIP look or song, the
    // opening's own plan for an opening the card does not include yet (the
    // highest wins). A free-only pick just saves and shows.
    // `onKeep({ pay, plan })`: `pay` = a VIP look or song, `plan` = a plan the tray already knows is needed.
    const keepTrial = useCallback(async ({ pay, plan: needed } = {}) => {
        if (!trial || trialBusy) return;
        const token = readToken(pageId);
        if (!token) {
            notify({ title: "Can't save from here", description: 'Open this card on the phone you made it on to keep a look.', tone: 'error' });
            return;
        }
        setTrialBusy(true);
        track('tryon_keep_click', { cardId: pageId, label: pay ? 'vip' : 'free' });
        if (trial.edition) track('edition_keep_click', { cardId: pageId, label: trial.edition });
        try {
            const body = {};
            if (trial.theme) body.theme = trial.theme;
            if (trial.music) body.music = trial.music;
            if (trial.edition) body.edition = trial.edition;
            const r = await fetch(`/api/birthday/${pageId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'x-edit-token': token },
                body: JSON.stringify(body),
            });
            const data = await r.json().catch(() => null);
            if (!r.ok || !data?.success || !data.page) throw new Error(data?.error || 'Could not save');
            const saved = data.page;
            setClientVipData((prev) => {
                const base = prev?.page || page;
                const baseEnt = getEntitlements(base);
                return {
                    page: {
                        ...base,
                        // The saved choice, kept for the upgrade (and the sheet's before/after) ...
                        originalTheme: saved.theme ?? base.originalTheme,
                        originalMusic: saved.music ?? base.originalMusic,
                        // ... and what this free card really shows for it.
                        theme: resolveActiveTheme({ theme: saved.theme }, baseEnt),
                        music: resolveActiveMusic({ music: saved.music }, baseEnt),
                    },
                    photos: prev?.photos || photos,
                };
            });
            if (trial.edition) applySavedOpening(saved);
            // The plan the picks need: the caller's, VIP for a VIP look or song, an opening's own.
            let target = pay ? 'vip' : null;
            if (REHEARSE_PLANS.includes(needed)) target = higherPlan(target, needed);
            const openingPlan = trial.edition ? EDITION_PLAN[trial.edition] : null;
            if (REHEARSE_PLANS.includes(openingPlan) && !entRef.current.editions?.includes(trial.edition)) target = higherPlan(target, openingPlan);
            closeTray();
            if (target) openVipModal({ plan: target, source: 'tryon' });
            else notify({ title: 'Saved', description: trial.edition ? 'Your card has its new opening.' : 'Your card has its new look.', tone: 'success' });
        } catch (err) {
            notify({ title: "Couldn't save that", description: err?.message || 'Try again in a moment.', tone: 'error' });
        } finally {
            setTrialBusy(false);
        }
    }, [trial, trialBusy, pageId, page, photos, closeTray, openVipModal, applySavedOpening]);

    useEffect(() => {
        if (!sheetShown) {
            sheetTrackedRef.current = false;
            return;
        }
        if (sheetTrackedRef.current) return;
        sheetTrackedRef.current = true;
        track('sheet_open', { label: vipModal.entry, cardId: pageId });
    }, [sheetShown, vipModal.entry, pageId]);

    const handleCopyLink = async () => {
        try {
            const url = `${window.location.origin}/b/${pageId}`;
            await navigator.clipboard.writeText(url);
            trackShare({ pageId, channel: 'copy', source: 'creator_notice' });
            setCopiedNotice(true);
            window.clearTimeout(copiedTimer.current);
            copiedTimer.current = window.setTimeout(() => setCopiedNotice(false), 2000);
        } catch { }
    };

    // ── Views: one per visit (session + server cookie), never for the
    // creator, previews or ?viewer=1, and not while the midnight lock holds.
    useEffect(() => {
        if (stage === 'countdown' || realPage.sealed || viewPostedRef.current) return;
        if (!recipientView || checkIsOwner(pageId)) return;
        viewPostedRef.current = true;
        try {
            const key = `bgen-viewed-${pageId}`;
            if (sessionStorage.getItem(key) || localStorage.getItem(key)) return;
            sessionStorage.setItem(key, '1');
            localStorage.setItem(key, '1');
            fetch(`/api/birthday/${pageId}/react`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: 'view' }),
            }).catch(() => { });
        } catch { }
    }, [stage, recipientView, pageId, realPage.sealed]);

    useEffect(() => {
        if (stage === 'countdown' && recipientView) trackOnce('reveal_gate_view', { path: '/b/[id]#premiere' });
    }, [stage, recipientView]);

    // ── Opening.
    const handleOpenStart = () => {
        focusHeadingRef.current = true;
        // Inside the tap (the first gesture), so the sound effects can start.
        moment('open');
        // Bless the voice note inside the tap (iOS), muted; it starts for
        // real once the reveal has landed.
        const url = activePage.voiceUrl;
        if (!url || voiceRef.current || typeof Audio === 'undefined') return;
        try {
            const a = new Audio();
            a.preload = 'auto';
            a.setAttribute('playsinline', '');
            a.muted = true;
            a.src = url;
            const p = a.play();
            if (p && typeof p.catch === 'function') p.catch(() => { });
            voiceRef.current = a;
            setVoiceAudio(a);
            voiceTimer.current = window.setTimeout(() => {
                if (!a.muted) return; // the listener already took over
                try {
                    a.pause();
                    a.currentTime = 0;
                    a.muted = false;
                    const p2 = a.play();
                    if (p2 && typeof p2.catch === 'function') p2.catch(() => { });
                } catch { }
            }, 1500);
        } catch { }
    };

    useEffect(() => () => {
        window.clearTimeout(voiceTimer.current);
        window.clearTimeout(copiedTimer.current);
        try { voiceRef.current?.pause(); } catch { }
    }, []);

    // Warm the chunks the reveal needs while the recipient looks at the gift
    // (confetti too: loaded late, it fired after the gift had gone).
    useEffect(() => {
        const warm = () => {
            import('@/components/PhotoGallery').catch(() => { });
            import('canvas-confetti').catch(() => { });
            if (activePage.voiceUrl) import('@/components/card/VoiceNotePlayer').catch(() => { });
            if (ent.handwriting) import('@/components/card/HandwrittenMessage').catch(() => { });
            // The scenes below the candles, for the cards that have them (their chunks stay off every other card).
            if (skyEligible) SCENES.nightSky.load().catch(() => { });
            if (lane.on) SCENES.memoryLane.load().catch(() => { });
            if (songPlays) import('@/components/song/TheirSongCard').catch(() => { });
            if (celebrates) import('@/components/card/CelebrateMoment').catch(() => { });
        };
        if (typeof window.requestIdleCallback === 'function') {
            const id = window.requestIdleCallback(warm, { timeout: 2500 });
            return () => window.cancelIdleCallback?.(id);
        }
        const t = window.setTimeout(warm, 1200);
        return () => window.clearTimeout(t);
    }, [activePage.voiceUrl, ent.handwriting, skyEligible, lane.on, songPlays, celebrates]);

    const handleOpened = () => setStage('open');
    const handleCountdownDone = useCallback(() => setStage('gate'), []);

    // The gift button unmounts as the card opens: move focus to the
    // 'Happy Birthday' heading so keyboard and screen-reader users are not
    // dropped back to the top of the page.
    useEffect(() => {
        if (stage !== 'open' || !focusHeadingRef.current) return;
        focusHeadingRef.current = false;
        try { headingRef.current?.focus({ preventScroll: true }); } catch { }
    }, [stage]);

    // ── Sealed Premiere card: the server keeps the message, photos, voice
    // note and secret gift back until midnight (buildClientPage `sealed`).
    // Ask once on arrival (a cached sealed page may be opened after
    // midnight, and the answer's Date header corrects this phone's clock),
    // then again just after the reveal, spread over a few seconds so a
    // midnight crowd does not arrive at once. No retry cap; a phone that
    // froze its timers in the background asks again when it comes back.
    const sealedRevealAt = realPage.revealAt || page.revealAt || null;
    useEffect(() => {
        if (!sealedWait) return undefined;
        let alive = true;
        let timer = 0;
        let inFlight = false;
        let offset = 0;
        let tries = 0;
        const revealMs = new Date(sealedRevealAt).getTime();
        const untilReveal = () => (Number.isFinite(revealMs) ? revealMs - (Date.now() + offset) : 0);
        const schedule = (ms) => {
            window.clearTimeout(timer);
            timer = window.setTimeout(attempt, Math.max(0, Math.min(ms, SIX_HOURS)));
        };
        const afterReveal = () => untilReveal() + 400 + Math.random() * 2600;
        const backoff = () => Math.min(15000, 1000 * Math.max(1, tries));
        function attempt() {
            if (inFlight || !alive) return;
            inFlight = true;
            fetch(`/api/birthday/${pageId}?fresh=${Date.now()}`, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } })
                .then(async (r) => ({ serverNow: Date.parse(r.headers.get('date') || ''), data: await r.json() }))
                .then(({ serverNow, data }) => {
                    inFlight = false;
                    if (!alive) return;
                    // HTTP dates drop the milliseconds: +500ms is the mean.
                    if (Number.isFinite(serverNow)) offset = serverNow + 500 - Date.now();
                    if (data?.success && data.page && !data.page.sealed) {
                        // Unsealed means the server is past the reveal: make
                        // sure this phone's countdown agrees, then open.
                        if (Number.isFinite(revealMs)) offset = Math.max(offset, revealMs - Date.now());
                        setClockOffset(offset);
                        setClientVipData({ page: data.page, photos: data.photos || [] });
                        return;
                    }
                    setClockOffset(offset);
                    tries += 1;
                    schedule(untilReveal() > 0 ? afterReveal() : backoff());
                })
                .catch(() => {
                    inFlight = false;
                    if (!alive) return;
                    tries += 1;
                    schedule(backoff());
                });
        }
        attempt();
        const wake = () => {
            if (document.visibilityState === 'hidden') return;
            tries = 0;
            if (untilReveal() <= 1000) attempt();
            else schedule(afterReveal());
        };
        document.addEventListener('visibilitychange', wake);
        window.addEventListener('online', wake);
        return () => {
            alive = false;
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', wake);
            window.removeEventListener('online', wake);
        };
    }, [sealedWait, sealedRevealAt, pageId]);

    // ── Candles: the recipient's "aha".
    const handleCandleBlown = () => {
        setCandleDone(true);
        // Never while sealed: the open receipt must not say 'Candles blown'
        // for a card the recipient has not seen yet. A recipient who opened
        // the creator's copied ?created=1 link counts like any other (the
        // owner is told apart by evidence on their device, never by the URL).
        const counted = recipientView && !realPage.sealed && !checkIsOwner(pageId);
        if (counted && !candlePostedRef.current) {
            candlePostedRef.current = true;
            try {
                fetch(`/api/birthday/${pageId}/react`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ type: 'candle' }),
                    keepalive: true,
                }).catch(() => { });
            } catch { }
        }
        if (blowTrackedRef.current || !counted) return;
        blowTrackedRef.current = true;
        track('candle_blown', { path: '/b/[id]' });
    };

    // ── Love: every tap animates; only the first tap per browser counts
    // (bgen-loved-<id> in both storages; the server's cookie backs it up).
    // The mark is written once the server has the love, so a failed request
    // (a dropped connection) does not lose it: the next tap tries again.
    const sendLove = () => {
        if (!recipientView || checkIsOwner(pageId)) return;
        if (loveInFlightRef.current || lovedRef.current) return;
        const key = `bgen-loved-${pageId}`;
        try {
            if (sessionStorage.getItem(key) || localStorage.getItem(key)) {
                lovedRef.current = true;
                return;
            }
        } catch { }
        loveInFlightRef.current = true;
        fetch(`/api/birthday/${pageId}/react`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'love' }),
        })
            .then((r) => r.json())
            // Only a counted love carries the new total. A duplicate (this
            // browser was already counted) leaves the number as it is rather
            // than showing a +1 that never happened.
            .then((d) => {
                if (!d?.success) return;
                lovedRef.current = true;
                try {
                    sessionStorage.setItem(key, '1');
                    localStorage.setItem(key, '1');
                } catch { }
                if (typeof d.loves === 'number') setHeartCount(d.loves);
            })
            .catch(() => { })
            .finally(() => { loveInFlightRef.current = false; });
    };

    // ── Proof moment (owner only): real love from the recipient. Free and VIP
    // cards get a nudge; which plan it names (and its price) is decided inside
    // the lazy ProofBanner, so recipients never load the recommender.
    const candleProof = ownerData?.owner?.candleBlownAt || null;
    const showProofBanner = ownerView && (plan === 'free' || plan === 'vip') && heartCount > 0 && !proofDismissed && stage === 'open';

    // Once per session; keeps the real /b/<id> path (the tests assert it).
    const onProofShown = useCallback(() => trackOnce('proof_upsell_shown'), []);

    const dismissProof = () => {
        setProofDismissed(true);
        try { localStorage.setItem(`bgen-proof-dismissed-${pageId}`, '1'); } catch { }
    };

    const openProofUpsell = (proofPlan) => {
        track('proof_upsell_click', { path: '/b/[id]' });
        openVipModal({ plan: proofPlan, source: 'proof' });
    };

    // ── Premiere settings save → reflect on the card without a reload.
    const onPremiereSaved = useCallback(({ field, value } = {}) => {
        if (!['voiceUrl', 'revealAt', 'secretGift', 'born'].includes(field)) return;
        setClientVipData((prev) => {
            const base = prev?.page || page;
            const saved = { ...(base.saved || {}) };
            if (field === 'voiceUrl') saved.voice = !!value;
            if (field === 'revealAt') saved.reveal = !!value;
            if (field === 'secretGift') saved.secretGift = !!value;
            if (field === 'born') saved.born = !!value;
            return { page: { ...base, [field]: value || null, saved }, photos: prev?.photos || photos };
        });
        setOwnerData((d) => ({ owner: { ...(d?.owner || {}), [field]: value || null } }));
        // The rehearsal shows the saved input at once (a placeholder becomes the real thing).
        setRehearsal((r) => {
            if (!r?.data) return r;
            const rsaved = { ...(r.data.page.saved || {}) };
            if (field === 'voiceUrl') rsaved.voice = !!value;
            if (field === 'revealAt') rsaved.reveal = !!value;
            if (field === 'secretGift') rsaved.secretGift = !!value;
            if (field === 'born') rsaved.born = !!value;
            return { ...r, data: { ...r.data, page: { ...r.data.page, [field]: value || null, saved: rsaved } } };
        });
        // Turning the midnight lock off while its countdown is showing drops
        // straight to the gift (the countdown would otherwise fall back to the
        // server's old revealAt).
        if (field === 'revealAt' && !value) setStage((s) => (s === 'countdown' ? 'gate' : s));
    }, [page, photos]);

    // The memory lane's years and captions, saved from the card (LaneOwnerButton): the shown photos
    // and the rehearsal's follow at once. `items` = [{ id, year, month, caption }], `order` = ids.
    const onLaneSaved = useCallback(({ items, order } = {}) => {
        setClientVipData((prev) => ({ page: prev?.page || page, photos: mergePhotoMeta(prev?.photos || photos, items, order) }));
        setRehearsal((r) => (r?.data ? { ...r, data: { ...r.data, photos: mergePhotoMeta(r.data.photos, items, order) } } : r));
    }, [page, photos]);

    // The sheets below read the REAL card (the rehearsal and try-on only paint over it).
    // `born` is what the owner saved ({ on, time, tz, place } | null), `age` the card's: the night sky step opens on both.
    const premiereInitial = useMemo(() => ({
        voiceUrl: ownerData?.owner?.voiceUrl ?? realPage.voiceUrl ?? null,
        revealAt: ownerData?.owner?.revealAt ?? realPage.revealAt ?? null,
        secretGift: ownerData?.owner?.secretGift ?? realPage.secretGift ?? null,
        born: ownerData?.owner?.born ?? realPage.born ?? null,
        age: realPage.age ?? null,
    }), [ownerData, realPage]);

    const modalCard = useMemo(() => ({
        ...realPage,
        photos: realPhotos.map(photoUrl).filter(Boolean),
        photosCount: realPage.photosCount ?? realPhotos.length,
        lockedPhotosCount: realPage.lockedPhotosCount || 0,
        saved: realPage.saved || {
            voice: !!premiereInitial.voiceUrl,
            reveal: !!premiereInitial.revealAt,
            secretGift: !!premiereInitial.secretGift,
        },
    }), [realPage, realPhotos, premiereInitial]);

    // Audio keeps one instance across a hot-swap: clone the server slot with
    // the live track instead of replacing it. "Their song" is the 'custom' track
    // with its own src, even when the card's music is off (the song may also
    // arrive late: a sealed card hands it over when it unseals).
    const audioProps = songPlays
        ? { track: 'custom', src: song.url, customName: song.title || null }
        : { track: activePage.music || 'classic', src: null, customName: null };
    let renderedAudio = null;
    if (React.isValidElement(audioSlot)) {
        renderedAudio = React.cloneElement(audioSlot, { ...audioProps, placement: 'top-right', tryNonce });
    } else if (songPlays || (activePage.music && activePage.music !== 'off')) {
        renderedAudio = <AudioPlayer {...audioProps} placement="top-right" tryNonce={tryNonce} startOpen={stage === 'open'} />;
    }

    const footer = React.isValidElement(shareSlot) ? React.cloneElement(shareSlot, { page: activePage, ent }) : shareSlot;

    const name = activePage.recipientName || 'Friend';
    // The owner's own notice and dock give way to the ribbon while rehearsing.
    const ownerChrome = ownerView && !rehearsing && !recording;
    // While trying looks on, the notice steps aside so the card itself shows.
    const noticeVisible = ownerChrome && showCreatorNotice && !trayOpen;
    const hasTopBand = previewMode || noticeVisible || ownerHint;
    const firstPhoto = photoUrl(activePhotos[0]) || null;
    const secretText = activePage.secretGift;

    // The visitor is usually the birthday person sending love back to the
    // sender; on a group card it is just as often someone who signed it.
    const sender = (activePage.senderName || '').trim();
    const lovesNote = rehearsing || demo
        ? (demo ? 'Reactions are off on this demo card.' : 'Reactions are paused in this preview.')
        : ownerView || ownerHint
        ? 'Your own taps never count. Only their love adds up here.'
        : flags.viewer || previewMode
            ? 'Reactions are paused in this preview.'
            : activePage.isGroup
                ? 'Tap to send love. Everyone who opens this card sees the count.'
                : sender
                    ? `Tap to send ${sender} some love back.`
                    : 'Tap to send some love back.';

    const dockVar = ownerChrome ? dockH : 0;
    const ribbonShown = rehearsing || demo;
    // Everything the recipient sees above the first fold clears the ribbon.
    const topPad = hasTopBand ? '40px' : 'max(72px, calc(env(safe-area-inset-top) + 56px))';
    const rehearsalLoading = rehearsing && !rehearsalData;
    const rehearsalPremiere = rehearsing && rehearsal.plan !== 'vip';
    // The reaction ask and the live party room, for a card that has either. A rehearsal or demo of a
    // Group card shows the party with three labelled pretend friends (nothing is joined or sent).
    const simulatedGroup = (demo || rehearsing) && PARTY_LIVE && !!ent.party;
    const socialOn = !rehearsalLoading && (!!activePage.reactionAsk || !!activePage.party || simulatedGroup);
    const socialStage = stage === 'gate' && sealedWait ? 'countdown' : stage;
    const { EditionGate, EditionHero, EditionEffects } = editionHost || {};

    return (
        <div
            className="relative"
            style={{
                '--dock-h': `${dockVar}px`,
                ...(ribbonShown ? { '--ribbon-h': `${RIBBON_HEIGHT}px` } : null),
            }}
        >
            {shownPaid ? (
                <Ambience theme={activePage.theme} />
            ) : (
                <CelebrationBackground theme={activePage.theme} phase={stage === 'open' ? 'open' : 'gate'} />
            )}

            {rehearsing ? (
                <RehearsalRibbon loading={rehearsalLoading} onExit={endRehearsal} />
            ) : null}
            {demo ? (
                <RehearsalRibbon variant="demo" onLink={() => track('cta_click', { label: 'demo_make_one' })} />
            ) : null}

            {hasTopBand ? (
                <div className="relative z-10 mx-auto flex w-full max-w-xl flex-col gap-3 px-4" style={{ paddingTop: 'max(60px, calc(env(safe-area-inset-top) + 52px))' }}>
                    {/* Preview mode banner: detected client-side from ?preview=1 so the page stays ISR. */}
                    {previewMode ? (
                        <p className="bgc-chip m-0 rounded-2xl px-4 py-2.5 text-center text-sm font-semibold">
                            Preview mode: views &amp; reactions are paused.{' '}
                            <a href={`/b/${pageId}`} className="underline underline-offset-4">Exit preview</a>
                        </p>
                    ) : null}

                    {ownerHint && !previewMode ? (
                        <p className="bgc-chip m-0 rounded-2xl px-4 py-2.5 text-center text-sm font-semibold" role="note">
                            Opened from your receipt, so this visit isn&apos;t counted. To set up or change the card, open it on the phone you made it on.
                        </p>
                    ) : null}

                    {noticeVisible ? (
                        <CreatorNotice
                            name={name}
                            page={realPage}
                            plan={plan}
                            paid={paid}
                            openReceipt={!!realEnt.openReceipt}
                            group={!!realEnt.groupWall || !!realPage.isGroup}
                            owner={ownerData?.owner || null}
                            viewCount={realPage.viewCount || 0}
                            loading={ownerLoading}
                            copied={copiedNotice}
                            onCopy={handleCopyLink}
                            onDismiss={() => setShowCreatorNotice(false)}
                            onRehearse={startRehearsal}
                        />
                    ) : null}
                </div>
            ) : null}

            {rehearsalLoading ? (
                <section className="bgc-gate" role="status" aria-live="polite">
                    <p className="bgc-muted m-0 text-[17px] font-semibold">Getting your preview ready&hellip;</p>
                </section>
            ) : null}

            {!rehearsalLoading && (stage === 'countdown' || (stage === 'gate' && sealedWait)) ? (
                <RevealCountdown
                    page={activePage}
                    // A demo card names no date: its reveal time is sample data.
                    revealAt={demo ? null : (activePage.revealAt || page.revealAt)}
                    isOwner={ownerView && !rehearsing}
                    ready={!sealedWait}
                    rehearse={rehearsing || demo}
                    clockOffset={ownerView ? 0 : clockOffset}
                    onDone={handleCountdownDone}
                    onSkip={() => setStage('gate')}
                />
            ) : null}

            {!rehearsalLoading && stage === 'gate' && !sealedWait ? (
                openingId && !editionFailed ? (
                    // How it opens: the Paper plane, the Holo foil... Until the engine has loaded, the same poster the server painted.
                    EditionGate ? (
                        <EditionGate
                            key={`${openingId}:${gateNonce}`}
                            page={activePage}
                            photos={activePhotos}
                            isOwner={!rehearsing && !demo && (hasTopBand || ownerView)}
                            onOpenStart={handleOpenStart}
                            onOpened={handleOpened}
                        />
                    ) : (
                        <OpeningPlaceholder id={openingId} page={activePage} photos={activePhotos} />
                    )
                ) : (
                    <GiftGate key={gateNonce} page={activePage} isOwner={!rehearsing && !demo && (hasTopBand || ownerView)} onOpenStart={handleOpenStart} onOpened={handleOpened} />
                )
            ) : null}

            {!rehearsalLoading && stage === 'open' ? (
                <div
                    key={rehearsalData ? 'rehearsal' : 'live'}
                    className="relative z-10 mx-auto w-full px-4"
                    style={{
                        paddingTop: `calc(${topPad} + var(--ribbon-h, 0px))`,
                        paddingBottom: `calc(var(--dock-h, 0px) + env(safe-area-inset-bottom) + 24px)`,
                    }}
                >
                    <div className="mx-auto w-full max-w-xl">
                        {openingId && !editionFailed && EditionHero ? (
                            <>
                                {/* The frame the opening ends on (its own "Replay the opening" under it), and its open-stage effects. */}
                                <EditionHero page={activePage} photos={activePhotos} onReplay={recording ? undefined : backToGate} />
                                <EditionEffects page={activePage} photos={activePhotos} />
                            </>
                        ) : null}
                        <RevealHeader page={activePage} paid={shownPaid} headingRef={headingRef} handwriting={!!ent.handwriting} heading={copy.heading} />

                        {activePage.voiceUrl && ent.voiceNote !== false ? (
                            <div className="bgc-rise mt-8" style={{ '--d': '700ms' }}>
                                <VoiceNotePlayer url={activePage.voiceUrl} sender={activePage.senderName} audio={voiceAudio} quiet={!recipientView} />
                            </div>
                        ) : rehearsalPremiere && ent.voiceNote ? (
                            <div className="bgc-rise mt-8" style={{ '--d': '700ms' }}>
                                <RehearsalPlaceholder kind="voice" name={name} onSetup={openPremiereSheet} />
                            </div>
                        ) : null}

                        {songPlays ? (
                            <div className="bgc-rise mt-8" style={{ '--d': '640ms' }}>
                                <TheirSongCard song={song} name={activePage.recipientName} from={activePage.senderName} />
                            </div>
                        ) : null}

                        <div className="theme-card bgc-rise mt-8 rounded-[28px] px-4 pb-4 pt-6 sm:px-8 sm:pt-8" data-ed-anchor="cake" style={{ '--d': '520ms' }}>
                            {celebrates ? (
                                <CelebrateMoment cta={copy.momentCta} glyph={copy.glyph} heading={copy.heading} recipientName={activePage.recipientName} onCelebrate={handleCandleBlown} />
                            ) : (
                                <CandleBlower age={copy.turning ? activePage.age : null} recipientName={activePage.recipientName} onBlow={handleCandleBlown} sticky />
                            )}
                        </div>

                        {candleDone && ent.secretGift && secretText ? (
                            <div className="mt-14">
                                <SecretGift text={secretText} sender={activePage.senderName} quiet={!recipientView} />
                            </div>
                        ) : candleDone && rehearsalPremiere && ent.secretGift ? (
                            <div className="mt-14">
                                <RehearsalPlaceholder kind="gift" name={name} onSetup={openPremiereSheet} />
                            </div>
                        ) : null}

                        {candleDone && ent.film && (copy.id === 'birthday' || copy.filmDeck) ? (
                            <div className="mt-10">
                                <FilmLauncher page={activePage} photoUrl={firstPhoto} quiet={!recipientView} deck={copy.filmDeck || 'birthday'} />
                            </div>
                        ) : null}

                        {candleDone && (!ownerView || rehearsing) && !partyGuest ? (
                            <div className="mt-12">
                                <ReplyCard page={activePage} quiet={!recipientView} noPromo={!!ent.noPromo} />
                            </div>
                        ) : null}

                        {candleDone && skyEligible ? (
                            <div className="mt-16">
                                <NightSkyScene born={activePage.born} name={activePage.recipientName} />
                            </div>
                        ) : candleDone && rehearsalPremiere && ent.nightSky ? (
                            <div className="mt-14">
                                <RehearsalPlaceholder kind="sky" name={name} onSetup={openPremiereSheet} />
                            </div>
                        ) : null}
                    </div>

                    {candleDone && lane.on ? (
                        <div className="mx-auto mt-16 w-full max-w-3xl">
                            <MemoryLaneScene
                                photos={lane.dated}
                                name={activePage.recipientName}
                                age={activePage.age}
                                birthdayDate={activePage.birthdayDate}
                            />
                        </div>
                    ) : null}

                    {ownerChrome && activePhotos.length >= 2 ? (
                        <div className="mx-auto mt-10 flex w-full max-w-xl justify-center">
                            <LaneOwnerButton
                                pageId={pageId}
                                photos={activePhotos}
                                memoryLane={!!realEnt.memoryLane}
                                birthdayDate={realPage.birthdayDate || ''}
                                age={realPage.age ?? ''}
                                onSaved={onLaneSaved}
                            />
                        </div>
                    ) : null}

                    {lane.rest.length > 0 || (ownerChrome && !shownPaid && activePage.lockedPhotosCount > 0) ? (
                        <section className="bgc-reveal mx-auto mt-16 w-full max-w-3xl" aria-label="Photo Memories">
                            <h2 className="bgc-heading m-0 mb-6 text-center text-[1.75rem] font-bold">{lane.on ? 'More memories' : 'Cherished memories'}</h2>
                            <PhotoGallery
                                photos={lane.rest}
                                lockedCount={shownPaid ? 0 : (activePage.lockedPhotosCount || 0)}
                                isOwner={ownerChrome}
                                isVip={shownPaid}
                            />
                        </section>
                    ) : null}

                    {activePage.isGroup && !demo ? (
                        <div className="mx-auto mt-16 w-full max-w-2xl">
                            <GroupWishes
                                pageId={pageId}
                                recipientName={activePage.recipientName}
                                isOwner={ownerChrome}
                                isGroup
                                // Visitors keep 'Add your wish': the card link
                                // itself is often what the group receives.
                            />
                        </div>
                    ) : null}

                    {ent.keepsake && candleDone ? (
                        <section className="bgc-reveal mx-auto mt-16 w-full max-w-xl text-center" aria-label="Keepsake card">
                            <h2 className="bgc-heading m-0 text-[1.75rem] font-bold">A keepsake for {name}</h2>
                            <p className="bgc-muted m-0 mx-auto mt-2 max-w-sm text-[15px]">
                                A film-style image of this moment. Save it as a wallpaper, or send it back with a thank-you.
                            </p>
                            <div className="mt-6">
                                <KeepsakeCard
                                    to={activePage.recipientName || 'You'}
                                    from={activePage.senderName || 'Someone who loves you'}
                                    photoUrl={firstPhoto}
                                    dedication={activePage.message || ''}
                                    occasionLabel={copy.keepsakeLabel}
                                    theme={getLook(activePage.theme).keepsake}
                                    unlocked
                                />
                            </div>
                        </section>
                    ) : null}

                    <div className="bgc-reveal mx-auto mt-16 w-full max-w-xl">
                        <HeartsBurst count={heartCount} onLove={() => { moment('love'); sendLove(); }} note={lovesNote} />
                    </div>

                    {showProofBanner && !rehearsing ? (
                        <ProofBanner
                            plan={plan}
                            page={realPage}
                            name={name}
                            heartCount={heartCount}
                            candleProof={candleProof}
                            onDismiss={dismissProof}
                            onOpen={openProofUpsell}
                            onShown={onProofShown}
                        />
                    ) : null}

                    {ownerChrome ? (
                        <div className="mx-auto mt-10 w-full max-w-xl">
                            <DeliveryScheduler
                                pageId={pageId}
                                entitled={!!realEnt.scheduledDelivery}
                                isVip={!!realEnt.scheduledDelivery}
                                plan={plan}
                                birthdayDate={realPage.birthdayDate || null}
                                autoOpen={flags.schedule}
                            />
                        </div>
                    ) : null}

                    {rehearsing ? (
                        // The end of the dress rehearsal. No share row here: the
                        // preview writes nothing, sharing is for the real card.
                        <RehearsalEndCard
                            name={name}
                            plan={rehearsal.plan}
                            currentPlan={plan}
                            birthdayDate={realPage.birthdayDate || null}
                            saved={activePage.saved}
                            onSwitchOn={switchOnFromRehearsal}
                            onSetup={openPremiereSheet}
                            onExit={endRehearsal}
                            onShown={onRehearsalEnd}
                        />
                    ) : (
                        /* No scroll reveal on the last block: at the very bottom of a short
                           page the view() range never completes, which left it at ~94%. */
                        <div className="mx-auto mt-16 w-full max-w-xl">{footer}</div>
                    )}
                </div>
            ) : null}

            {ownerChrome && !trayOpen ? (
                <OwnerDock
                    page={realPage}
                    plan={plan}
                    owner={ownerData?.owner || null}
                    onCustomize={openCustomizer}
                    onPremiereSettings={openPremiereSheet}
                    onRehearse={startRehearsal}
                    onTryOn={openTray}
                    onRecord={startRecording}
                    onHeight={setDockH}
                />
            ) : null}

            {ownerChrome && trayMounted && trayOpen ? (
                <TryOnSheet
                    name={name}
                    shownTheme={realPage.theme}
                    shownMusic={realPage.music}
                    trial={trial}
                    onTry={tryOn}
                    onReset={resetTrial}
                    onKeep={keepTrial}
                    onClose={closeTray}
                    busy={trialBusy}
                    onHeight={setDockH}
                    pageId={pageId}
                    plan={plan}
                    shownEdition={realPage.originalEdition || 'classic'}
                    places={ownerPlaces}
                    onOpeningSaved={applySavedOpening}
                    occasion={realPage.occasion}
                />
            ) : null}

            {/* The count before "Record the opening" plays: 3, 2, 1 over the closed card. */}
            {recording && recording.n > 0 ? (
                <div className="fixed inset-0 z-[95] grid place-items-center bg-black/45 px-6 text-center" role="status" aria-live="assertive">
                    <div>
                        <p className="m-0 text-[7rem] font-bold leading-none text-white" aria-hidden="true">{recording.n}</p>
                        <p className="m-0 mt-3 text-lg font-semibold text-white">Opening in {recording.n}</p>
                        <button type="button" onClick={cancelRecording} className="bgc-btn bgc-btn-ghost mt-6 h-12 px-6 text-sm">Cancel</button>
                    </div>
                </div>
            ) : null}

            {/* Mounted from page load so it catches the synchronous gift-open gesture. */}
            {renderedAudio}
            {socialOn ? (
                <SocialLayer
                    page={activePage}
                    stage={socialStage}
                    recipientView={recipientView}
                    ownerView={ownerView}
                    partyGuest={partyGuest}
                    simulated={simulatedGroup}
                    clockOffset={clockOffset}
                    dockH={dockVar}
                />
            ) : null}

            {/* The celebration sound effects: paid cards only, one per card. */}
            {ent.soundscape ? <CelebrationSounds enabled={!!ent.soundscape} theme={activePage.theme} /> : null}

            {ownerView && customizerMounted ? (
                <VipCustomizerModal
                    isOpen={customizerOpen}
                    onClose={() => setCustomizerOpen(false)}
                    page={realPage}
                    onUpdated={(updated) => setClientVipData((prev) => ({ page: { ...(prev?.page || realPage), ...updated }, photos: prev?.photos || realPhotos }))}
                />
            ) : null}

            {ownerView && premiereMounted ? (
                <PremiereSettingsSheet
                    open={premiereOpen}
                    onClose={() => setPremiereOpen(false)}
                    page={realPage}
                    initial={premiereInitial}
                    onSaved={onPremiereSaved}
                />
            ) : null}

            {vipModalMounted && (ownerView || initialModal) ? (
                <PostCreationModal
                    isOpen={vipModal.open}
                    onClose={handleCloseVipModal}
                    entry={vipModal.entry}
                    initialPlan={vipModal.plan}
                    card={modalCard}
                    query={flags.modalQuery}
                    onRehearse={ownerView && !rehearsing ? rehearseFromSheet : undefined}
                />
            ) : null}
        </div>
    );
}
