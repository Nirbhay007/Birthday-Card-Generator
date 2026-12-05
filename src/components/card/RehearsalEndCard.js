'use client';

import { useEffect, useRef } from 'react';
import { Crown, Gift, Mic, Moon } from 'lucide-react';
import { usePrice } from '@/hooks/usePrice';
import { COUNTS, PLAN_TO_TIER, PLANS, TRUST, midnightAvailable, planCopy } from '@/lib/pricing';

/**
 * RehearsalPlaceholder({ kind, name, onSetup })
 * Stands in, during the owner's rehearsal, for a Premiere input that is not
 * saved yet, in the exact spot the recipient would get it. It is a plain,
 * quiet panel with one button that opens the Premiere setup sheet.
 *   kind 'voice' → where the voice note player goes
 *   kind 'gift'  → where the scratch card goes (after the candles)
 *   kind 'sky'   → where the night sky they were born under goes (after the reply card)
 */
const PLACEHOLDERS = {
    voice: { Icon: Mic, label: 'Voice note, not recorded yet', title: 'Your voice note plays here.', button: 'Record your voice note' },
    gift: { Icon: Gift, label: 'Secret gift, not written yet', title: 'Your secret gift scratches open here.', button: 'Write your secret gift' },
    sky: { Icon: Moon, label: 'Night sky, birth date not added yet', title: 'The sky the night they were born appears here.', button: 'Add their birth date' },
};

export function RehearsalPlaceholder({ kind = 'voice', name = 'them', onSetup }) {
    const { Icon, label, title, button } = PLACEHOLDERS[kind] || PLACEHOLDERS.voice;
    const detail = kind === 'sky'
        ? `The date ${name} was born, and a time and place if you know them.`
        : kind === 'gift'
            ? `One line for ${name}, up to ${COUNTS.secretGiftChars} characters.`
            : 'Record it in 30 s.';
    return (
        <section
            aria-label={label}
            className="bgc-panel rounded-3xl p-4 sm:p-5"
            style={{ borderStyle: 'dashed' }}
        >
            <div className="flex items-center gap-4">
                <span className="bgc-chip grid h-14 w-14 shrink-0 place-items-center rounded-full" aria-hidden="true">
                    <Icon size={24} strokeWidth={1.75} className="bgc-ink" />
                </span>
                <div className="min-w-0 flex-1 text-left">
                    <p className="m-0 text-[15px] font-semibold leading-snug">{title}</p>
                    <p className="bgc-muted m-0 mt-0.5 text-sm leading-snug">{detail}</p>
                </div>
            </div>
            <button type="button" onClick={onSetup} className="bgc-btn bgc-btn-ghost mt-4 h-11 w-full px-5 text-sm">
                {button}
            </button>
        </section>
    );
}

/**
 * RehearsalEndCard({ name, plan, currentPlan, birthdayDate, saved, onSwitchOn, onSetup, onExit, onShown })
 *
 * What closes the owner's dress rehearsal: 'Switch this on for {name} ·
 * <price>'. The price is upgradeQuote(): a VIP card moving to Premiere pays
 * only the difference, and the card says so. No countdown, no scarcity: the
 * preview has no time limit.
 *   saved   { voice, reveal, secretGift, born } as saved on the card; for a Premiere or
 *           Group rehearsal, what is not saved yet is listed with a way to add it
 *   onSwitchOn()  opens the upgrade sheet on `plan`
 *   onSetup()     opens the Premiere setup sheet
 *   onShown()     once, when the card scrolls into view (rehearsal_end)
 */
export default function RehearsalEndCard({ name = 'them', plan = 'vip', currentPlan = 'free', birthdayDate = null, saved = null, onSwitchOn, onSetup, onExit, onShown }) {
    const { upgrade } = usePrice();
    const rootRef = useRef(null);
    const shownRef = useRef(onShown);
    useEffect(() => {
        shownRef.current = onShown;
    });

    useEffect(() => {
        const el = rootRef.current;
        if (!el) return undefined;
        if (typeof IntersectionObserver === 'undefined') {
            shownRef.current?.();
            return undefined;
        }
        const io = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) {
                shownRef.current?.();
                io.disconnect();
            }
        }, { threshold: 0.6 });
        io.observe(el);
        return () => io.disconnect();
    }, []);

    const tier = PLAN_TO_TIER[plan] || 'card_vip';
    const quote = upgrade(tier, currentPlan);
    const planName = PLANS[plan]?.name || 'VIP';
    const midnight = midnightAvailable(birthdayDate);
    const highlight = planCopy(plan, { midnight }).highlight;
    const priceLabel = quote ? (quote.isUpgrade ? `+${quote.label}` : quote.label) : '';
    // Premiere inputs the preview could not show because they are not saved.
    // A birthday that is today or past has no midnight left to set.
    const list = [];
    if (plan !== 'vip') {
        if (!saved?.voice) list.push('your voice note');
        if (!saved?.reveal && midnight) list.push('your midnight reveal');
        if (!saved?.secretGift) list.push('your secret gift');
        if (!saved?.born) list.push('their birth date, for the night sky');
    }

    return (
        <section ref={rootRef} aria-labelledby="bgc-rehearsal-end-title" className="bgc-solid mx-auto mt-16 w-full max-w-xl rounded-3xl p-5 text-center shadow-lift sm:p-6" style={{ borderColor: 'rgba(242, 193, 78, 0.6)' }}>
            <h2 id="bgc-rehearsal-end-title" className="bgc-heading m-0 text-[1.5rem] font-bold leading-tight">
                That is how {name} will see it
            </h2>
            <p className="bgc-muted m-0 mt-2 text-[15px] leading-relaxed">
                {highlight} Switch it on and {name} gets exactly this, on the same link.
            </p>
            {list.length ? (
                <p className="bgc-muted m-0 mt-3 text-sm leading-snug">
                    Not in this preview yet: {list.join(', ')}.{' '}
                    {/* Inline link-sized button: a 44px min-height here would stretch the line box. */}
                    <button type="button" onClick={onSetup} className="bgc-ink inline -my-3 py-3 font-semibold underline underline-offset-4">
                        Add {list.length > 1 ? 'them' : 'it'}
                    </button>
                </p>
            ) : null}
            <button type="button" onClick={onSwitchOn} className="bgc-btn bgc-btn-gold mt-5 h-14 w-full px-5 text-base" aria-label={`Switch ${planName} on for ${name}, ${priceLabel}`}>
                <Crown size={18} strokeWidth={1.75} aria-hidden="true" />
                <span aria-hidden="true">Switch this on for {name} · {priceLabel}</span>
            </button>
            <p className="bgc-muted m-0 mt-2 text-sm">
                {quote?.isUpgrade ? 'You only pay the difference. ' : ''}{TRUST.sameLink}
            </p>
            <button type="button" onClick={onExit} className="bgc-btn bgc-btn-ghost mt-4 h-11 px-6 text-sm">
                Exit preview
            </button>
        </section>
    );
}
