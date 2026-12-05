import { NextResponse } from 'next/server';
import { listWishEntries } from '@/content/wishes/index';

export const dynamic = 'force-static';
export const revalidate = 86400;

const PER_HUB = 8;

/**
 * The wish picker's data: eight wishes per approved English hub, so the
 * create form (WishInspirationModal) does not bundle the whole library.
 * [{ slug, nav, wishes: [{ id, text }] }], fetched when the picker opens.
 * The eight are taken round-robin across the hub's sections (the first wish of
 * each section, then the second of each...), so the picker covers every tone.
 */
export function GET() {
    const hubs = listWishEntries('en', { live: true }).map((entry) => {
        const bySection = (entry.sections || []).map((section) => section.wishes.map((w) => ({ id: w.id, text: w.text })));
        const picked = [];
        for (let round = 0; picked.length < PER_HUB; round += 1) {
            let any = false;
            for (const list of bySection) {
                if (round < list.length && picked.length < PER_HUB) {
                    picked.push(list[round]);
                    any = true;
                }
            }
            if (!any) break;
        }
        return { slug: entry.slug, nav: entry.nav, wishes: picked };
    });
    return NextResponse.json(hubs, {
        headers: { 'Cache-Control': 'public, max-age=3600, s-maxage=86400' },
    });
}
