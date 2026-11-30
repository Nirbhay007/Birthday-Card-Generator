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

function checkIsOwner(pageId, preview, q = query()) {
    if (typeof window === 'undefined') return false;
    try {
        if (q.has('viewer') || q.get('as') === 'recipient') return false;
        if (preview) return true;
        if (q.has('preview') || q.has('edit') || q.has('customize') || q.has('owner')) return true;
        return !!localStorage.getItem(`bgen_owner_${pageId}`);
    } catch {
        return false;
    }
}

function isCreatedParam(q = query()) {
    return q.has('created') || q.has('new') || q.has('manage');
}

function isResumeParam(q = query()) {
    return !!q.get('resume') && !!q.get('rt');
}

function readFlags(pageId, preview, search) {
    const q = query(search);
    const owner = checkIsOwner(pageId, preview, q);
    let ownerKey = false;
    let proofDismissed = false;
    try {
        ownerKey = !!localStorage.getItem(`bgen_owner_${pageId}`);
        proofDismissed = !!localStorage.getItem(`bgen-proof-dismissed-${pageId}`);
    } catch { }
    return {
        preview: !!preview || isPreviewUrl(q),
        viewer: isViewerParam(q),
        owner,
        ownerKey,
        created: isCreatedParam(q),
        resume: isResumeParam(q),
        vipQuery: q.has('vip'),
        freshQuery: q.has('fresh'),
        customize: q.has('customize'),
        schedule: q.get('schedule') === '1',
        proofDismissed,
    };
}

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

