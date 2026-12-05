'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Clapperboard, Copy, Crown, Eye, Flame, Gift, Music2, Palette, PlayCircle, Share2, SlidersHorizontal, X } from 'lucide-react';
import OpenReceipt from '@/components/card/OpenReceipt';
import OwnerNudge, { useOwnerNudge } from '@/components/card/OwnerNudge';
import PartnerGiftCard from '@/components/card/PartnerGiftCard';
import OwnerSocialCard from '@/components/social/owner/OwnerSocialCard';
import { Price } from '@/components/ui/Price';
import { toast } from '@/components/ui/toast';
import { usePrice } from '@/hooks/usePrice';
import { midnightAvailable, recommendPlan, PLAN_RANK, PLAN_TO_TIER, PLANS, PREMIERE_ENABLED } from '@/lib/pricing';
import { FREE_TRACKS, isFreeLook } from '@/lib/entitlements';
import { SONGS_LIVE } from '@/lib/features';
import { getCardCopy } from '@/lib/occasionCopy';
import { getPlanIntent } from '@/lib/prefill';
import { trackShare } from '@/lib/shareTracking';

/** BirthdayExperience keeps a copy (it reserves the room before this chunk loads). */
export const DOCK_HEIGHT = 84;

export function openUpgrade(plan, source) {
    try { window.dispatchEvent(new CustomEvent('vip:open', { detail: { plan: plan || 'vip', source } })); } catch { }
}

/** recommendPlan() fed with what this card already knows. */
export function recommendFor(page, currentPlan = 'free') {
    return recommendPlan({
        relationship: page?.relationship,
        intent: getPlanIntent(),
        saved: page?.saved,
        lockedPhotosCount: page?.lockedPhotosCount,
        pickedVipTheme: !!page?.originalTheme && !isFreeLook(page.originalTheme, page.occasion),
        pickedVipTrack: !!page?.originalMusic && !FREE_TRACKS.includes(page.originalMusic),
        currentPlan,
        // A birthday that is today or past drops midnight (Premiere) from the pick.
        birthdayDate: page?.birthdayDate,
    });
}

function cardUrl(id) {
    if (typeof window === 'undefined') return `/b/${id}`;
    return `${window.location.origin}/b/${id}`;
}

function DockIcon({ icon: Icon, label, onClick, href, ariaLabel, iconStyle, menu = null, sameTab = false, className = '' }) {
    const cls = `bgc-btn bgc-focus flex h-14 min-w-[56px] flex-1 basis-0 flex-col gap-0.5 rounded-2xl px-1 text-xs font-semibold ${className}`;
    const inner = (
        <>
            <Icon size={20} strokeWidth={1.75} aria-hidden="true" style={iconStyle} />
            <span className="whitespace-nowrap">{label}</span>
        </>
    );
    if (href) {
        return (
            <a href={href} {...(sameTab ? null : { target: '_blank', rel: 'noopener noreferrer' })} className={cls} aria-label={ariaLabel}>
                {inner}
            </a>
        );
    }
    return (
        <button
            type="button"
            onClick={onClick}
            className={cls}
            aria-label={ariaLabel}
            {...(menu ? { 'aria-haspopup': 'menu', 'aria-expanded': menu.open } : null)}
        >
            {inner}
        </button>
    );
}

/**
 * The free dock's label names the plan the sheet opens on (recommendFor):
 * 'Upgrade to VIP · ₹49', 'Upgrade to Premiere · ₹99' or 'Make it a group
 * card · ₹149'. Under 385px it shortens to 'VIP · ₹49' etc. (the aria-label
 * keeps the whole name), so the pill fits a 320px phone.
 */
const FREE_CTA = {
    vip: { full: 'Upgrade to VIP', short: 'VIP' },
    premiere: { full: 'Upgrade to Premiere', short: 'Premiere' },
    group: { full: 'Make it a group card', short: 'Group card' },
};

/**
 * The plan a free card's upgrade button names, and its button copy. The dock
 * AND the creator notice both read it, so they can never disagree (a Partner
 * card used to say VIP in one and Premiere in the other).
 */
