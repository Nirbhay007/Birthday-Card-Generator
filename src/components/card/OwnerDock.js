'use client';

import { Crown, Eye, Palette, Share2, SlidersHorizontal } from 'lucide-react';
import { Price } from '@/components/ui/Price';
import { toast } from '@/components/ui/toast';
import { usePrice } from '@/hooks/usePrice';
import { recommendPlan, PLAN_TO_TIER, PREMIERE_ENABLED } from '@/lib/pricing';
import { FREE_THEMES, FREE_TRACKS } from '@/lib/entitlements';
import { getPlanIntent } from '@/lib/prefill';
import { trackShare } from '@/lib/shareTracking';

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
