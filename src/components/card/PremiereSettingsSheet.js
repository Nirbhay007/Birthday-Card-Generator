'use client';

import dynamic from 'next/dynamic';
import Sheet from '@/components/ui/Sheet';
import FlameSpinner from '@/components/ui/FlameSpinner';
import SocialSettings from '@/components/social/owner/SocialSettings';
import { PARTY_LIVE, REACTIONS_LIVE } from '@/lib/features';

const PremiereSetup = dynamic(() => import('@/components/upsell/PremiereSetup'), {
    ssr: false,
    loading: () => (
        <div className="grid min-h-[220px] place-items-center">
            <FlameSpinner size={24} tone="gold" label="Loading Premiere settings" />
        </div>
    ),
});

/**
 * PremiereSettingsSheet({ open, onClose, page, initial, onSaved })
 * Owner-only (Premiere / Group cards): midnight reveal, voice note, secret
 * gift and the night sky they were born under, edited in place with
 * PremiereSetup, then the reaction and live-party switches (SocialSettings,
 * only while one of those features is live; with both off it is not mounted, so
 * it never calls a route that would not answer).
 * `initial` is { voiceUrl, revealAt, secretGift, born, age }.
 * onSaved({ field, value }) lets the card update without a reload; PremiereSetup
 * reports voiceUrl / revealAt / secretGift / born, SocialSettings 'social'.
 */
export default function PremiereSettingsSheet({ open, onClose, page, initial, onSaved }) {
    return (
        <Sheet open={open} onClose={onClose} labelledBy="bgc-premiere-settings-title" tone="velvet" size="md" closeLabel="Close Premiere settings">
            <div className="px-5 pb-2 pt-6 sm:px-7">
                <p className="eyebrow-velvet m-0">Premiere</p>
                <h2 id="bgc-premiere-settings-title" className="m-0 mt-1 font-display text-display-m text-velvet-ink">
                    Premiere settings
                </h2>
                <p className="m-0 mt-2 text-[15px] text-velvet-muted">
                    Changes apply to {page?.recipientName ? `${page.recipientName}'s` : 'this'} card right away, on the same link.
                </p>
                <div className="mt-4">
                    <PremiereSetup
                        pageId={page?.id}
                        birthdayDate={page?.birthdayDate || null}
                        initial={initial}
                        onSaved={onSaved}
                        tone="velvet"
                        embedded
                    />
                    {REACTIONS_LIVE || PARTY_LIVE ? (
                        <SocialSettings page={page} onSaved={onSaved} tone="velvet" className="mt-6" />
                    ) : null}
                </div>
            </div>
        </Sheet>
    );
}
