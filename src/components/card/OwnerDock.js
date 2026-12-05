'use client';

import { useEffect } from 'react';
import { Check, Copy, Crown, Eye, Flame, Palette, Share2, SlidersHorizontal, X } from 'lucide-react';
import OpenReceipt from '@/components/card/OpenReceipt';
import { Price } from '@/components/ui/Price';
import { toast } from '@/components/ui/toast';
import { usePrice } from '@/hooks/usePrice';
import { midnightAvailable, recommendPlan, PLAN_TO_TIER, PLANS, PREMIERE_ENABLED } from '@/lib/pricing';
import { FREE_THEMES, FREE_TRACKS } from '@/lib/entitlements';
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
        pickedVipTheme: !!page?.originalTheme && !FREE_THEMES.includes(page.originalTheme),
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

function DockIcon({ icon: Icon, label, onClick, href, ariaLabel, iconStyle }) {
    const cls = 'bgc-btn bgc-focus flex h-14 min-w-[56px] flex-1 basis-0 flex-col gap-0.5 rounded-2xl px-1 text-xs font-semibold';
    const inner = (
        <>
            <Icon size={20} strokeWidth={1.75} aria-hidden="true" style={iconStyle} />
            <span className="whitespace-nowrap">{label}</span>
        </>
    );
    if (href) {
        return (
            <a href={href} target="_blank" rel="noopener noreferrer" className={cls} aria-label={ariaLabel}>
                {inner}
            </a>
        );
    }
    return (
        <button type="button" onClick={onClick} className={cls} aria-label={ariaLabel}>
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

const CTA_CLS = 'bgc-btn bgc-btn-gold bgc-focus h-12 min-w-0 shrink whitespace-nowrap px-2.5 text-sm min-[360px]:px-3.5';

function CtaLabel({ full, short, price }) {
    return (
        <span className="truncate" aria-hidden="true">
            <span className="min-[385px]:hidden">{short}</span>
            <span className="hidden min-[385px]:inline">{full}</span>
            {' · '}
            {price}
        </span>
    );
}

/**
 * OwnerDock({ page, plan, onCustomize, onPremiereSettings })
 * Owners only (never under ?viewer=1). A bottom-centre pill bar with the
 * safe area: Share, Preview as them, then by plan:
 *   free     → '<recommended plan> · <its price>' (opens that plan)
 *   vip      → 'Customize' + 'Go Premiere · +<VIP→Premiere difference>'
 *   premiere/group → 'Customize' + 'Premiere settings'
 */
export default function OwnerDock({ page, plan = 'free', onCustomize, onPremiereSettings }) {
    const id = page?.id;
    const { price, upgrade } = usePrice();

    const share = async () => {
        const url = cardUrl(id);
        const title = `Happy Birthday ${page?.recipientName || ''}! 🎂`;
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
        const recommended = recommendFor(page, 'free');
        const target = FREE_CTA[recommended] ? recommended : 'vip';
        const cta = FREE_CTA[target];
        const tier = PLAN_TO_TIER[target] || 'card_vip';
        actions = (
            <button
                type="button"
                onClick={() => openUpgrade(target, 'dock')}
                className={CTA_CLS}
                aria-label={`${cta.full} · ${price(tier)?.label || ''}`}
            >
                <Crown size={18} strokeWidth={1.75} className="hidden shrink-0 min-[360px]:block" aria-hidden="true" />
                <CtaLabel full={cta.full} short={cta.short} price={<Price tier={tier} />} />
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
                        <CtaLabel full="Go Premiere" short="Premiere" price={<>+<Price tier="card_premiere" upgradeFrom="vip" /></>} />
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

    return (
        <div
            className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-2 sm:px-3"
            style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
        >
            <nav
                aria-label="Creator tools"
                className="bgc-solid pointer-events-auto flex w-full max-w-[460px] items-center gap-0.5 rounded-[26px] p-1.5 shadow-lift"
            >
                <DockIcon icon={Share2} label="Share" onClick={share} ariaLabel="Share card link" />
                <DockIcon icon={Eye} label="Preview" href={`/b/${id}?viewer=1`} ariaLabel="Preview as them" />
                {actions}
            </nav>
        </div>
    );
}

/**
 * CreatorNotice: the owner-only "Creator Mode" card at the top of the page
 * (open receipt, Copy Link, and the free plan's upgrade button). It lives here,
 * not in BirthdayExperience, so the pricing it names (Price, plan names, the
 * dock's recommender) ships in the same lazy owner chunk as the dock.
 */
export function CreatorNotice({ name, plan = 'free', paid = false, openReceipt = false, group = false, owner = null, viewCount = 0, loading = false, copied = false, onCopy, onDismiss }) {
    const planName = PLANS?.[plan]?.name || 'VIP';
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
