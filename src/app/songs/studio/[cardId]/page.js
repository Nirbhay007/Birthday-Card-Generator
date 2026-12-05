import { notFound } from 'next/navigation';
import Studio from '@/components/song/Studio';
import { SONGS_LIVE } from '@/lib/features';

// The studio is the owner's private workspace for one card: rendered per
// request, never cached, never indexed. Requests from it send only the origin
// as Referer, so the card id never reaches a third party (the music files and
// Razorpay are same-origin or opened by script).
export const dynamic = 'force-dynamic';

export const metadata = {
    title: 'Their song',
    referrer: 'strict-origin',
    robots: { index: false, follow: false },
};

const CARD_ID_RE = /^[a-z0-9]{20,40}$/i;

function pickParam(sp, key) {
    const value = sp?.[key];
    return Array.isArray(value) ? value[0] : value;
}

export default async function SongStudioPage({ params, searchParams }) {
    const { cardId } = await params;
    const sp = (await searchParams) || {};
    if (!SONGS_LIVE || !CARD_ID_RE.test(cardId)) notFound();
    return <Studio cardId={cardId} from={String(pickParam(sp, 'from') || '')} />;
}
