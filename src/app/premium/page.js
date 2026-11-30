// The cake (CandleBlower) and the audio button use the card styles; they
// load before premium.css, which refines them, as when they were global.
import '@/components/card/card-experience.css';
import './premium.css';
import PremiumPage from '@/components/premium/PremiumPage';
import SealGateStatic from '@/components/premium/SealGateStatic';
import ClientOnly from '@/components/ClientOnly';
import { PTHEME_IDS } from '@/components/premium/looks';
import { REL_IDS } from '@/components/premium/relationships';
import { TRACKS, PREMIUM_TRACKS } from '@/lib/music';
import { priceOf } from '@/lib/pricing';
import { getBreadcrumbSchema, getProductSchema, serializeJsonLd } from '@/lib/seo';

// The universe is driven by live searchParams and magic-link keys. Render
// dynamically so a paid link never meets a stale cached state.
export const dynamic = 'force-dynamic';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';
const KEY_RE = /^unlock_[0-9a-f]{48}$/;
const OCCASIONS = ['birthday', 'anniversary', 'valentine', 'friendship'];

function priceLine() {
    const inr = priceOf('universe', 'IN')?.label;
    const usd = priceOf('universe', 'INTL')?.label;
    return `Preview free. Unlock for ${inr} (${usd} outside India), one-time.`;
}

const OCC_META = {
    birthday: {
        title: 'Love Letter Universe for Birthdays. A Surprise They Will Replay',
        lead: 'A cinematic birthday surprise from the heart: a wax-sealed envelope, your letter, the reasons you cherish them, promises, a photo album, a short film and a candle wish.',
    },
    anniversary: {
        title: 'Love Letter Universe for Anniversaries. Celebrate Your Story',
        lead: 'A cinematic anniversary surprise: a wax-sealed envelope, your love letter, shared memories, renewed promises, a photo album and a short film.',
    },
    valentine: {
        title: 'Love Letter Universe for Valentine’s Day. For Your Person',
        lead: 'A cinematic Valentine’s surprise: a wax-sealed envelope, a tender love letter, the reasons you adore them, promises and a short film.',
    },
    friendship: {
        title: 'Love Letter Universe for Friends. For the One Who Has Your Back',
        lead: 'A cinematic friendship surprise: a wax-sealed envelope, an honest letter, your favourite memories, promises and a short film.',
    },
};

function pickParam(sp, k) {
    const v = sp?.[k];
    return Array.isArray(v) ? v[0] : v;
}

function clean(v, fallback, max = 40) {
    if (typeof v !== 'string' || !v.trim()) return fallback;
    return v.trim().slice(0, max);
}

// Links made before the names were required could carry the studio's old
// placeholder sender. It was never a real name: treat it as unknown.
const LEGACY_PLACEHOLDER_SENDER = 'your person';

function senderOf(sp) {
    const from = clean(pickParam(sp, 'from'), '', 60);
    return from.toLowerCase() === LEGACY_PLACEHOLDER_SENDER ? '' : from;
}

function occasionOf(sp) {
    const raw = String(pickParam(sp, 'occasion') || 'birthday').toLowerCase();
    return OCCASIONS.includes(raw) ? raw : 'birthday';
}

async function resolve(searchParams) {
    return searchParams && typeof searchParams.then === 'function' ? await searchParams : searchParams || {};
}

// Universe links carry names, the letter and (for gifts) an unlock key in
// the query. Requests from this page send only the origin as Referer, so
// none of that reaches third parties or request logs.
const REFERRER = 'strict-origin';

// The share image is the route's own opengraph-image.png / twitter-image.png
// (file-based metadata wins over anything set here): the wax-sealed letter
// on velvet, occasion-neutral and price-free, served as a static file. The
// generic /api/og card is a birthday card ("blow out the candles"), which an
// anniversary or Valentine's gift must never unfurl as.
export async function generateMetadata({ searchParams }) {
    const sp = await resolve(searchParams);
    const key = String(pickParam(sp, 'key') || '');

    // A gift link unfurls in WhatsApp: personal, warm, and never a price.
    if (KEY_RE.test(key)) {
        const from = senderOf(sp);
        const title = from ? `${from} made something for you` : 'Something was made just for you';
        const description = 'Open it when you can smile freely.';
        return {
            title,
            description,
            referrer: REFERRER,
            alternates: { canonical: '/premium' },
            robots: { index: false, follow: false },
            openGraph: {
                title,
                description,
                url: `${baseUrl}/premium`,
                siteName: 'BirthdayGen',
                type: 'website',
            },
            twitter: { card: 'summary_large_image', title, description },
        };
    }

    const meta = OCC_META[occasionOf(sp)];
    const description = `${meta.lead} ${priceLine()}`;
    return {
        title: meta.title,
        description,
        referrer: REFERRER,
        alternates: { canonical: '/premium' },
        openGraph: {
            title: meta.title,
            description,
            url: `${baseUrl}/premium`,
            siteName: 'BirthdayGen',
            type: 'website',
        },
        twitter: {
            card: 'summary_large_image',
            title: meta.title,
            description,
        },
    };
}

