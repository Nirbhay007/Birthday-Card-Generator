'use client';

import dynamic from 'next/dynamic';
import Sheet from '@/components/ui/Sheet';
import FlameSpinner from '@/components/ui/FlameSpinner';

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
 * Owner-only (Premiere / Group cards): midnight reveal, voice note and secret
 * gift, edited in place with WP5's PremiereSetup.
 * onSaved({ field, value }) lets the card update without a reload.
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
                </div>
            </div>
        </Sheet>
    );
}