export function upgradeTarget(page, plan = 'free') {
    const recommended = recommendFor(page, plan);
    const target = FREE_CTA[recommended] ? recommended : 'vip';
    return { target, cta: FREE_CTA[target], tier: PLAN_TO_TIER[target] || 'card_vip' };
}

/** The dress rehearsal's plan for a free or VIP card: the one we recommend (never below what it has). */
export function rehearsalPlan(page, plan = 'free') {
    const recommended = recommendFor(page, plan);
    return PLAN_RANK[recommended] > PLAN_RANK[plan] ? recommended : (PREMIERE_ENABLED ? 'premiere' : 'vip');
}

const CTA_CLS = 'bgc-btn bgc-btn-gold bgc-focus h-12 min-w-0 shrink whitespace-nowrap px-2.5 text-sm min-[360px]:px-3.5';

// With the Song icon in the bar the pill has less room, so the short name holds on for longer.
function CtaLabel({ full, short, price, tight = false }) {
    return (
        <span className="truncate" aria-hidden="true">
            <span className={tight ? 'min-[440px]:hidden' : 'min-[385px]:hidden'}>{short}</span>
            <span className={tight ? 'hidden min-[440px]:inline' : 'hidden min-[385px]:inline'}>{full}</span>
            {' · '}
            {price}
        </span>
    );
}

/** One row of the Preview menu: a button, or a link when `href` is given. */
function MenuRow({ icon: Icon, iconStyle, title, hint, onClick, href, sameTab = false, className = '' }) {
    const cls = `bgc-focus flex min-h-[56px] w-full items-center gap-3 rounded-2xl px-3 text-left ${className}`;
    const inner = (
        <>
            <Icon size={22} strokeWidth={1.75} className="shrink-0" style={iconStyle} aria-hidden="true" />
            <span className="min-w-0">
                <span className="block text-sm font-semibold leading-snug">{title}</span>
                <span className="bgc-muted block text-xs leading-snug">{hint}</span>
            </span>
        </>
    );
    if (href) {
        return (
            <a role="menuitem" href={href} {...(sameTab ? null : { target: '_blank', rel: 'noopener noreferrer' })} onClick={onClick} className={cls}>
                {inner}
            </a>
        );
    }
    return (
        <button type="button" role="menuitem" onClick={onClick} className={cls}>
            {inner}
        </button>
    );
}

/**
 * OwnerDock({ page, plan, owner, onCustomize, onPremiereSettings, onRehearse, onTryOn, onRecord, onHeight })
 * Owners only (never under ?viewer=1, never during the dress rehearsal). A
 * bottom-centre pill bar with the safe area: Share, Preview, 'Song' (a link to
 * the song studio in the same tab, only while SONGS_LIVE), then by plan:
 *   free     → '<recommended plan> · <its price>' (opens that plan)
 *   vip      → 'Customize' + 'Go Premiere · +<VIP→Premiere difference>'
 *   premiere/group → 'Customize' + 'Premiere settings'
 * Preview is a small menu on every plan:
 *   'Preview it as {name} will see it' (free and VIP cards: the dress
 *   rehearsal on the plan we recommend, onRehearse(plan)),
 *   'Try openings, looks and songs' (free cards) or 'Try openings' (paid
 *   cards): onTryOn, which opens the try-on tray,
 *   'Record the opening': onRecord(), the card hides its chrome, counts 3-2-1
 *   and plays the opening for the phone's own screen recorder, and
 *   'See it as it is now' (?viewer=1).
 * Above the bar, first, OwnerSocialCard (the reaction and live-party rows,
 * when they apply; nothing otherwise), then at most one dismissible nudge
 * (OwnerNudge.js), or the partner gift card when it has something to say.
 * `owner` is the owner block of GET /api/birthday/[id] (null until loaded).
 * `onHeight(px)` reports the whole stack's height so the page reserves its room.
 */
