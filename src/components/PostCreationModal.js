'use client';

/* eslint-disable @next/next/no-img-element -- the sealed polaroid shows the card's own photo URL as-is */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import dynamic from 'next/dynamic';
import { MotionConfig, motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, CalendarDays, Crown, PlayCircle, Sparkles } from 'lucide-react';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { Price } from '@/components/ui/Price';
import CardPreview from '@/components/card-preview/CardPreview';
import { getPlan, EDITION_PLAN, FREE_TRACKS, isFreeLook } from '@/lib/entitlements';
import { PLAN_IDS, PLAN_RANK, PLAN_TO_TIER, PLANS, PREMIERE_ENABLED, TIER_TO_PLAN, TRUST, explainRecommendation, formatMoney, higherPlan, planCopy } from '@/lib/pricing';
import { getPlanIntent } from '@/lib/prefill';
import { loadBuyerContact } from '@/lib/payments';
import { track } from '@/lib/track';
import { getTrackName } from '@/lib/music';
import { DUR, EASE, SPRING, STAGGER, celebrate, haptic } from '@/lib/motion';
import { usePrice } from '@/hooks/usePrice';
import { cn } from '@/lib/utils';
import ShareBlock from './upsell/ShareBlock';
import BeforeAfterCard, { LOOK_NAMES, pickedVipLook } from './upsell/BeforeAfterCard';
import PlanPicker, { CheckoutStatus } from './upsell/PlanPicker';
import ReminderToggle from './upsell/ReminderToggle';
import ActivationCelebration from './upsell/ActivationCelebration';
import { useCardCheckout, fetchOwnerCard, planPath, readEditToken, trackOnce } from './upsell/useCardCheckout';
import { SITE_URL } from '@/lib/site';

const PremiereSetup = dynamic(() => import('./upsell/PremiereSetup'), {
    ssr: false,
    loading: () => (
        <div className="flex min-h-[200px] items-center justify-center rounded-card border border-velvet-line bg-velvet-2">
            <FlameSpinner size={20} tone="gold" label="Loading Premiere setup" />
        </div>
    ),
});

const FALLBACK_ORIGIN = SITE_URL;

/** Full document navigation (never a client transition): the paid card must be a fresh server render. */
function hardNavigate(path) {
    const target = new URL(path, window.location.origin);
    window.location.assign(target.href);
}
const noopSubscribe = () => () => { };
const getOrigin = () => window.location.origin;

/* ── Sheet query: { uploadWarning, resume, rt } ──────────────────────────────
   BirthdayExperience passes it as the `query` prop (and strips the params from
   the address bar); reading window.location stays as the fallback. */

const EMPTY_QUERY = { uploadWarning: 0, resume: '', rt: '' };

function cleanQuery(q) {
    if (!q || typeof q !== 'object') return null;
    const warning = parseInt(String(q.uploadWarning ?? '0'), 10);
    return {
        uploadWarning: Number.isFinite(warning) && warning > 0 ? warning : 0,
        resume: typeof q.resume === 'string' ? q.resume : '',
        rt: typeof q.rt === 'string' ? q.rt : '',
    };
}

function readUrlQuery() {
    try {
        const q = new URLSearchParams(window.location.search);
        return cleanQuery({ uploadWarning: q.get('uploadWarning') || '0', resume: q.get('resume') || '', rt: q.get('rt') || '' }) || EMPTY_QUERY;
    } catch {
        return EMPTY_QUERY;
    }
}

/* ── Card normalisation: every new field is optional (WP6 may lag) ───────── */

function photoUrl(p) {
    if (!p) return '';
    if (typeof p === 'string') return p;
    return p.url || p.src || '';
}

function normalizeCard(card) {
    if (!card || !card.id) return null;
    const plan = PLAN_IDS.includes(card.plan) && card.plan !== 'free' ? card.plan : getPlan(card);
    const photos = (Array.isArray(card.photos) ? card.photos : []).map(photoUrl).filter(Boolean);
    const photosCount = Number(card.photosCount) || photos.length;
    const locked = Number(card.lockedPhotosCount);
    return {
        id: String(card.id),
        recipientName: String(card.recipientName || '').trim() || 'them',
        senderName: String(card.senderName || '').trim(),
        message: String(card.message || ''),
        age: card.age || null,
        relationship: String(card.relationship || '').trim(),
        birthdayDate: card.birthdayDate ? String(card.birthdayDate).slice(0, 10) : null,
        theme: card.theme || 'fun',
        music: card.music || 'classic',
        // A festival card's own look is free on it (isFreeLook).
        occasion: card.occasion || null,
        originalTheme: card.originalTheme || card.theme || 'fun',
        originalMusic: card.originalMusic || card.music || 'classic',
        plan,
        photos,
        photosCount,
        lockedPhotosCount: Number.isFinite(locked) ? Math.max(0, locked) : (plan === 'free' ? Math.max(0, photosCount - 3) : 0),
        saved: {
            voice: !!card.saved?.voice,
            reveal: !!card.saved?.reveal,
            secretGift: !!card.saved?.secretGift,
            // 'vip' | 'premiere' when the saved opening needs that plan (feeds the recommendation).
            editionPlan: card.saved?.editionPlan === 'vip' || card.saved?.editionPlan === 'premiere' ? card.saved.editionPlan : null,
        },
    };
}

