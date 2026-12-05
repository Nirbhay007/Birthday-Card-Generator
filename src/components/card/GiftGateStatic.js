/**
 * Server-rendered gift gate for /b/[id] (the ClientOnly fallback).
 *
 * It is the first paint of every card: 100dvh, themed by the <main data-theme>
 * around it, with the name and a closed gift. It is NOT interactive (the gift
 * is aria-hidden and not a button) so nothing is announced twice; once React
 * hydrates, <GiftGate /> replaces it with identical markup plus the button.
 * A tap before that is remembered (EARLY_TAP_SCRIPT) and opens the gift on
 * hydration.
 *
 * Hook-free and server-compatible. GiftArt, GateBadge and gateLine are also
 * used by the client GiftGate and RevealCountdown so the swap is seamless.
 */
import { Crown, Hand, Flame } from 'lucide-react';
import { getCardCopy } from '@/lib/occasionCopy';

export const PAID_PLAN_NAME = { vip: 'VIP', premiere: 'Premiere', group: 'Group' };

/**
 * 'VIP Birthday Surprise' | 'Premiere Birthday Surprise' | 'Group Birthday Surprise' | null (free).
 * An occasion card names its occasion: 'VIP Christmas Surprise'.
 */
export function badgeFor(page) {
    if (!page) return null;
    const plan = PAID_PLAN_NAME[page.plan] || (page.isGroup ? PAID_PLAN_NAME.group : page.isVip || page.isVipPro ? PAID_PLAN_NAME.vip : null);
    return plan ? getCardCopy(page.occasion, page.cardLang).badge(plan) : null;
}

export function gateLine(page) {
    const sender = typeof page?.senderName === 'string' ? page.senderName.trim() : '';
    return sender ? `From ${sender}, with love` : 'Someone made something special for you';
}

export function GateBadge({ page }) {
    const label = badgeFor(page);
    if (!label) return null;
    return (
        <p className="bgc-badge">
            <Crown size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>{label}</span>
        </p>
    );
}

/**
 * The gift itself. Parts carry refs (client choreography) and data-part hooks.
 * `sealed` adds the Premiere wax seal on the bow.
 */
export function GiftArt({ sealed = false, cracked = false, breathe = true, giftRef, lidRef, sealRef }) {
    return (
        <span ref={giftRef} className={`bgc-gift${breathe ? ' bgc-breathe' : ''}`} data-part="gift" aria-hidden="true">
            <span className="bgc-gift-halo" />
            <span className="bgc-gift-shadow" />
            <span className="bgc-gift-body" />
            <span ref={lidRef} className="bgc-gift-lid" data-part="lid">
                <span className="bgc-gift-bow">
                    <span className="bgc-gift-knot" />
                </span>
            </span>
            {sealed ? (
                <span ref={sealRef} className={`bgc-seal${cracked ? ' is-cracked' : ''}`} data-part="seal">
                    <span className="bgc-seal-half is-left" />
                    <span className="bgc-seal-half is-right" />
                    <span className="bgc-seal-mark">
                        <Flame size={18} strokeWidth={2} />
                    </span>
                </span>
            ) : null}
        </span>
    );
}

/**
 * The 'Tap the gift' pill. It sits INSIDE the gift button (GiftGate), so
 * tapping the pill opens the gift too; the button's aria-label already says
 * it, hence aria-hidden. A <span>, as a button may only hold phrasing content.
 */
export function GateHint({ children = 'Tap the gift' }) {
    return (
        <span className="bgc-hint bgc-bob" aria-hidden="true">
            <Hand size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{children}</span>
        </span>
    );
}

/**
 * Taps on the server-rendered gift before React has hydrated would be lost
 * (the static gift is not a button). This tiny inline script remembers the
 * tap (window.__bgcTap) and shows it was felt; GiftGate opens the gift as
 * soon as it mounts. The style goes in <head>, which hydration ignores.
 */
const EARLY_TAP_SCRIPT = `(function(){var d=document;d.addEventListener('click',function(e){var t=e.target;if(!t||!t.closest||!t.closest('[data-early-gift]'))return;window.__bgcTap=Date.now();if(d.getElementById('bgc-early-tap'))return;var s=d.createElement('style');s.id='bgc-early-tap';s.textContent='[data-early-gift] .bgc-gift,[data-early-gift] .ed-poster{animation:none;transform:scale(.94);transition:transform .2s}[data-early-gift] .bgc-hint{animation:none;opacity:.6}';d.head.appendChild(s);},true);})();`;

/**
 * GiftGateStatic({ page, sealed, opening })
 * `sealed` renders the Premiere countdown look (no live numbers and no clock
 * time: the server cannot know the viewer's clock or timezone; the client
 * fills them in).
 * `opening` = { id, art, hint } swaps the gift for an opening's poster
 * (components/editions/posters.js: <EditionPoster />) with the same early-tap
 * contract, so a tap before hydration plays the opening once it is ready.
 * The markup matches EditionGate's, so the swap does not move anything.
 */
export default function GiftGateStatic({ page, sealed = false, opening = null }) {
    const name = page?.recipientName || 'Friend';
    const copy = getCardCopy(page?.occasion, page?.cardLang);
    if (sealed) {
        return (
            <section className="bgc-gate" aria-label={copy.sealedSection(name)}>
                <div className="flex flex-col items-center gap-6">
                    <GateBadge page={page} />
                    <div className="grid place-items-center" style={{ width: 168, height: 168 }}>
                        <GiftArt sealed />
                    </div>
                    <h1 className="bgc-gate-name" style={{ maxWidth: '18ch' }}>
                        {name}, something&rsquo;s waiting for you
                    </h1>
                    {/* No clock here: the server cannot know the viewer's time zone or
                        DST, so a promised 'midnight' could be hours off. The live
                        countdown (RevealCountdown) shows the real time left. */}
                    <p className="bgc-gate-from">It opens soon</p>
                </div>
            </section>
        );
    }
    return (
        <section className={`bgc-gate${opening ? ` ed-gate ed-gate--${opening.id}` : ''}`} aria-label={copy.gateSection(name)}>
            <div className="flex flex-col items-center gap-5">
                <GateBadge page={page} />
                <h1 className="bgc-gate-name">{name}</h1>
                <p className="bgc-gate-from">{gateLine(page)}</p>
                <div className={`bgc-gift-btn${opening ? ' ed-gate-btn' : ''} mt-3`} aria-hidden="true" data-early-gift="">
                    {opening ? (
                        <span className="ed-stage">{opening.art}</span>
                    ) : (
                        <span className="bgc-gift-box">
                            <GiftArt />
                        </span>
                    )}
                    <GateHint>{opening?.hint || 'Tap the gift'}</GateHint>
                </div>
            </div>
            <script dangerouslySetInnerHTML={{ __html: EARLY_TAP_SCRIPT }} />
        </section>
    );
}

export { GiftGateStatic };
