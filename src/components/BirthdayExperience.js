'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Crown, Eye, Copy, Check, X, Flame } from 'lucide-react';
import CelebrationBackground from '@/components/CelebrationBackground';
import CandleBlower from '@/components/CandleBlower';
import AudioPlayer from '@/components/AudioPlayer';
import GiftGate from '@/components/card/GiftGate';
import RevealCountdown from '@/components/card/RevealCountdown';
import HeartsBurst from '@/components/card/HeartsBurst';
import ReplyCard, { trackOnce } from '@/components/card/ReplyCard';
import OwnerDock, { DOCK_HEIGHT, openUpgrade, recommendFor } from '@/components/card/OwnerDock';
import OpenReceipt from '@/components/card/OpenReceipt';
import { Price } from '@/components/ui/Price';
import { toast } from '@/components/ui/toast';
import { trackShare } from '@/lib/shareTracking';
import { track } from '@/lib/track';
import { getEntitlements } from '@/lib/entitlements';
import { PLAN_RANK, PLAN_TO_TIER, PLANS } from '@/lib/pricing';

// Heavy or conditional pieces load on demand (client-only page section).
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

const KEEPSAKE_PALETTE = {
    royal: 'gold',
    neon: 'cyan',
    midnight: 'cyan',
    sunset: 'sunset',
    princess: 'rose',
    unicorn: 'rose',
    aurora: 'aurora',
    holo: 'cyan',
    retro: 'sunset',
};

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
        vipQuery: q.has('vip'),
        freshQuery: q.has('fresh'),
        customize: q.has('customize'),
        schedule: q.get('schedule') === '1',
        proofDismissed,
    };
}

// One-shot flags, consumed into `flags` on the first render. They are
// dropped from the address bar after mount so a copied or shared link never
// carries them. (created / uploadWarning / resume / rt stay: the post-create
// sheet reads them and removes them itself when it closes.)
const ONE_SHOT_PARAMS = ['vip', 'fresh', 'customize', 'schedule', 'edit', 'owner'];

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

/**
 * Split a message into sentences, keeping every character (e2e reads the
 * whole text). Line breaks the sender typed are kept (rendered pre-line),
 * with runs of blank lines capped at one.
 */