/** A look that is a VIP pick on this card: not free, and not the card's own festival look. */
function vipLookOf(card) {
    return isFreeLook(card.originalTheme, card.occasion) ? null : pickedVipLook(card.originalTheme);
}

/* ── Honest, computed-from-the-card copy ─────────────────────────────────── */

function joinList(items) {
    if (items.length <= 1) return items[0] || '';
    return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** 'Birthday in N days' | 'Birthday is tomorrow' | 'Birthday is today' | null (only when true, within 30 days). */
function birthdayChip(dateStr, now) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
    if (!m) return null;
    const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const days = Math.round((target.getTime() - today.getTime()) / 86_400_000);
    if (days === 0) return 'Birthday is today';
    if (days === 1) return 'Birthday is tomorrow';
    if (days > 1 && days <= 30) return `Birthday in ${days} days`;
    return null;
}

/** "Your Royal Gold look, Rock & Roll Birthday and 5 more photos are saved on {name}'s card. One tap switches them on." */
function vipLossLine(card) {
    const look = vipLookOf(card);
    const song = card.originalMusic && !FREE_TRACKS.includes(card.originalMusic) && card.originalMusic !== 'custom'
        ? getTrackName(card.originalMusic)
        : null;
    const n = card.lockedPhotosCount;
    const name = card.recipientName;
    if (!look && !song && n > 0) {
        return `${n} more of your photos ${n === 1 ? 'is' : 'are'} saved on ${name}'s card. One tap switches ${n === 1 ? 'it' : 'them'} on.`;
    }
    const items = [];
    if (look) items.push(`${LOOK_NAMES[look]} look`);
    if (song) items.push(/song$/i.test(song) ? song : `${song} song`);
    if (n > 0) items.push(`${n} more photo${n === 1 ? '' : 's'}`);
    if (!items.length) return null;
    const many = items.length > 1 || n > 1;
    return `Your ${joinList(items)} ${many ? 'are' : 'is'} saved on ${name}'s card. One tap switches ${many ? 'them' : 'it'} on.`;
}

/** "Your voice note and midnight reveal are saved. They switch on with Premiere." */
function premiereLossLine(saved, midnight = true) {
    const items = [];
    if (saved.voice) items.push('voice note');
    // A birthday that is today or past has no midnight left to promise.
    if (saved.reveal && midnight) items.push('midnight reveal');
    if (saved.secretGift) items.push('secret gift');
    if (!items.length) return null;
    const many = items.length > 1;
    return `Your ${joinList(items)} ${many ? 'are' : 'is'} saved. ${many ? 'They switch' : 'It switches'} on with Premiere.`;
}

/* ── Pieces ──────────────────────────────────────────────────────────────── */

function WaxSeal({ reduce }) {
    return (
        <motion.span
            aria-hidden="true"
            className="absolute -bottom-4 -right-5 z-[3] flex h-16 w-16 items-center justify-center rounded-full bg-brand-600 text-[#FCE9DD] shadow-[0_10px_24px_-10px_rgba(0,0,0,.6),inset_0_-3px_6px_rgba(0,0,0,.25),inset_0_2px_3px_rgba(255,255,255,.18)]"
            initial={reduce ? false : { scale: 1.4, opacity: 0, rotate: -18 }}
            animate={{ scale: [1.4, 0.9, 1], opacity: [0, 1, 1], rotate: [-18, -6, -6] }}
            transition={reduce ? { duration: 0 } : { delay: 0.42, duration: 0.3, times: [0, 0.73, 1], ease: ['easeIn', 'easeOut'] }}
        >
            <span className="absolute inset-[5px] rounded-full border border-dashed border-[#FCE9DD]/45" />
            <svg width="22" height="28" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
                <path d="M5 0.6c1.7 2 3.6 3.9 3.6 6.6A3.6 3.6 0 0 1 1.4 7.2c0-1.8 1-3.1 2.1-4.2.2 1.1.7 1.8 1.4 2.1C5 3.5 5 2 5 .6z" />
            </svg>
        </motion.span>
    );
}