export default async function PremiumRoute({ searchParams }) {
    const sp = await resolve(searchParams);
    const pick = (k) => pickParam(sp, k);
    // Real names only: empty until the giver types them (the studio shows a
    // sample in the preview and asks for both before checkout).
    const to = clean(pick('to'), '');
    const from = senderOf(sp);
    const message = clean(pick('msg'), '', 800);
    const rawAge = parseInt(pick('age'), 10);
    const age = Number.isFinite(rawAge) && rawAge >= 1 && rawAge <= 120 ? rawAge : null;
    const occasion = occasionOf(sp);
    // Magic-link key: strict shape check before it ever reaches the client.
    const rawKey = String(pick('key') || '');
    const unlockKey = KEY_RE.test(rawKey) ? rawKey : null;
    // The buyer's way back into the studio (receipt "Edit your universe"
    // link): the key still has to verify for this recipient.
    const ownerEdit = !!unlockKey && ['1', 'true', 'yes'].includes(String(pick('edit') || '').toLowerCase());
    // Giver-authored content travelling inside magic links (JSON, validated).
    const parseReasons = (v) => {
        try {
            const a = JSON.parse(String(v || ''));
            if (!Array.isArray(a)) return [];
            return a
                .filter((r) => r && (r.t || r.d))
                .slice(0, 6)
                .map((r) => ({ t: String(r.t || '').slice(0, 40), d: String(r.d || '').slice(0, 160) }));
        } catch {
            return [];
        }
    };
    const parseVows = (v) => {
        try {
            const a = JSON.parse(String(v || ''));
            if (!Array.isArray(a)) return [];
            return a
                .filter((x) => typeof x === 'string' && x.trim())
                .slice(0, 3)
                .map((x) => x.trim().slice(0, 160));
        } catch {
            return [];
        }
    };
    const customReasons = parseReasons(pick('rs'));
    const customVows = parseVows(pick('vs'));
    const rawTheme = String(pick('theme') || 'midnight').toLowerCase();
    const initialPTheme = PTHEME_IDS.includes(rawTheme) ? rawTheme : 'midnight';
    const musicIds = [...PREMIUM_TRACKS.map((t) => t.id), ...TRACKS.map((t) => t.id), 'custom'];
    const rawMusic = String(pick('music') || 'beats').toLowerCase();
    const initialMusic = musicIds.includes(rawMusic) ? rawMusic : 'beats';
    const rawMusicUrl = clean(pick('musicUrl'), '', 600);
    const initialMusicUrl = rawMusicUrl && /^https?:\/\//.test(rawMusicUrl) ? rawMusicUrl : null;
    const initialMusicName = clean(pick('musicName'), '', 80);
    const rawRel = String(pick('for') || '').toLowerCase();
    const initialRel = REL_IDS.includes(rawRel) ? rawRel : '';
    const rawPhoto = clean(pick('photo') || pick('photoUrl'), '', 600);
    const initialPhotoUrl = rawPhoto && (/^https?:\/\//.test(rawPhoto) || rawPhoto.startsWith('/')) ? rawPhoto : null;
    // Memory album photos (JSON array travelling in magic links, validated).
    const parsePics = (v) => {
        try {
            const a = JSON.parse(String(v || ''));
            if (!Array.isArray(a)) return [];
            return a
                .filter((p) => typeof p === 'string' && (/^https?:\/\//.test(p) || p.startsWith('/')))
                .slice(0, 12)
                .map((p) => p.slice(0, 600));
        } catch {
            return [];
        }
    };
    const initialPics = parsePics(pick('pics'));
    // ?gift=1 only previews the recipient view for an owner who is already
    // unlocked on this device; it never unlocks anything by itself.
    const giftPreview = ['1', 'true', 'yes'].includes(String(pick('gift') || '').toLowerCase());
    const fromBuilder = ['1', 'true', 'yes'].includes(String(pick('fromBuilder') || '').toLowerCase());
    const rawMode = String(pick('mode') || '').toLowerCase();
    const initialMode = ['cinema', 'keepsake'].includes(rawMode) ? rawMode : customReasons.length || customVows.length ? 'keepsake' : 'cinema';

    // A client-side navigation to other params (the "Continue your universe"
    // banner, occasion links) must start a fresh studio, not keep old state.
    const viewKey = Object.keys(sp)
        .sort()
        .map((k) => `${k}=${String(pick(k) ?? '')}`)
        .join('&');

    const breadcrumbs = getBreadcrumbSchema(baseUrl, [
        { name: 'Home', url: '/' },
        { name: 'Love Letter Universe', url: '/premium' },
    ]);
    const productSchema = getProductSchema(baseUrl);

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }} />
            {/* Gift links are private (noindex) and never carry a price. */}
            {!unlockKey ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(productSchema) }} /> : null}
            <ClientOnly
                fallback={
                    <main className="prm-main" data-ptheme={initialPTheme}>
                        <SealGateStatic to={to} from={from} studio={!unlockKey || ownerEdit} />
                    </main>
                }
            >
                <PremiumPage
                    key={viewKey}
                    to={to}
                    from={from}
                    message={message}
                    age={age}
                    occasion={occasion}
                    unlockKey={unlockKey}
                    ownerEdit={ownerEdit}
                    customReasons={customReasons}
                    customVows={customVows}
                    initialPTheme={initialPTheme}
                    initialMusic={initialMusic}
                    initialMusicUrl={initialMusicUrl}
                    initialMusicName={initialMusicName}
                    initialRel={initialRel}
                    initialPhotoUrl={initialPhotoUrl}
                    initialPics={initialPics}
                    giftPreview={giftPreview}
                    initialMode={initialMode}
                    fromBuilder={fromBuilder}
                />
            </ClientOnly>
        </>
    );
}