function RevealHeader({ page, paid }) {
    const name = page.recipientName || 'Friend';
    const letters = Array.from(name).slice(0, 40);
    const parts = page.message ? sentences(page.message) : [];
    const lettersEnd = 160 + Math.min(letters.length, 24) * 40;
    const sentenceStart = 360;
    const step = parts.length > 1 ? Math.min(120, 1200 / parts.length) : 0;
    const senderDelay = sentenceStart + Math.min(1200, parts.length * step) + 160;

    return (
        <header className="text-center">
            {paid ? (
                <Crown size={26} strokeWidth={1.75} className="bgc-ink bgc-rise mx-auto mb-2" aria-hidden="true" />
            ) : null}
            <h1 className="bgc-heading bgc-rise m-0 text-[2rem] font-bold leading-tight sm:text-[2.75rem]">Happy Birthday</h1>
            <p className="bgc-name mt-1">
                <span aria-hidden="true">
                    {letters.map((ch, i) => (
                        <span key={`${i}-${ch}`} className="bgc-letter" style={{ '--i': Math.min(i, 24) }}>
                            {ch === ' ' ? ' ' : ch}
                        </span>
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
    const recipientView = !isOwner && !previewMode && !flags.viewer;

    const ent = useMemo(() => ({ ...getEntitlements(activePage), ...(activePage.ent || {}) }), [activePage]);
    const plan = ent.plan || planOf(activePage);
    const paid = !!ent.paid;

    const [stage, setStage] = useState(() => {
        // The owner coming to schedule delivery (PremiereSetup's link,
        // ?schedule=1) goes straight to the scheduler, past the midnight
        // countdown and the gift.
        if (flags.owner && !flags.viewer && flags.schedule) return 'open';
        if (revealPending(page)) return 'countdown';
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

    useEffect(() => {
        ownerViewRef.current = ownerView;
        entRef.current = ent;
    });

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
            try {
                sessionStorage.setItem(`bgen_vip_${pageId}`, '1');
                localStorage.setItem(`bgen_owner_${pageId}`, '1');
                localStorage.removeItem(`bgen_pending_vip_${pageId}`);
            } catch { }
            setIsOwner(true);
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
                    if (fresh.isVip && (flags.vipQuery || pendingJson)) {
                        try {
                            sessionStorage.setItem(`bgen_vip_${pageId}`, '1');
                            localStorage.setItem(`bgen_owner_${pageId}`, '1');
                            localStorage.removeItem(`bgen_pending_vip_${pageId}`);
                        } catch { }
                        setIsOwner(true);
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
                                        try {
                                            sessionStorage.setItem(`bgen_vip_${pageId}`, '1');
                                            localStorage.setItem(`bgen_owner_${pageId}`, '1');
                                            localStorage.removeItem(`bgen_pending_vip_${pageId}`);
                                        } catch { }
                                        setIsOwner(true);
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
        if (stage === 'countdown' || viewPostedRef.current) return;
        if (!recipientView || checkIsOwner(pageId, preview)) return;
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
    }, [stage, recipientView, pageId, preview]);

    useEffect(() => {
        if (stage === 'countdown' && recipientView) trackOnce('reveal_gate_view', { path: '/b/[id]#premiere' });
    }, [stage, recipientView]);

    // ── Opening.
    const handleOpenStart = () => {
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

    // Warm the chunks the reveal needs while the recipient looks at the gift.
    useEffect(() => {
        const warm = () => {
            import('@/components/PhotoGallery').catch(() => { });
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

    // ── Sealed Premiere card: the server kept the message, photos, voice note
    // and secret gift back until midnight (buildClientPage `sealed`). Once
    // the countdown is over (or the cached page was rendered before midnight
    // and is opened after it), fetch them. The server answers by ITS clock,
    // so a phone whose clock runs fast keeps asking until midnight arrives.
    const unsealTries = useRef(0);
    useEffect(() => {
        if (!activePage.sealed || stage === 'countdown') return undefined;
        let alive = true;
        let timer = 0;
        const token = ownerView ? readToken(pageId) : '';
        const again = () => {
            unsealTries.current += 1;
            if (unsealTries.current > 60) return;
            timer = window.setTimeout(attempt, Math.min(15000, 1000 + unsealTries.current * 1000));
        };
        function attempt() {
            fetchCard(pageId, token)
                .then((data) => {
                    if (!alive) return;
                    if (data?.success && data.page && !data.page.sealed) {
                        setClientVipData({ page: data.page, photos: data.photos || [] });
                        return;
                    }
                    again();
                })
                .catch(() => { if (alive) again(); });
        }
        attempt();
        return () => {
            alive = false;
            window.clearTimeout(timer);
        };
    }, [activePage.sealed, stage, pageId, ownerView]);

    // ── Candles: the recipient's "aha".
    const handleCandleBlown = () => {
        setCandleDone(true);
        const counted = recipientView && !flags.created && !checkIsOwner(pageId, preview);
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

    // ── Love: every tap animates; only the recipient's first tap per session counts.
    const sendLove = () => {
        if (!recipientView || checkIsOwner(pageId, preview)) return;
        try {
            const key = `bgen-loved-${pageId}`;
            if (sessionStorage.getItem(key)) return;
            sessionStorage.setItem(key, '1');
        } catch {
            return;
        }
        fetch(`/api/birthday/${pageId}/react`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'love' }),
        })
            .then((r) => r.json())
            .then((d) => { if (d.success && typeof d.loves === 'number') setHeartCount(d.loves); else setHeartCount((c) => c + 1); })
            .catch(() => setHeartCount((c) => c + 1));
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
    const hasTopBand = previewMode || (ownerView && showCreatorNotice);
    const firstPhoto = photoUrl(activePhotos[0]) || null;
    const secretText = activePage.secretGift;
    const planName = PLANS?.[plan]?.name || 'VIP';

    const lovesNote = ownerView
        ? `Only ${name}'s own taps add to the public count.`
        : flags.viewer || previewMode
            ? 'Reactions are paused in this preview.'
            : `Tap to shower ${name} with love`;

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
                                <button type="button" onClick={handleCopyLink} className="bgc-btn bgc-btn-accent h-11 px-4 text-sm">
                                    {copiedNotice ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={16} strokeWidth={1.75} aria-hidden="true" />}
                                    <span>{copiedNotice ? 'Link Copied!' : `Copy Link for ${name}`}</span>
                                </button>
                                {plan === 'free' ? (
                                    <button type="button" onClick={() => openUpgrade('vip', 'notice')} className="bgc-btn bgc-btn-gold h-11 px-4 text-sm">
                                        <Crown size={16} strokeWidth={1.75} aria-hidden="true" />
                                        <span>Upgrade to VIP · <Price tier="card_vip" /></span>
                                    </button>
                                ) : null}
                            </div>
                        </section>
                    ) : null}
                </div>
            ) : null}

            {stage === 'countdown' ? (
                <RevealCountdown
                    page={activePage}
                    revealAt={activePage.revealAt || page.revealAt}
                    isOwner={ownerView}
                    onDone={handleCountdownDone}
                    onSkip={() => setStage('gate')}
                />
            ) : null}

            {stage === 'gate' ? (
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
                        <RevealHeader page={activePage} paid={paid} />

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