function sentences(text) {
    const clean = String(text || '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const parts = clean.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*)?\s*/g);
    return parts && parts.length ? parts : [clean];
}

/**
 * The name, letter by letter, grouped into words: each word is one
 * inline-block, so a line only breaks between words (a word wraps inside
 * itself only when it alone is wider than the screen). A hyphen ends a word
 * too (it stays on the first half), so 'Anne-Marie' may break after it.
 * --name-chars (the longest word) scales the font down so long names stay whole.
 */
function nameWords(name) {
    const words = [];
    let current = null;
    let spaced = false;
    Array.from(name).slice(0, 40).forEach((ch, i) => {
        if (/\s/.test(ch)) {
            current = null;
            spaced = true;
            return;
        }
        if (!current) {
            current = { letters: [], spaceBefore: spaced && words.length > 0 };
            words.push(current);
            spaced = false;
        }
        current.letters.push({ ch, i });
        if (ch === '-' || ch === '\u2010') current = null;
    });
    return words;
}

function RevealHeader({ page, paid, headingRef }) {
    const name = page.recipientName || 'Friend';
    const words = nameWords(name);
    const letterCount = words.reduce((n, w) => n + w.letters.length, 0);
    const longest = Math.max(1, ...words.map((w) => w.letters.length));
    const parts = page.message ? sentences(page.message) : [];
    const lettersEnd = 160 + Math.min(letterCount, 24) * 40;
    const sentenceStart = 360;
    const step = parts.length > 1 ? Math.min(120, 1200 / parts.length) : 0;
    const senderDelay = sentenceStart + Math.min(1200, parts.length * step) + 160;

    return (
        <header className="text-center">
            {paid ? (
                <Crown size={26} strokeWidth={1.75} className="bgc-ink bgc-rise mx-auto mb-2" aria-hidden="true" />
            ) : null}
            {/* Focus lands here when the gift opens (tabIndex -1), so keyboard
                and screen-reader users continue from the reveal. */}
            <h1 ref={headingRef} tabIndex={-1} className="bgc-heading bgc-rise m-0 text-[2rem] font-bold leading-tight focus:outline-none sm:text-[2.75rem]">Happy Birthday</h1>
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
                <div className="bgc-panel bgc-rise mx-auto mt-7 max-w-xl rounded-[28px] px-5 py-6 text-left sm:px-8 sm:text-center" style={{ '--d': `${Math.min(lettersEnd, 520)}ms` }}>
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
 * BirthdayExperience({ page, photos, shareSlot, audioSlot, preview })
 *
 * The recipient's card, from gift to footer, plus every owner-only surface.
 * Order after the reveal: header → voice note → cake → (after the candles)
 * secret gift, film, reply → photos → group wishes → keepsake → hearts →
 * owner proof / delivery → footer. Recipients never see a price, a lock or
 * an upgrade prompt.
 */
export default function BirthdayExperience({ page, photos, shareSlot, audioSlot, preview = false }) {
    const [clientVipData, setClientVipData] = useState(null);
    const activePage = clientVipData?.page || page;
    const activePhotos = useMemo(() => clientVipData?.photos || photos || [], [clientVipData, photos]);
    const pageId = activePage.id || page.id;

    const searchParams = useSearchParams();
    const [flags] = useState(() => readFlags(page.id, preview, searchParams?.toString()));
    const [isOwner, setIsOwner] = useState(flags.owner);
    const ownerView = isOwner && !flags.viewer;
    const previewMode = flags.preview;
    // A buyer who opened their receipt on another device sees the card as
    // the recipient would, but nothing they do is counted.
    const ownerHint = flags.ownerHint && !isOwner;
    const recipientView = !isOwner && !previewMode && !flags.viewer && !ownerHint;

    const ent = useMemo(() => ({ ...getEntitlements(activePage), ...(activePage.ent || {}) }), [activePage]);
    const plan = ent.plan || planOf(activePage);
    const paid = !!ent.paid;

    // Sealed for this viewer: everyone but the owner (an owner previewing as
    // them included) waits for the server to hand over the unsealed card.
    // The tappable gift never shows before that.
    const sealedWait = !!activePage.sealed && !ownerView;
    // Server clock minus this phone's clock (from the Date header of the
    // unseal fetches), so a phone running fast or slow counts down to the
    // real midnight.
    const [clockOffset, setClockOffset] = useState(0);

    const [stage, setStage] = useState(() => {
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
    const [candleDone, setCandleDone] = useState(false);
    const [heartCount, setHeartCount] = useState(page.loves || 0);
    const [ownerData, setOwnerData] = useState(null);
    const [ownerLoading, setOwnerLoading] = useState(flags.owner && !flags.viewer);
    const [showCreatorNotice, setShowCreatorNotice] = useState(true);
    const [copiedNotice, setCopiedNotice] = useState(false);
    const [proofDismissed, setProofDismissed] = useState(flags.proofDismissed);
    const [voiceAudio, setVoiceAudio] = useState(null);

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
    const entRef = useRef(ent);
    const blowTrackedRef = useRef(false);
    const candlePostedRef = useRef(false);
    const viewPostedRef = useRef(false);
    const proofShownRef = useRef(false);
    const voiceRef = useRef(null);
    const voiceTimer = useRef(0);
    const customizeFlagRef = useRef(flags.customize);
    const copiedTimer = useRef(0);
    const headingRef = useRef(null);
    const focusHeadingRef = useRef(false);

    useEffect(() => {
        ownerViewRef.current = ownerView;
        entRef.current = ent;
    });

    // Drop the one-shot flags from the address bar (they are in `flags`).
    useEffect(() => {
        try {
            const url = new URL(window.location.href);
            let changed = false;
            ONE_SHOT_PARAMS.forEach((key) => {
                if (url.searchParams.has(key)) {
                    url.searchParams.delete(key);
                    changed = true;
                }
            });
            if (changed) window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
        } catch { }
    }, []);

    // Live theme synchronization to <main data-theme="...">
    useEffect(() => {
        if (!activePage?.theme) return;
        try {
            document.querySelector('main[data-theme]')?.setAttribute('data-theme', activePage.theme);
        } catch { }
    }, [activePage?.theme]);

    // ── Upgrade hot-swap: optimistic first, then the real data.
    useEffect(() => {
        const onActivated = (e) => {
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
                return {
                    page: {
                        ...base,
                        plan: planToUse,
                        isVip: true,
                        isVipPro: true,
                        isGroup: base.isGroup || planToUse === 'group',
                        theme: base.originalTheme || base.theme || 'royal',
                        music: e?.detail?.track || base.originalMusic || base.music || 'classic',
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
    }, [pageId, page, photos]);

    // ── Owner / upgrade-return refresh. Recipients make NO extra DB fetch:
    // only owners, ?vip / ?fresh returns and a pending order trigger it.
    useEffect(() => {
        let pendingJson = null;
        let vipSession = false;
        try {
            pendingJson = localStorage.getItem(`bgen_pending_vip_${pageId}`);
            vipSession = !!sessionStorage.getItem(`bgen_vip_${pageId}`);
        } catch { }
        const shouldFetch = (flags.owner && !flags.viewer) || flags.vipQuery || flags.freshQuery || !!pendingJson || (vipSession && flags.ownerKey);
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
                        || fresh.voiceUrl !== page.voiceUrl || fresh.revealAt !== page.revealAt || fresh.secretGift !== page.secretGift));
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
    }, [pageId, flags, page, photos]);

    // A friendly nudge after an upgrade return (?vip=1).
    const vipToastRef = useRef(false);
    useEffect(() => {
        if (!flags.vipQuery || !paid || !ownerView || vipToastRef.current) return;
        vipToastRef.current = true;
        const name = PLANS?.[plan]?.name || 'VIP';
        toast({
            title: `${name} is on`,
            description: ent.customize ? 'Same link, now upgraded. Tap Customize to change the look or song.' : 'Same link, now upgraded.',
            tone: 'success',
        });
    }, [flags.vipQuery, paid, ownerView, plan, ent.customize]);

    // ── Owner surfaces: upgrade sheet, customizer, Premiere settings.
    const openVipModal = useCallback((detail = {}) => {
        track('upgrade_cta_click', { path: `/b/[id]${detail.plan ? `#${detail.plan}` : ''}` });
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
        const onPopState = () => {
            const q = query();
            const createdHere = (q.has('created') || q.has('new') || q.has('manage')) && flags.ownerKey;
            if (createdHere || (q.get('resume') && q.get('rt'))) {
                setVipModalMounted(true);
                setVipModal((m) => ({ ...m, open: true }));
            } else {
                setVipModal((m) => ({ ...m, open: false }));
            }
        };
        window.addEventListener('vip:open', onOpenVip);
        window.addEventListener('vip:customize', onCustomize);
        window.addEventListener('popstate', onPopState);
        return () => {
            window.removeEventListener('vip:open', onOpenVip);
            window.removeEventListener('vip:customize', onCustomize);
            window.removeEventListener('popstate', onPopState);
        };
    }, [openVipModal, openCustomizer, flags.ownerKey]);

    // ?customize=1 opens the customizer for paid owners (once the plan is known).
    useEffect(() => {
        if (!customizeFlagRef.current || !ownerView || !ent.customize) return undefined;
        // The flag is consumed inside the frame callback, so a StrictMode
        // re-run of this effect (cleanup + run) still opens it once.
        const raf = window.requestAnimationFrame(() => {
            if (!customizeFlagRef.current) return;
            customizeFlagRef.current = false;
            openCustomizer();
        });
        return () => window.cancelAnimationFrame(raf);
    }, [ownerView, ent.customize, openCustomizer]);

    const handleCloseVipModal = () => {
        setVipModal((m) => ({ ...m, open: false }));
        try {
            const q = query();
            if (q.has('created') || q.has('new') || q.has('manage') || q.has('resume') || q.has('rt') || q.has('uploadWarning')) {
                ['created', 'new', 'manage', 'resume', 'rt', 'uploadWarning'].forEach((key) => q.delete(key));
                const search = q.toString();
                window.history.pushState({}, '', `/b/${pageId}${search ? `?${search}` : ''}`);
            }
        } catch { }
    };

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
        if (stage === 'countdown' || activePage.sealed || viewPostedRef.current) return;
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
    }, [stage, recipientView, pageId, activePage.sealed]);

    useEffect(() => {
        if (stage === 'countdown' && recipientView) trackOnce('reveal_gate_view', { path: '/b/[id]#premiere' });
    }, [stage, recipientView]);

    // ── Opening.
    const handleOpenStart = () => {
        focusHeadingRef.current = true;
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
        };
        if (typeof window.requestIdleCallback === 'function') {
            const id = window.requestIdleCallback(warm, { timeout: 2500 });
            return () => window.cancelIdleCallback?.(id);
        }
        const t = window.setTimeout(warm, 1200);
        return () => window.clearTimeout(t);
    }, [activePage.voiceUrl]);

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
    const sealedRevealAt = activePage.revealAt || page.revealAt || null;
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
        // for a card the recipient has not seen yet.
        const counted = recipientView && !flags.created && !activePage.sealed && !checkIsOwner(pageId);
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
    const sendLove = () => {
        if (!recipientView || checkIsOwner(pageId)) return;
        try {
            const key = `bgen-loved-${pageId}`;
            if (sessionStorage.getItem(key) || localStorage.getItem(key)) return;
            sessionStorage.setItem(key, '1');
            localStorage.setItem(key, '1');
        } catch {
            return;
        }
        fetch(`/api/birthday/${pageId}/react`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'love' }),
        })
            .then((r) => r.json())
            // Only a counted love carries the new total. A duplicate (this
            // browser was already counted) or a failure leaves the number
            // as it is rather than showing a +1 that never happened.
            .then((d) => { if (d?.success && typeof d.loves === 'number') setHeartCount(d.loves); })
            .catch(() => { });
    };

    // ── Proof moment (owner only): real love from the recipient.
    const candleProof = ownerData?.owner?.candleBlownAt || null;
    const proofPlan = plan === 'free' ? recommendFor(activePage, 'free') || 'vip' : plan === 'vip' ? 'premiere' : null;
    const showProofBanner = ownerView && !!proofPlan && heartCount > 0 && !proofDismissed && stage === 'open';

    useEffect(() => {
        if (!showProofBanner || proofShownRef.current) return;
        proofShownRef.current = true;
        // Once per session; keeps the real /b/<id> path (the tests assert it).
        trackOnce('proof_upsell_shown');
    }, [showProofBanner]);

    const dismissProof = () => {
        setProofDismissed(true);
        try { localStorage.setItem(`bgen-proof-dismissed-${pageId}`, '1'); } catch { }
    };

    const openProofUpsell = () => {
        track('proof_upsell_click', { path: '/b/[id]' });
        openVipModal({ plan: proofPlan, source: 'proof' });
    };

    // ── Premiere settings save → reflect on the card without a reload.
    const onPremiereSaved = useCallback(({ field, value } = {}) => {
        if (!['voiceUrl', 'revealAt', 'secretGift'].includes(field)) return;
        setClientVipData((prev) => {
            const base = prev?.page || page;
            const saved = { ...(base.saved || {}) };
            if (field === 'voiceUrl') saved.voice = !!value;
            if (field === 'revealAt') saved.reveal = !!value;
            if (field === 'secretGift') saved.secretGift = !!value;
            return { page: { ...base, [field]: value || null, saved }, photos: prev?.photos || photos };
        });
        setOwnerData((d) => ({ owner: { ...(d?.owner || {}), [field]: value || null } }));
        // Turning the midnight lock off while its countdown is showing drops
        // straight to the gift (the countdown would otherwise fall back to the
        // server's old revealAt).
        if (field === 'revealAt' && !value) setStage((s) => (s === 'countdown' ? 'gate' : s));
    }, [page, photos]);

    const premiereInitial = useMemo(() => ({
        voiceUrl: ownerData?.owner?.voiceUrl ?? activePage.voiceUrl ?? null,
        revealAt: ownerData?.owner?.revealAt ?? activePage.revealAt ?? null,
        secretGift: ownerData?.owner?.secretGift ?? activePage.secretGift ?? null,
    }), [ownerData, activePage]);

    const modalCard = useMemo(() => ({
        ...activePage,
        photos: activePhotos.map(photoUrl).filter(Boolean),
        photosCount: activePage.photosCount ?? activePhotos.length,
        lockedPhotosCount: activePage.lockedPhotosCount || 0,
        saved: activePage.saved || {
            voice: !!premiereInitial.voiceUrl,
            reveal: !!premiereInitial.revealAt,
            secretGift: !!premiereInitial.secretGift,
        },
    }), [activePage, activePhotos, premiereInitial]);

    // Audio keeps one instance across a hot-swap: clone the server slot with
    // the live track instead of replacing it.
    let renderedAudio = null;
    if (React.isValidElement(audioSlot)) {
        renderedAudio = React.cloneElement(audioSlot, { track: activePage.music || 'classic', placement: 'top-right' });
    } else if (activePage.music && activePage.music !== 'off') {
        renderedAudio = <AudioPlayer track={activePage.music} placement="top-right" />;
    }

    const footer = React.isValidElement(shareSlot) ? React.cloneElement(shareSlot, { page: activePage, ent }) : shareSlot;

    const name = activePage.recipientName || 'Friend';
    const hasTopBand = previewMode || (ownerView && showCreatorNotice) || ownerHint;
    const firstPhoto = photoUrl(activePhotos[0]) || null;
    const secretText = activePage.secretGift;
    const planName = PLANS?.[plan]?.name || 'VIP';

    // The visitor is usually the birthday person sending love back to the
    // sender; on a group card it is just as often someone who signed it.
    const sender = (activePage.senderName || '').trim();
    const lovesNote = ownerView || ownerHint
        ? 'Your own taps never count. Only their love adds up here.'
        : flags.viewer || previewMode
            ? 'Reactions are paused in this preview.'
            : activePage.isGroup
                ? 'Tap to send love. Everyone who opens this card sees the count.'
                : sender
                    ? `Tap to send ${sender} some love back.`
                    : 'Tap to send some love back.';

    return (
        <div className="relative" style={{ '--dock-h': ownerView ? `${DOCK_HEIGHT}px` : '0px' }}>
            {paid ? (
                <Ambience theme={activePage.theme} />
            ) : (
                <CelebrationBackground theme={activePage.theme} phase={stage === 'open' ? 'open' : 'gate'} />
            )}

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

                    {ownerView && showCreatorNotice ? (
                        <section role="region" aria-label="Creator view notice" className="bgc-solid rounded-[20px] px-4 py-3.5 shadow-lift">
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0 flex-1">
                                    <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
                                        {paid ? (
                                            <Crown size={16} strokeWidth={1.75} style={{ color: '#C8962B' }} aria-hidden="true" />
                                        ) : (
                                            <Eye size={16} strokeWidth={1.75} className="bgc-ink" aria-hidden="true" />
                                        )}
                                        <span>{paid ? `${planName} Creator Mode` : 'Creator Mode'}</span>
                                    </p>
                                    <p className="bgc-muted m-0 mt-0.5 text-sm">Only you see this. {name} gets a clean surprise.</p>
                                    <div className="mt-2.5">
                                        <OpenReceipt
                                            openReceipt={!!ent.openReceipt}
                                            group={!!ent.groupWall || !!activePage.isGroup}
                                            owner={ownerData?.owner || null}
                                            viewCount={activePage.viewCount || 0}
                                            loading={ownerLoading}
                                        />
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setShowCreatorNotice(false)}
                                    className="bgc-focus bgc-muted -mr-2 -mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full"
                                    aria-label="Dismiss creator view notice"
                                >
                                    <X size={18} strokeWidth={1.75} aria-hidden="true" />
                                </button>
                            </div>
                            <div className="mt-3 grid grid-cols-1 gap-2 min-[420px]:flex min-[420px]:flex-wrap">
                                <button type="button" onClick={handleCopyLink} className="bgc-btn bgc-btn-accent h-11 min-w-0 max-w-full px-4 text-sm">
                                    {copiedNotice ? <Check size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /> : <Copy size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
                                    <span className="min-w-0 truncate">{copiedNotice ? 'Link Copied!' : `Copy Link for ${name}`}</span>
                                </button>
                                {plan === 'free' ? (
                                    // Outline, not a gold fill: the dock carries the one
                                    // filled upgrade button on screen.
                                    <button type="button" onClick={() => openUpgrade('vip', 'notice')} className="bgc-btn bgc-btn-ghost h-11 px-4 text-sm" style={{ borderColor: '#C8962B' }}>
                                        <Crown size={16} strokeWidth={1.75} style={{ color: '#C8962B' }} aria-hidden="true" />
                                        <span>Upgrade to VIP · <Price tier="card_vip" /></span>
                                    </button>
                                ) : null}
                            </div>
                        </section>
                    ) : null}
                </div>
            ) : null}

            {stage === 'countdown' || (stage === 'gate' && sealedWait) ? (
                <RevealCountdown
                    page={activePage}
                    revealAt={activePage.revealAt || page.revealAt}
                    isOwner={ownerView}
                    ready={!sealedWait}
                    clockOffset={ownerView ? 0 : clockOffset}
                    onDone={handleCountdownDone}
                    onSkip={() => setStage('gate')}
                />
            ) : null}

            {stage === 'gate' && !sealedWait ? (
                <GiftGate page={activePage} isOwner={hasTopBand || ownerView} onOpenStart={handleOpenStart} onOpened={handleOpened} />
            ) : null}

            {stage === 'open' ? (
                <div
                    className="relative z-10 mx-auto w-full px-4"
                    style={{
                        paddingTop: hasTopBand ? 40 : 'max(72px, calc(env(safe-area-inset-top) + 56px))',
                        paddingBottom: `calc(var(--dock-h, 0px) + env(safe-area-inset-bottom) + 24px)`,
                    }}
                >
                    <div className="mx-auto w-full max-w-xl">
                        <RevealHeader page={activePage} paid={paid} headingRef={headingRef} />

                        {activePage.voiceUrl && ent.voiceNote !== false ? (
                            <div className="bgc-rise mt-8" style={{ '--d': '700ms' }}>
                                <VoiceNotePlayer url={activePage.voiceUrl} sender={activePage.senderName} audio={voiceAudio} quiet={!recipientView} />
                            </div>
                        ) : null}

                        <div className="theme-card bgc-rise mt-8 rounded-[28px] px-4 pb-4 pt-6 sm:px-8 sm:pt-8" style={{ '--d': '520ms' }}>
                            <CandleBlower age={activePage.age} recipientName={activePage.recipientName} onBlow={handleCandleBlown} sticky />
                        </div>

                        {candleDone && ent.secretGift && secretText ? (
                            <div className="mt-14">
                                <SecretGift text={secretText} sender={activePage.senderName} quiet={!recipientView} />
                            </div>
                        ) : null}

                        {candleDone && ent.film ? (
                            <div className="mt-10">
                                <FilmLauncher page={activePage} photoUrl={firstPhoto} quiet={!recipientView} />
                            </div>
                        ) : null}

                        {candleDone && !ownerView ? (
                            <div className="mt-12">
                                <ReplyCard page={activePage} quiet={!recipientView} noPromo={!!ent.noPromo} />
                            </div>
                        ) : null}
                    </div>

                    {activePhotos.length > 0 || (ownerView && !paid && activePage.lockedPhotosCount > 0) ? (
                        <section className="bgc-reveal mx-auto mt-16 w-full max-w-3xl" aria-label="Photo Memories">
                            <h2 className="bgc-heading m-0 mb-6 text-center text-[1.75rem] font-bold">Cherished memories</h2>
                            <PhotoGallery
                                photos={activePhotos}
                                lockedCount={paid ? 0 : (activePage.lockedPhotosCount || 0)}
                                isOwner={ownerView}
                                isVip={paid}
                            />
                        </section>
                    ) : null}

                    {activePage.isGroup ? (
                        <div className="mx-auto mt-16 w-full max-w-2xl">
                            <GroupWishes
                                pageId={pageId}
                                recipientName={activePage.recipientName}
                                isOwner={ownerView}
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
                                    occasionLabel="A Birthday Surprise"
                                    theme={KEEPSAKE_PALETTE[activePage.theme] || 'gold'}
                                    unlocked
                                />
                            </div>
                        </section>
                    ) : null}

                    <div className="bgc-reveal mx-auto mt-16 w-full max-w-xl">
                        <HeartsBurst count={heartCount} onLove={sendLove} note={lovesNote} />
                    </div>

                    {showProofBanner ? (
                        <section
                            aria-label={plan === 'free' ? 'VIP upgrade suggestion' : 'Premiere upgrade suggestion'}
                            className="bgc-solid relative mx-auto mt-10 w-full max-w-xl rounded-3xl p-5 text-left shadow-lift"
                            style={{ borderColor: 'rgba(242, 193, 78, 0.6)' }}
                        >
                            <button
                                type="button"
                                onClick={dismissProof}
                                aria-label="Dismiss upgrade suggestion"
                                className="bgc-focus bgc-muted absolute right-2 top-2 grid h-11 w-11 place-items-center rounded-full"
                            >
                                <X size={18} strokeWidth={1.75} aria-hidden="true" />
                            </button>
                            <p className="m-0 pr-10 text-base font-semibold leading-snug">
                                {heartCount} {heartCount === 1 ? 'person has' : 'people have'} sent love to {name}&apos;s card
                            </p>
                            {candleProof ? (
                                <p className="m-0 mt-1.5 flex items-center gap-1.5 text-sm font-semibold">
                                    <Flame size={16} strokeWidth={1.75} style={{ color: '#C8962B' }} aria-hidden="true" />
                                    {name} blew out the candles
                                </p>
                            ) : null}
                            <p className="bgc-muted m-0 mt-2 text-[15px] leading-relaxed">
                                {proofPlan === 'premiere'
                                    ? 'That is the moment worth keeping. Premiere adds your voice, a birthday film and a midnight reveal, on this same link.'
                                    : 'That is the moment worth keeping. VIP adds every look and song, all photos and a keepsake they can save.'}
                            </p>
                            <button type="button" onClick={openProofUpsell} className="bgc-btn bgc-btn-gold mt-4 h-12 px-5 text-[15px]">
                                <Crown size={18} strokeWidth={1.75} aria-hidden="true" />
                                <span>
                                    Make it unforgettable · {plan === 'free' ? '' : '+'}
                                    <Price tier={PLAN_TO_TIER[proofPlan]} upgradeFrom={plan === 'free' ? undefined : plan} />
                                </span>
                            </button>
                        </section>
                    ) : null}

                    {ownerView ? (
                        <div className="mx-auto mt-10 w-full max-w-xl">
                            <DeliveryScheduler
                                pageId={pageId}
                                entitled={!!ent.scheduledDelivery}
                                isVip={!!ent.scheduledDelivery}
                                plan={plan}
                                birthdayDate={activePage.birthdayDate || null}
                                autoOpen={flags.schedule}
                            />
                        </div>
                    ) : null}

                    {/* No scroll reveal on the last block: at the very bottom of a short
                        page the view() range never completes, which left it at ~94%. */}
                    <div className="mx-auto mt-16 w-full max-w-xl">{footer}</div>
                </div>
            ) : null}

            {ownerView ? (
                <OwnerDock
                    page={activePage}
                    plan={plan}
                    onCustomize={openCustomizer}
                    onPremiereSettings={() => { setPremiereMounted(true); setPremiereOpen(true); }}
                />
            ) : null}

            {/* Mounted from page load so it catches the synchronous gift-open gesture. */}
            {renderedAudio}

            {ownerView && customizerMounted ? (
                <VipCustomizerModal
                    isOpen={customizerOpen}
                    onClose={() => setCustomizerOpen(false)}
                    page={activePage}
                    onUpdated={(updated) => setClientVipData((prev) => ({ page: { ...(prev?.page || activePage), ...updated }, photos: prev?.photos || activePhotos }))}
                />
            ) : null}

            {ownerView && premiereMounted ? (
                <PremiereSettingsSheet
                    open={premiereOpen}
                    onClose={() => setPremiereOpen(false)}
                    page={activePage}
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
                />
            ) : null}
        </div>
    );
}