function SealedCard({ card, reduce, stageRef }) {
    const photo = card.photos[0];
    return (
        <div ref={stageRef} className="relative mx-auto mt-2 w-[180px]">
            {photo ? (
                <motion.div
                    aria-hidden="true"
                    className="absolute -right-12 top-6 z-0 w-[84px] rounded-[6px] bg-[#FBF7F0] p-1.5 pb-5 shadow-[0_14px_30px_-14px_rgba(0,0,0,.7)]"
                    initial={reduce ? false : { opacity: 0, x: -24, rotate: 0 }}
                    animate={{ opacity: 1, x: 0, rotate: 9 }}
                    transition={reduce ? { duration: 0 } : { ...SPRING.gentle, delay: 0.2 }}
                >
                    <img src={photo} alt="" loading="lazy" decoding="async" draggable={false} className="aspect-square w-full rounded-[3px] object-cover" />
                </motion.div>
            ) : null}
            <motion.div
                className="relative z-[1]"
                initial={reduce ? false : { y: -56, opacity: 0, rotate: -9, scale: 0.92 }}
                animate={{ y: 0, opacity: 1, rotate: -3, scale: 1 }}
                transition={reduce ? { duration: 0 } : SPRING.celebrate}
            >
                <div className="rounded-[16px] shadow-[0_24px_48px_-20px_rgba(0,0,0,.75)]">
                    <CardPreview
                        theme={card.originalTheme}
                        variant="free"
                        size="sm"
                        name={card.recipientName}
                        message={card.message}
                        sender={card.senderName}
                    />
                </div>
            </motion.div>
            <WaxSeal reduce={reduce} />
        </div>
    );
}

function Reveal({ i = 0, reduce, className, children, as = 'div' }) {
    const Comp = as === 'section' ? motion.section : motion.div;
    if (reduce) return <Comp className={className}>{children}</Comp>;
    return (
        <Comp
            className={className}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0, transition: { duration: DUR.reveal, ease: EASE.out, delay: Math.min(i, 6) * STAGGER } }}
        >
            {children}
        </Comp>
    );
}

/* ── Body: mounts with the sheet, so every open starts fresh ─────────────── */

