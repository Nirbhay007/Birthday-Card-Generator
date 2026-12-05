'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { captureAttribution, getAttributionSource } from '@/lib/attribution';
import { track } from '@/lib/track';

const LANDED_KEY = 'bgen-landed'; // sessionStorage: one page_land per tab session

/**
 * Records first-touch traffic attribution (UTM / `?ref=` / external referrer)
 * once per browser, before a client-side navigation can lose the query string.
 *
 * Mounted from the root layout, so a visitor who lands on `/` with
 * `?utm_source=instagram` and then browses (client-side) to a wish page or
 * starts a card still carries `utm:instagram` when the card is created.
 *
 * It also fires `page_land` once per tab session (the first marketing page
 * the visitor sees, labelled with their first-touch source or "direct"), the
 * missing top of the funnel. No query string, no name: path + label only.
 *
 * Recipient card views (`/b/...`) are deliberately skipped: the medium a
 * friend used to share a card says nothing about how *this* visitor found the
 * product, and tagging them with it would pollute acquisition data.
 */
export default function AttributionCapture() {
    const pathname = usePathname();

    useEffect(() => {
        try {
            if (!pathname || pathname.startsWith('/b/')) return;
            captureAttribution();
            let landed = false;
            try {
                landed = !!window.sessionStorage.getItem(LANDED_KEY);
                if (!landed) window.sessionStorage.setItem(LANDED_KEY, '1');
            } catch {
                // Storage blocked: fire anyway, but only from the first mount.
                landed = window.__bgenLanded === true;
                window.__bgenLanded = true;
            }
            if (!landed) track('page_land', { label: getAttributionSource() || 'direct' });
        } catch {
            // Attribution is best-effort; never break rendering for it.
        }
    }, [pathname]);

    return null;
}
