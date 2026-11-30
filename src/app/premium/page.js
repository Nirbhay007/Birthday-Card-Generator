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

function occasionOf(sp) {
    const raw = String(pickParam(sp, 'occasion') || 'birthday').toLowerCase();
    return OCCASIONS.includes(raw) ? raw : 'birthday';
}

async function resolve(searchParams) {
    return searchParams && typeof searchParams.then === 'function' ? await searchParams : searchParams || {};
}

export async function generateMetadata({ searchParams }) {
    const sp = await resolve(searchParams);
    const key = String(pickParam(sp, 'key') || '');

    // A gift link unfurls in WhatsApp: personal, warm, and never a price.
    if (KEY_RE.test(key)) {
        const to = clean(pickParam(sp, 'to'), 'you');
        const from = clean(pickParam(sp, 'from'), 'Someone', 60);
        const title = `${from} made something for you`;
        const description = 'Open it when you can smile freely.';
        const image = `/api/og?${new URLSearchParams({ name: to, theme: 'royal' }).toString()}`;
        return {
            title,
            description,
            alternates: { canonical: '/premium' },
            robots: { index: false, follow: false },
            openGraph: {
                title,
                description,
                url: `${baseUrl}/premium`,
                siteName: 'BirthdayGen',
                type: 'website',
                images: [{ url: image, width: 1200, height: 630, alt: `A surprise for ${to}` }],
            },
            twitter: { card: 'summary_large_image', title, description, images: [image] },
        };
    }

    const meta = OCC_META[occasionOf(sp)];
    const description = `${meta.lead} ${priceLine()}`;
    return {
        title: meta.title,
        description,
        alternates: { canonical: '/premium' },
        openGraph: {
            title: meta.title,
            description,
            url: `${baseUrl}/premium`,
            siteName: 'BirthdayGen',
            type: 'website',
            images: [{ url: '/api/og?name=Your+Person&theme=royal', width: 1200, height: 630, alt: 'BirthdayGen Love Letter Universe' }],
        },
        twitter: {
            card: 'summary_large_image',
            title: meta.title,
            description,
            images: ['/api/og?name=Your+Person&theme=royal'],
        },
    };
}

export default async function PremiumRoute({ searchParams }) {
    const sp = await resolve(searchParams);
    const pick = (k) => pickParam(sp, k);
    const to = clean(pick('to'), 'Aisha');
    const from = clean(pick('from'), 'Your Person', 60);
    const message = clean(pick('msg'), '', 800);
    const rawAge = parseInt(pick('age'), 10);
    const age = Number.isFinite(rawAge) && rawAge >= 1 && rawAge <= 120 ? rawAge : null;
    const occasion = occasionOf(sp);
    // Magic-link key: strict shape check before it ever reaches the client.
    const rawKey = String(pick('key') || '');
    const unlockKey = KEY_RE.test(rawKey) ? rawKey : null;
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
                        <SealGateStatic to={to} from={from} studio={!unlockKey} />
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