function PostCreationBody({ card, entry, initialPlan, query: queryProp, titleRef, onUpgraded, onFreeClose, onPaidClose, onCustomize, onRehearse }) {
    const reduce = useReducedMotion();
    const { region, upgrade } = usePrice();
    const origin = useSyncExternalStore(noopSubscribe, getOrigin, () => null) || FALLBACK_ORIGIN;
    const cardUrl = `${origin}/b/${card.id}`;
    const rootRef = useRef(null);
    const sealRef = useRef(null);

    const [now] = useState(() => Date.now());
    const [plan, setPlan] = useState(card.plan);
    const [owner, setOwner] = useState(null);
    const [selected, setSelected] = useState(initialPlan);
    const [contact, setContact] = useState(() => loadBuyerContact());
    const [success, setSuccess] = useState(null); // { plan, testMode, email }
    // The prop wins when present; the URL is read once as the fallback.
    const [urlQuery] = useState(readUrlQuery);
    const query = useMemo(() => cleanQuery(queryProp) || urlQuery, [queryProp, urlQuery]);
    const [resumeInfo, setResumeInfo] = useState(null);
    const [resumeLoading, setResumeLoading] = useState(() => !!(query.resume && query.rt));
    // Only the browser that made the card holds its edit token. A buyer who
    // paid from a recovery link elsewhere can't save Premiere inputs here.
    const [canEdit] = useState(() => !!readEditToken(card.id));

    const contactRef = useRef(contact);
    useEffect(() => {
        contactRef.current = contact;
    }, [contact]);

    const ownerPhotos = owner?.photos;
    const view = useMemo(
        () => ({ ...card, photos: card.photos.length ? card.photos : (ownerPhotos || []) }),
        [card, ownerPhotos],
    );
    const saved = useMemo(() => {
        const ownerOpeningPlan = EDITION_PLAN[owner?.edition];
        return {
            voice: card.saved.voice || !!owner?.voiceUrl,
            reveal: card.saved.reveal || !!owner?.revealAt,
            secretGift: card.saved.secretGift || !!owner?.secretGift,
            editionPlan: card.saved.editionPlan || (ownerOpeningPlan === 'vip' || ownerOpeningPlan === 'premiere' ? ownerOpeningPlan : null),
        };
    }, [card.saved, owner]);

    const checkout = useCardCheckout({
        cardId: card.id,
        currentPlan: plan,
        region,
        originalMusic: card.originalMusic,
        buyerNameFallback: card.senderName,
        getContact: () => contactRef.current,
        onPlanSync: (next) => setPlan((prev) => higherPlan(prev, next)),
        onSuccess: (granted, { testMode }) => {
            setPlan((prev) => higherPlan(prev, granted));
            setSuccess({ plan: granted, testMode, email: String(contactRef.current?.email || '').trim() });
            onUpgraded(granted);
        },
    });

    // Owner data: saved Premiere inputs (voice preview), photos, fresh plan.
    useEffect(() => {
        let alive = true;
        fetchOwnerCard(card.id).then((data) => {
            if (!alive || !data) return;
            const reminder = data.owner?.reminder;
            setOwner({
                relationship: String(data.page?.relationship || ''),
                voiceUrl: data.owner?.voiceUrl || null,
                revealAt: data.owner?.revealAt || null,
                secretGift: data.owner?.secretGift || null,
                // The saved birth details and opening (additive; absent on an older server).
                born: data.owner?.born || null,
                edition: typeof data.owner?.edition === 'string' ? data.owner.edition : null,
                // { email, phone } when a yearly reminder is already on (additive; may be absent).
                reminder: reminder && typeof reminder.email === 'string' && reminder.email ? reminder : null,
                photos: data.photos.map(photoUrl).filter(Boolean),
            });
            setPlan((prev) => higherPlan(prev, data.plan));
        });
        return () => { alive = false; };
    }, [card.id]);

    // Recovery link (?resume&rt): reopen the exact unpaid order.
    useEffect(() => {
        if (!query.resume || !query.rt) return undefined;
        let alive = true;
        fetch(`/api/premium/order/resume?orderId=${encodeURIComponent(query.resume)}&rt=${encodeURIComponent(query.rt)}`)
            .then((r) => r.json())
            .then((data) => {
                if (!alive) return;
                const order = data?.order;
                const resumePlan = TIER_TO_PLAN[order?.tier];
                if (!data?.success || data.paid || !data.keyId || !resumePlan) return;
                if (order.pageId && order.pageId !== card.id) return;
                if (order.included) return; // the card already has this plan: never charge again
                if (order.repriced) {
                    // The card moved up a plan after this order was made, so the
                    // saved order would overcharge. Point the picker at the same
                    // plan instead: a fresh order charges only the difference.
                    if (PLAN_IDS.includes(resumePlan)) setSelected(resumePlan);
                    return;
                }
                setResumeInfo({ ...order, keyId: data.keyId, pollToken: query.rt });
                trackOnce('checkout_resume_shown', { path: '/b/[id]' });
            })
            .catch(() => { })
            .finally(() => { if (alive) setResumeLoading(false); });
        return () => { alive = false; };
    }, [query.resume, query.rt, card.id]);

    // Card sealed: drop, stamp, haptic, theme-palette confetti (entry 'created').
    useEffect(() => {
        if (entry !== 'created') return undefined;
        const t1 = setTimeout(() => haptic('open'), 640);
        const t2 = setTimeout(() => {
            celebrate('created', { el: sealRef.current?.querySelector('[data-theme]') || sealRef.current });
        }, 720);
        return () => { clearTimeout(t1); clearTimeout(t2); };
    }, [entry]);

    const free = plan === 'free';
    useEffect(() => {
        if (free && card.lockedPhotosCount > 0) trackOnce('photo_cap_upsell_shown', { path: '/b/[id]' });
    }, [free, card.lockedPhotosCount]);

    // Success: bring the celebration into view. The pressed plan button has
    // unmounted, so move focus to the activation line (else it falls to body).
    useEffect(() => {
        if (!success) return;
        const scroller = rootRef.current?.closest('.overflow-y-auto');
        try { scroller?.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' }); } catch { }
        try { rootRef.current?.querySelector('#activation-title')?.focus({ preventScroll: true }); } catch { }
    }, [success, reduce]);

    const relationship = card.relationship || owner?.relationship || '';
    const rec = useMemo(() => explainRecommendation({
        relationship,
        intent: getPlanIntent(),
        saved,
        lockedPhotosCount: card.lockedPhotosCount,
        pickedVipTheme: !!vipLookOf(card),
        pickedVipTrack: !!card.originalMusic && !FREE_TRACKS.includes(card.originalMusic),
        currentPlan: plan,
        // Today's or a past birthday: VIP is recommended and no midnight is promised.
        birthdayDate: card.birthdayDate,
    }), [card, relationship, saved, plan]);
    const midnight = rec.midnight;

    const validInitial = initialPlan && PLAN_RANK[initialPlan] > PLAN_RANK[plan] && (initialPlan !== 'premiere' || PREMIERE_ENABLED);
    const selectedPlan = selected && PLAN_RANK[selected] > PLAN_RANK[plan] && (selected !== 'premiere' || PREMIERE_ENABLED)
        ? selected
        : (validInitial ? initialPlan : rec.plan);

    const name = card.recipientName;
    const canUpgrade = plan !== 'group';
    // 'See it open:' chips on the VIP and Premiere cards: the same rehearsal, on that opening.
    // It needs only a card below Premiere (the plan cards shown are above it by definition).
    const canPreviewOpenings = !!onRehearse && PLAN_RANK[plan] < PLAN_RANK.premiere;
    const chip = birthdayChip(card.birthdayDate, now);
    const vipLine = free ? vipLossLine(card) : null;
    const premLine = PREMIERE_ENABLED && PLAN_RANK[plan] < PLAN_RANK.premiere ? premiereLossLine(saved, midnight) : null;
    // The heading names the plan shown first, so it never says VIP above an
    // expanded Premiere or Group card.
    const lead = selectedPlan || rec.plan;
    const upgradeHeading = lead === 'group'
        ? 'Let the whole gang sign it'
        : free
            ? (lead === 'premiere' ? 'Make it Unforgettable with Premiere' : 'Make it Unforgettable with VIP')
            : midnight ? 'Make it a midnight surprise' : 'Add your voice, a film and a secret gift';

    // One instance in both views (same key, same parent): a reminder saved
    // before an upgrade stays on in the success view.
    const reminder = (
        <ReminderToggle key="reminder" cardId={card.id} birthdayDate={card.birthdayDate} saved={owner?.reminder || null} />
    );

    /* ── Success view ── */
    if (success) {
        const sp = success.plan;
        return (
            <div ref={rootRef} className="flex flex-col gap-8 pb-2">
                <h2 id="success-modal-title" ref={titleRef} tabIndex={-1} className="sr-only">{name}&apos;s surprise is ready</h2>
                <ActivationCelebration
                    card={view}
                    plan={sp}
                    theme={card.originalTheme}
                    testMode={success.testMode}
                    receiptEmail={success.email}
                    origin={origin}
                    onCustomize={onCustomize}
                    onViewCard={onPaidClose}
                    share={(
                        <div className="border-t border-velvet-line pt-7">
                            <ShareBlock card={view} url={cardUrl} />
                        </div>
                    )}
                >
                    {(sp === 'premiere' || sp === 'group') && canEdit ? (
                        <PremiereSetup
                            pageId={card.id}
                            birthdayDate={card.birthdayDate}
                            initial={{
                                voiceUrl: owner?.voiceUrl || null,
                                revealAt: owner?.revealAt || null,
                                secretGift: owner?.secretGift || null,
                                born: owner?.born || null,
                                age: card?.age ?? null,
                            }}
                        />
                    ) : null}
                    {(sp === 'premiere' || sp === 'group') && !canEdit ? (
                        <p className="rounded-2xl border border-velvet-line bg-velvet-2 p-4 text-[15px] leading-snug text-velvet-muted text-pretty">
                            Set up the {midnight ? 'voice note, midnight reveal and secret gift' : 'voice note and secret gift'} from the phone where you made this card. It&apos;s the same link.
                        </p>
                    ) : null}
                </ActivationCelebration>
                {canEdit ? reminder : null}
            </div>
        );
    }

    /* ── Header ── */
    const header = entry === 'upgrade' ? (
        <header className="pt-3 text-center md:pt-1">
            <h2 id="success-modal-title" ref={titleRef} tabIndex={-1} className="eyebrow-velvet focus-visible:outline-0">Make it unforgettable</h2>
        </header>
    ) : (
        <header className="flex flex-col items-center pt-2 text-center">
            {entry === 'created' ? <SealedCard card={view} reduce={reduce} stageRef={sealRef} /> : null}
            {entry === 'created' && reduce ? (
                <p className="mt-7 inline-flex items-center gap-1.5 rounded-full border border-velvet-line bg-velvet-2 px-3 py-1 text-xs font-semibold text-velvet-ink">
                    <Sparkles size={13} strokeWidth={1.75} aria-hidden="true" className="text-flame" />
                    Sealed and ready
                </p>
            ) : null}
            <Reveal i={entry === 'created' ? 4 : 0} reduce={reduce} className={entry === 'created' ? (reduce ? 'mt-3' : 'mt-9') : 'mt-2'}>
                <h2 id="success-modal-title" ref={titleRef} tabIndex={-1} className="font-display text-display-m text-velvet-ink text-balance focus-visible:outline-0">
                    {name}&apos;s surprise is ready
                </h2>
                <p className="mx-auto mt-2 max-w-[32ch] text-[15px] leading-relaxed text-velvet-muted text-pretty">
                    Send it now. It opens with a gift, real candles and confetti.
                </p>
            </Reveal>
        </header>
    );

    /* ── Resume card ── */
    const resumePlan = resumeInfo ? TIER_TO_PLAN[resumeInfo.tier] : null;
    const resumeCard = resumeLoading ? (
        <p role="status" className="flex items-center justify-center gap-2 rounded-2xl border border-velvet-line bg-velvet-2 px-4 py-3 text-sm text-velvet-muted">
            <FlameSpinner size={16} tone="gold" />
            Checking your saved checkout…
        </p>
    ) : resumeInfo && resumePlan && PLAN_RANK[resumePlan] > PLAN_RANK[plan] ? (
        <section aria-label="Saved checkout" className="rounded-card border border-gold-400/40 bg-velvet-2 p-5">
            <p className="font-display text-xl font-bold leading-tight text-velvet-ink">
                Your {PLANS[resumePlan].name} checkout is still waiting
            </p>
            <p className="mt-1.5 text-[15px] leading-snug text-velvet-muted text-pretty">
                Nothing was charged. Pick up where you left off; the card and your details are saved.
            </p>
            <Button
                variant="vip"
                size="lg"
                fullWidth
                className="mt-4"
                loading={checkout.busy && checkout.tier === resumeInfo.tier}
                disabled={checkout.locked}
                onClick={() => checkout.resume(resumeInfo)}
            >
                {`Finish paying ${formatMoney(resumeInfo.amount, resumeInfo.currency)}`}
            </Button>
            <CheckoutStatus checkout={checkout} tier={resumeInfo.tier} onRetry={() => checkout.resume(resumeInfo)} />
        </section>
    ) : null;

    /* ── Upgrade block ── */
    const upgradeBlock = canUpgrade && rec.plan ? (
        <section
            aria-labelledby="upgrade-title"
            className={cn(
                'relative -mx-5 px-5 md:-mx-7 md:px-7',
                entry === 'upgrade' ? '-mt-5 pt-0' : 'border-t border-velvet-line pt-8',
            )}
        >
            {entry !== 'upgrade' ? (
                <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-64"
                    style={{ background: 'radial-gradient(70% 100% at 50% 0%, rgba(242,193,78,.09), transparent 70%)' }}
                />
            ) : null}
            <div className="relative flex flex-col gap-5">
                <Reveal i={0} reduce={reduce} className="flex flex-col gap-2">
                    <h3 id="upgrade-title" className="flex items-start gap-2.5 font-display text-display-m text-velvet-ink text-balance">
                        <Crown size={24} strokeWidth={1.75} aria-hidden="true" className="mt-1 shrink-0 text-gold-300" />
                        <span>{upgradeHeading}</span>
                    </h3>
                    <p className="text-[15px] leading-relaxed text-velvet-muted text-pretty">{TRUST.previewFree}</p>
                    {chip ? (
                        <p className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-full border border-velvet-line bg-velvet-2 px-3 py-1.5 text-sm font-semibold text-velvet-ink">
                            <CalendarDays size={15} strokeWidth={1.75} aria-hidden="true" className="text-flame" />
                            {chip}
                        </p>
                    ) : null}
                </Reveal>

                {vipLine || premLine ? (
                    <Reveal i={1} reduce={reduce} className="flex flex-col gap-2">
                        {vipLine ? (
                            <p className="rounded-2xl border border-gold-400/30 bg-gold-400/[0.06] px-4 py-3 text-[15px] leading-snug text-velvet-ink text-pretty">{vipLine}</p>
                        ) : null}
                        {premLine ? (
                            <p className="rounded-2xl border border-gold-400/30 bg-gold-400/[0.06] px-4 py-3 text-[15px] leading-snug text-velvet-ink text-pretty">{premLine}</p>
                        ) : null}
                    </Reveal>
                ) : null}

                <Reveal i={2} reduce={reduce}>
                    <BeforeAfterCard card={view} plan={selectedPlan || rec.plan} currentPlan={plan} midnight={midnight} />
                </Reveal>

                <Reveal i={3} reduce={reduce}>
                    {/* Target of the teaser's "See the upgrade". */}
                    <div data-upgrade-plans="" tabIndex={-1} className="-mt-1 scroll-mt-4 outline-none" />
                    <PlanPicker
                        card={view}
                        currentPlan={plan}
                        recommended={rec.plan}
                        badge={rec.badge}
                        selected={selectedPlan}
                        onSelect={setSelected}
                        checkout={checkout}
                        contact={contact}
                        onContactChange={setContact}
                        ownerVoiceUrl={PLAN_RANK[plan] < PLAN_RANK.premiere ? owner?.voiceUrl || null : null}
                        midnight={midnight}
                        onPreviewOpening={canPreviewOpenings ? (openingPlan, edition) => onRehearse(openingPlan, { edition }) : undefined}
                    />
                </Reveal>
            </div>
        </section>
    ) : null;

    // 'Preview it as {name} will see it': the owner's dress rehearsal on the
    // plan recommended above. Free and VIP cards only (a Premiere or Group card
    // already has everything), and only when the card page can start it.
    const canRehearse = !!onRehearse && PREMIERE_ENABLED && PLAN_RANK[plan] < PLAN_RANK.premiere && !!rec.plan && PLAN_RANK[rec.plan] > PLAN_RANK[plan];
    const previewButton = canRehearse ? (
        <Button
            variant="velvet"
            size="md"
            fullWidth
            leading={<PlayCircle size={18} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" />}
            onClick={() => onRehearse(rec.plan)}
        >
            {`Preview it as ${name} will see it`}
        </Button>
    ) : null;

    /* ── Recommended-plan teaser: price before the share block, one row ── */
    const teaserPlan = rec.plan;
    const teaserQuote = teaserPlan ? upgrade(PLAN_TO_TIER[teaserPlan], plan) : null;
    const showTeaser = canUpgrade && !!teaserPlan && !!teaserQuote && entry !== 'upgrade' && !resumeLoading && !resumeInfo;
    const seeUpgrade = () => {
        track('cta_click', { label: 'sheet_see_upgrade', path: planPath(teaserPlan) });
        const target = rootRef.current?.querySelector('[data-upgrade-plans]');
        if (!target) return;
        try { target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' }); } catch { target.scrollIntoView(); }
        try { target.focus({ preventScroll: true }); } catch { }
    };
    const teaser = showTeaser ? (
        <Reveal i={entry === 'created' ? 5 : 1} reduce={reduce}>
            <section
                aria-label="Recommended upgrade"
                className="flex items-center gap-3 rounded-2xl border border-gold-400/40 bg-gold-400/[0.06] px-4 py-3"
            >
                <div className="min-w-0 flex-1 text-left">
                    <p className="flex items-center gap-1.5 text-[15px] font-semibold leading-tight text-velvet-ink">
                        <Crown size={15} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-gold-300" />
                        <span className="min-w-0">
                            {PLANS[teaserPlan].name} <span className="tabular-nums text-gold-300">{teaserQuote.isUpgrade ? `+${teaserQuote.label}` : teaserQuote.label}</span>
                        </span>
                    </p>
                    <p className="mt-1 text-sm leading-snug text-velvet-muted text-pretty">{planCopy(teaserPlan, { midnight }).teaser}</p>
                </div>
                <Button variant="vip" size="md" className="shrink-0" onClick={seeUpgrade}>
                    See the upgrade
                </Button>
            </section>
            {previewButton ? <div className="mt-3">{previewButton}</div> : null}
        </Reveal>
    ) : null;

    const share = (
        <ShareBlock card={view} url={cardUrl} uploadWarning={query.uploadWarning} stagger={entry === 'created' ? 5 : 1} />
    );

    return (
        <div ref={rootRef} className="flex flex-col gap-8 pb-2">
            {header}
            {resumeCard}
            {teaser}
            {entry === 'upgrade' ? (
                <>
                    {upgradeBlock}
                    <div className="border-t border-velvet-line pt-7">{share}</div>
                </>
            ) : (
                <>
                    {share}
                    {upgradeBlock}
                </>
            )}
            {canEdit ? reminder : null}

            <footer className="flex flex-col items-center gap-3 border-t border-velvet-line pt-6">
                {!showTeaser && previewButton ? <div className="w-full">{previewButton}</div> : null}
                {/* One way out: on a fresh free card it says what it means. */}
                <Button variant="velvet" size="lg" fullWidth onClick={onFreeClose}>
                    {entry === 'created' && free ? 'Continue with free card' : 'View card'}
                </Button>
                {/* A competing exit while the creator is deciding on VIP: only for cards made
                    earlier (reopened sheet), never on the fresh post-create sheet. */}
                {entry !== 'created' ? (
                    <a
                        href="/premium"
                        onClick={() => track('sheet_letter_click', { path: '/b/[id]' })}
                        className="press inline-flex min-h-[44px] items-center gap-1 text-center text-sm text-velvet-muted underline decoration-velvet-muted/40 underline-offset-4 hover:text-velvet-ink"
                    >
                        <span>
                            Want a cinematic love-letter version? From <Price tier="universe" />
                        </span>
                        <ArrowUpRight size={15} strokeWidth={1.75} aria-hidden="true" />
                    </a>
                ) : null}
            </footer>
        </div>
    );
}

/**
 * PostCreationModal({ isOpen, onClose(result?), entry = 'created'|'upgrade'|'resume', initialPlan = null, card, query, onRehearse })
 *
 * `onRehearse(plan, { edition }?)` (optional): when given, free and VIP cards
 * get 'Preview it as {name} will see it' (the owner's dress rehearsal on the
 * recommended plan), and the open VIP and Premiere plan cards get 'See it open:'
 * chips that rehearse that plan with one opening: onRehearse('vip', { edition: 'foil' }).
 * The card page closes the sheet and starts it.
 *
 * `query` ({ uploadWarning, resume, rt }) comes from BirthdayExperience, which
 * strips those params from the address bar; without it the URL is read.
 * The recommended plan and every midnight promise follow card.birthdayDate
 * (today or past: VIP, no 12:00 AM copy).
 *
 * The post-create sheet and the main paywall: celebrate, share first, then
 * show the creator THEIR card upgraded with one honest button per plan.
 * Velvet Sheet: 100dvh bottom sheet on phones, 560px dialog from 768px.
 * After any upgrade, closing navigates to /b/{id}?vip=1 (fresh server render).
 */
export default function PostCreationModal({ isOpen, onClose, entry = 'created', initialPlan = null, card, query, onRehearse }) {
    const safeCard = useMemo(() => normalizeCard(card), [card]);
    const [upgradedPlan, setUpgradedPlan] = useState(null);
    // Initial focus lands on the title (announced by screen readers) rather
    // than on the panel itself.
    const titleRef = useRef(null);
    const safeEntry = entry === 'upgrade' || entry === 'resume' ? entry : 'created';

    const goPaid = useCallback((extra = '') => {
        if (!safeCard) return;
        try { onClose?.({ upgraded: true, plan: upgradedPlan }); } catch { }
        // A full navigation on purpose: the paid card must be a fresh server render.
        hardNavigate(`/b/${safeCard.id}?vip=1${extra}&fresh=${Date.now()}`);
    }, [onClose, safeCard, upgradedPlan]);

    const handleClose = useCallback(() => {
        if (upgradedPlan) {
            goPaid();
            return;
        }
        if (onClose) onClose();
        else if (safeCard) hardNavigate(`/b/${safeCard.id}`);
    }, [goPaid, onClose, safeCard, upgradedPlan]);

    // VIP next step: ask the card page to open Customize ('vip:customize').
    // Handled when the listener calls preventDefault(), or when the Customize
    // sheet (VipCustomizerModal, #customizer-title) shows up; otherwise fall
    // back to a fresh render with the ?customize=1 flag.
    const openCustomize = useCallback(() => {
        if (!safeCard) return;
        const handled = () => {
            try { onClose?.({ upgraded: true, plan: upgradedPlan, next: 'customize' }); } catch { }
        };
        let prevented = false;
        try {
            const event = new CustomEvent('vip:customize', { cancelable: true, detail: { cardId: safeCard.id, source: 'post_create' } });
            prevented = !window.dispatchEvent(event);
        } catch { }
        if (prevented) {
            handled();
            return;
        }
        const started = Date.now();
        const check = () => {
            if (document.getElementById('customizer-title')) {
                handled();
                return;
            }
            if (Date.now() - started > 2500) {
                goPaid('&customize=1');
                return;
            }
            setTimeout(check, 100);
        };
        setTimeout(check, 50);
    }, [goPaid, onClose, safeCard, upgradedPlan]);

    if (!safeCard) return null;

    return (
        <Sheet
            open={!!isOpen}
            onClose={handleClose}
            labelledBy="success-modal-title"
            tone="velvet"
            size="md"
            initialFocusRef={titleRef}
            className="max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:pt-[env(safe-area-inset-top)]"
        >
            <MotionConfig reducedMotion="user">
                <PostCreationBody
                    card={safeCard}
                    entry={safeEntry}
                    initialPlan={PLAN_IDS.includes(initialPlan) ? initialPlan : null}
                    query={query}
                    titleRef={titleRef}
                    onUpgraded={setUpgradedPlan}
                    onFreeClose={handleClose}
                    onPaidClose={() => goPaid()}
                    onCustomize={openCustomize}
                    onRehearse={onRehearse}
                />
            </MotionConfig>
        </Sheet>
    );
}

export { PostCreationModal };
