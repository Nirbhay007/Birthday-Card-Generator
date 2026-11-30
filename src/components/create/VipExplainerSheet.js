'use client';

import { useState } from 'react';
import { Check } from 'lucide-react';
import { PLANS } from '@/lib/pricing';
import { FREE_PHOTO_LIMIT } from '@/lib/entitlements';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import Segmented from '@/components/ui/Segmented';
import { Price } from '@/components/ui/Price';
import CardPreview from '@/components/card-preview/CardPreview';
import TrustRow from '@/components/pricing/TrustRow';
import { PlanGlyph } from '@/components/pricing/PlanCard';
import { photoSrc, PREVIEW_OPTIONS } from './DesktopPreview';

/**
 * VipExplainerSheet({ open, onClose, data, onCommit })
 *
 * Velvet room (DESIGN.md §3). Opened from the photo-cap banner: their own
 * card in free and VIP versions, the five VIP outcomes, the price and the
 * trust row. Nothing is paid here: 'Create now, unlock next' records the
 * intent and sends them back to Generate (onCommit).
 */
export default function VipExplainerSheet({ open, onClose, data, onCommit }) {
    const [variant, setVariant] = useState('paid');
    const photos = (data?.photos || []).map(photoSrc).filter(Boolean);
    const count = photos.length;
    const name = (data?.recipientName || '').trim();
    const paid = variant === 'paid';

    return (
        <Sheet
            open={open}
            onClose={onClose}
            tone="velvet"
            size="md"
            labelledBy="vip-explainer-title"
            describedBy="vip-explainer-sub"
            closeLabel="Close VIP details"
            footer={(
                <div className="flex flex-col gap-2 pb-1">
                    <Button variant="vip" size="lg" fullWidth onClick={onCommit}>
                        Create now, unlock next
                    </Button>
                    <p className="text-center text-sm text-velvet-muted">Nothing to pay now. Your card is created free first.</p>
                </div>
            )}
        >
            <div className="pb-3">
                <div className="flex items-center gap-2 pr-12">
                    <PlanGlyph plan="vip" className="text-flame" />
                    <span className="eyebrow-velvet">VIP</span>
                </div>
                <h2 id="vip-explainer-title" className="mt-2 pr-10 font-display text-display-m text-velvet-ink [text-wrap:balance]">
                    Keep all {count} photos on {name ? `${name}’s` : 'their'} card
                </h2>
                <p id="vip-explainer-sub" className="mt-2 text-[15px] leading-relaxed text-velvet-muted [text-wrap:pretty]">
                    Free cards show {FREE_PHOTO_LIMIT} photos. The other {Math.max(0, count - FREE_PHOTO_LIMIT)} are saved and switch on the moment you unlock VIP.
                </p>

                <div className="mt-5 grid grid-cols-1 items-start gap-5 sm:grid-cols-[auto_1fr]">
                    <div className="flex flex-col items-center gap-3">
                        <Segmented
                            options={PREVIEW_OPTIONS}
                            value={variant}
                            onChange={setVariant}
                            ariaLabel="VIP explainer preview"
                            tone="velvet"
                            className="w-full max-w-[260px]"
                        />
                        <CardPreview
                            theme={data?.theme}
                            name={name || 'Their name'}
                            sender={(data?.senderName || '').trim()}
                            message={(data?.message || '').trim()}
                            age={data?.age || null}
                            photos={photos}
                            variant={paid ? 'paid' : 'free'}
                            mode="full"
                            size="md"
                            ribbon={paid ? 'vip' : null}
                            crown={paid}
                            lockedCount={paid ? 0 : Math.max(0, count - FREE_PHOTO_LIMIT)}
                        />
                    </div>

                    <div>
                        <p className="flex items-baseline gap-2">
                            <span className="font-display text-[2.5rem] font-extrabold leading-none text-velvet-ink">
                                <Price tier="card_vip" />
                            </span>
                            <span className="text-sm text-velvet-muted">one-time, for this card</span>
                        </p>
                        <ul className="mt-4 flex flex-col gap-2.5">
                            {PLANS.vip.outcomes.map((line) => (
                                <li key={line} className="flex items-start gap-2.5 text-[15px] leading-snug text-velvet-ink">
                                    <Check size={18} strokeWidth={1.75} aria-hidden="true" className="mt-px shrink-0 text-gold-300" />
                                    {line}
                                </li>
                            ))}
                        </ul>
                        <TrustRow tone="velvet" compact className="mt-5" />
                    </div>
                </div>
            </div>
        </Sheet>
    );
}

export { VipExplainerSheet };
