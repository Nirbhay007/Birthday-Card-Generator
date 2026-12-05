'use client';

import { useState } from 'react';
import { Cake, Flower2 } from 'lucide-react';
import { track } from '@/lib/track';
import { configuredPartners, inPartnerWindow, partnerUrl } from '@/lib/partners';

/**
 * PartnerGiftCard
 *
 * Contract:
 *   <PartnerGiftCard page={clientPage} placement="owner_dock" />
 *   Owner-only surface ("Birthday soon? Send a cake too"). Returns null unless
 *   partners are switched on (src/lib/partners.js PARTNERS_ENABLED, with at
 *   least one affiliate URL configured) and the birthday is today or within
 *   PARTNER_WINDOW_DAYS. Never shown to recipients: it also checks this
 *   browser for the card's owner key, so a mount that forgot to gate it still
 *   shows nothing to a recipient.
 *
 * Links open in a new tab as rel="sponsored noopener", with a plain
 * "Partner link" disclosure. The click is tracked (partner_gift_click, with
 * the card id and the kind as the label). Nothing about the card (name,
 * message, id) is sent to the partner: only the hashed sub-id and utm tags.
 */

const ICONS = { cake: Cake, flowers: Flower2 };

function ownerHere(cardId) {
    try {
        return !!(window.localStorage.getItem(`bgen_owner_${cardId}`) || window.localStorage.getItem(`bgen_edit_token_${cardId}`));
    } catch {
        return false;
    }
}

/** Today as 'YYYY-MM-DD' on this device (the owner's own calendar). */
function localToday() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function PartnerGiftCard({ page, placement = 'owner_dock' }) {
    // Decided once on the client, where the owner key and the device date live.
    const [offers] = useState(() => {
        if (typeof window === 'undefined' || !page?.id) return [];
        const list = configuredPartners();
        if (!list.length || !ownerHere(page.id) || !inPartnerWindow(page.birthdayDate, localToday())) return [];
        return list.map((offer) => ({ ...offer, href: partnerUrl(offer.baseUrl, { cardId: page.id, kind: offer.kind, placement }) }));
    });

    if (!offers.length) return null;

    const name = typeof page?.recipientName === 'string' ? page.recipientName.trim() : '';

    return (
        <section aria-label="Send a gift" className="bgc-panel rounded-2xl p-4">
            <p className="bgc-heading m-0 text-base font-bold leading-snug">
                Birthday soon? Send {offers.some((o) => o.kind === 'cake') ? 'a cake' : 'flowers'} too
            </p>
            <p className="bgc-muted m-0 mt-1 text-sm leading-snug">
                {name ? `Surprise ${name} with something real, delivered to their door.` : 'Something real, delivered to their door.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
                {offers.map((offer) => {
                    const Icon = ICONS[offer.kind] || Cake;
                    return (
                        <a
                            key={offer.kind}
                            href={offer.href}
                            target="_blank"
                            rel="sponsored noopener"
                            onClick={() => track('partner_gift_click', { cardId: page.id, label: offer.kind, path: '/b/[id]' })}
                            className="bgc-btn bgc-btn-ghost min-h-[44px] flex-1 basis-[9rem] px-4 text-sm"
                        >
                            <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                            {offer.label}
                            {offer.brand ? ` · ${offer.brand.name}` : ''}
                        </a>
                    );
                })}
            </div>
            <p className="bgc-muted m-0 mt-2.5 text-xs leading-snug">
                Partner link: we may earn a commission.
            </p>
        </section>
    );
}