export default function OwnerDock({ page, plan = 'free', owner = null, onCustomize, onPremiereSettings, onRehearse, onTryOn, onRecord, onHeight }) {
    const id = page?.id;
    const name = page?.recipientName || 'them';
    const { price, upgrade } = usePrice();
    const [menuOpen, setMenuOpen] = useState(false);
    const stackRef = useRef(null);
    const navRef = useRef(null);
    const heightRef = useRef(onHeight);
    const { nudge, dismiss } = useOwnerNudge({ page, plan, owner });
    const canRehearse = PREMIERE_ENABLED && PLAN_RANK[plan] < PLAN_RANK.premiere;
    const rehearse = canRehearse ? rehearsalPlan(page, plan) : null;
    const songLink = SONGS_LIVE && id ? `/songs/studio/${encodeURIComponent(id)}?from=dock` : null;
    // A VIP card's bar already holds Customize and a priced pill: under 385px 'Song' moves into the Preview menu.
    const songInMenu = plan === 'vip';

    useEffect(() => {
        heightRef.current = onHeight;
    });

    // The room the stack takes (nudge + bar + the 10px under it), for --dock-h.
    useEffect(() => {
        const el = stackRef.current;
        if (!el) return undefined;
        const report = () => heightRef.current?.(Math.ceil(el.getBoundingClientRect().height) + 10);
        report();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(report);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    // The Preview menu closes on Escape and on a tap outside the bar.
    useEffect(() => {
        if (!menuOpen) return undefined;
        const onKey = (e) => {
            if (e.key === 'Escape') setMenuOpen(false);
        };
        const onDown = (e) => {
            if (navRef.current && !navRef.current.contains(e.target)) setMenuOpen(false);
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('pointerdown', onDown);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('pointerdown', onDown);
        };
    }, [menuOpen]);

    const share = async () => {
        const url = cardUrl(id);
        const title = getCardCopy(page?.occasion, page?.cardLang).shareTitle(page?.recipientName);
        if (navigator?.share) {
            try {
                await navigator.share({ title, text: 'Open this on your phone and blow out the candles! ✨', url });
                trackShare({ pageId: id, channel: 'native', source: 'creator_notice' });
            } catch { }
            return;
        }
        try {
            await navigator.clipboard.writeText(url);
            trackShare({ pageId: id, channel: 'copy', source: 'creator_notice' });
            toast({ title: 'Link copied', description: `Send it to ${page?.recipientName || 'them'} on WhatsApp.`, tone: 'success' });
        } catch {
            toast({ title: 'Copy this link', description: url });
        }
    };

    let actions = null;
    if (plan === 'free') {
        const { target, cta, tier } = upgradeTarget(page, 'free');
        actions = (
            <button
                type="button"
                onClick={() => openUpgrade(target, 'dock')}
                className={CTA_CLS}
                aria-label={`${cta.full} · ${price(tier)?.label || ''}`}
            >
                <Crown size={18} strokeWidth={1.75} className="hidden shrink-0 min-[360px]:block" aria-hidden="true" />
                <CtaLabel full={cta.full} short={cta.short} price={<Price tier={tier} />} tight={!!songLink && target !== 'vip'} />
            </button>
        );
    } else if (plan === 'vip') {
        const diff = upgrade('card_premiere', 'vip');
        actions = (
            <>
                <DockIcon icon={Palette} label="Customize" onClick={onCustomize} />
                {PREMIERE_ENABLED ? (
                    <button
                        type="button"
                        onClick={() => openUpgrade('premiere', 'dock')}
                        className={CTA_CLS}
                        aria-label={`Go Premiere · +${diff?.label || ''}`}
                    >
                        <CtaLabel full="Go Premiere" short="Premiere" price={<>+<Price tier="card_premiere" upgradeFrom="vip" /></>} tight={!!songLink} />
                    </button>
                ) : null}
            </>
        );
    } else {
        actions = (
            <>
                <DockIcon icon={Palette} label="Customize" onClick={onCustomize} />
                <DockIcon
                    icon={SlidersHorizontal}
                    label="Premiere"
                    ariaLabel="Premiere settings"
                    onClick={onPremiereSettings}
                    iconStyle={{ color: '#C8962B' }}
                />
            </>
        );
    }

    const closeThen = (fn) => () => {
        setMenuOpen(false);
        fn?.();
    };

    return (
        <div
            className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-2 sm:px-3"
            style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
        >
            <div ref={stackRef} className="flex w-full max-w-[460px] flex-col items-center gap-2">
                <OwnerSocialCard page={page} plan={plan} />
                {nudge ? (
                    <OwnerNudge
                        nudge={nudge}
                        name={page?.recipientName || 'They'}
                        voiceSaved={!!owner?.voiceUrl || !!page?.saved?.voice}
                        onAddVoice={onPremiereSettings}
                        onHearIt={() => onRehearse?.('premiere')}
                        onKeepPhotos={() => openUpgrade('vip', 'nudge')}
                        onDismiss={() => dismiss(nudge.key)}
                    />
                ) : (
                    <PartnerGiftCard page={page} placement="owner_dock" />
                )}
                <nav
                    ref={navRef}
                    aria-label="Creator tools"
                    className="bgc-solid pointer-events-auto relative flex w-full items-center gap-0.5 rounded-[26px] p-1.5 shadow-lift"
                >
                    {menuOpen ? (
                        <div role="menu" aria-label="Preview options" className="bgc-solid absolute inset-x-0 bottom-full mb-2 flex flex-col gap-0.5 rounded-3xl p-1.5 shadow-lift">
                            {canRehearse ? (
                                <MenuRow
                                    icon={PlayCircle}
                                    iconStyle={{ color: '#C8962B' }}
                                    title={`Preview it as ${name} will see it`}
                                    hint={`With ${PLANS[rehearse]?.name}, only you see it`}
                                    onClick={closeThen(() => onRehearse?.(rehearse))}
                                />
                            ) : null}
                            {onTryOn ? (
                                <MenuRow
                                    icon={plan === 'free' ? Palette : Gift}
                                    title={plan === 'free' ? 'Try openings, looks and songs' : 'Try openings'}
                                    hint={plan === 'free' ? 'On this card, nothing is saved' : 'Watch each one open on this card'}
                                    onClick={closeThen(onTryOn)}
                                />
                            ) : null}
                            {songLink && songInMenu ? (
                                <MenuRow
                                    icon={Music2}
                                    href={songLink}
                                    sameTab
                                    className="min-[385px]:hidden"
                                    title={`Make a song for ${name}`}
                                    hint="An AI-sung birthday song with their name"
                                    onClick={() => setMenuOpen(false)}
                                />
                            ) : null}
                            {onRecord ? (
                                <MenuRow
                                    icon={Clapperboard}
                                    title="Record the opening"
                                    hint="Counts 3, 2, 1 and plays it for your screen recorder"
                                    onClick={closeThen(onRecord)}
                                />
                            ) : null}
                            <MenuRow
                                icon={Eye}
                                href={`/b/${id}?viewer=1`}
                                title="See it as it is now"
                                hint={`Exactly what ${name} gets today`}
                                onClick={() => setMenuOpen(false)}
                            />
                        </div>
                    ) : null}
                    <DockIcon icon={Share2} label="Share" onClick={share} ariaLabel="Share card link" />
                    <DockIcon
                        icon={Eye}
                        label="Preview"
                        onClick={() => setMenuOpen((o) => !o)}
                        ariaLabel="Preview options"
                        menu={{ open: menuOpen }}
                    />
                    {songLink ? (
                        <DockIcon icon={Music2} label="Song" href={songLink} sameTab ariaLabel={`Make a song for ${name}`} className={songInMenu ? 'max-[384px]:!hidden' : ''} />
                    ) : null}
                    {actions}
                </nav>
            </div>
        </div>
    );
}

/**
 * CreatorNotice: the owner-only "Creator Mode" card at the top of the page
 * (open receipt, Copy Link, and the free plan's upgrade button). It lives here,
 * not in BirthdayExperience, so the pricing it names (Price, plan names, the
 * dock's recommender) ships in the same lazy owner chunk as the dock.
 * `page` feeds the recommender: the upgrade button names the SAME plan as the
 * dock (upgradeTarget). `onRehearse(plan)` adds 'Preview it as {name} will see
 * it' on free and VIP cards.
 */
export function CreatorNotice({ name, page = null, plan = 'free', paid = false, openReceipt = false, group = false, owner = null, viewCount = 0, loading = false, copied = false, onCopy, onDismiss, onRehearse }) {
    const planName = PLANS?.[plan]?.name || 'VIP';
    const free = plan === 'free';
    const canRehearse = !!onRehearse && PREMIERE_ENABLED && PLAN_RANK[plan] < PLAN_RANK.premiere;
    const upgrade = free ? upgradeTarget(page, 'free') : null;
    return (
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
                            openReceipt={openReceipt}
                            group={group}
                            owner={owner}
                            viewCount={viewCount}
                            loading={loading}
                        />
                    </div>
                </div>
                <button
                    type="button"
                    onClick={onDismiss}
                    className="bgc-focus bgc-muted -mr-2 -mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-full"
                    aria-label="Dismiss creator view notice"
                >
                    <X size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 min-[420px]:flex min-[420px]:flex-wrap">
                <button type="button" onClick={onCopy} className="bgc-btn bgc-btn-accent h-11 min-w-0 max-w-full px-4 text-sm">
                    {copied ? <Check size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /> : <Copy size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
                    <span className="min-w-0 truncate">{copied ? 'Link Copied!' : `Copy Link for ${name}`}</span>
                </button>
                {upgrade ? (
                    // Outline, not a gold fill: the dock carries the one
                    // filled upgrade button on screen.
                    <button type="button" onClick={() => openUpgrade(upgrade.target, 'notice')} className="bgc-btn bgc-btn-ghost h-11 px-4 text-sm" style={{ borderColor: '#C8962B' }}>
                        <Crown size={16} strokeWidth={1.75} style={{ color: '#C8962B' }} aria-hidden="true" />
                        <span>{upgrade.cta.full} · <Price tier={upgrade.tier} /></span>
                    </button>
                ) : null}
            </div>
            {canRehearse ? (
                <button
                    type="button"
                    onClick={() => onRehearse(rehearsalPlan(page, plan))}
                    className="bgc-muted mt-1 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold underline decoration-1 underline-offset-4"
                >
                    <PlayCircle size={16} strokeWidth={1.75} style={{ color: '#C8962B' }} aria-hidden="true" />
                    Preview it as {name} will see it
                </button>
            ) : null}
        </section>
    );
}

/**
 * ProofBanner: the owner-only nudge once the recipient has sent love. Free
 * cards are offered the plan recommendFor() picks (VIP by default), VIP cards
 * Premiere. `onOpen(plan)` opens the upgrade sheet on that plan.
 */
export function ProofBanner({ plan = 'free', page, name, heartCount = 0, candleProof = null, onDismiss, onOpen, onShown }) {
    const proofPlan = plan === 'free' ? recommendFor(page, 'free') || 'vip' : plan === 'vip' ? 'premiere' : null;

    useEffect(() => {
        if (proofPlan) onShown?.();
    }, [proofPlan, onShown]);

    if (!proofPlan) return null;
    return (
        <section
            aria-label={plan === 'free' ? 'VIP upgrade suggestion' : 'Premiere upgrade suggestion'}
            className="bgc-solid relative mx-auto mt-10 w-full max-w-xl rounded-3xl p-5 text-left shadow-lift"
            style={{ borderColor: 'rgba(242, 193, 78, 0.6)' }}
        >
            <button
                type="button"
                onClick={onDismiss}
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
                    ? `That is the moment worth keeping. Premiere adds your voice, a birthday film${midnightAvailable(page?.birthdayDate) ? ' and a midnight reveal' : ' and a secret gift'}, on this same link.`
                    : 'That is the moment worth keeping. VIP adds every look and song, all photos and a keepsake they can save.'}
            </p>
            <button type="button" onClick={() => onOpen?.(proofPlan)} className="bgc-btn bgc-btn-gold mt-4 h-12 px-5 text-[15px]">
                <Crown size={18} strokeWidth={1.75} aria-hidden="true" />
                <span>
                    Make it unforgettable · {plan === 'free' ? '' : '+'}
                    <Price tier={PLAN_TO_TIER[proofPlan]} upgradeFrom={plan === 'free' ? undefined : plan} />
                </span>
            </button>
        </section>
    );
}
