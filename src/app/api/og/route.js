import { THEME_BG, OG_PLAN_LABEL, OG_OCCASION_HEADING, normalizeOgInput, ogStorageKey, ogPublicUrl } from '@/lib/og';


const IMMUTABLE_CACHE = 'public, immutable, no-transform, max-age=31536000, s-maxage=31536000';
// A plan-framed preview that is not stored yet falls back to the card's plain
// stored image. Cache that hop briefly so the framed image takes over once
// it has been pre-rendered.
const SHORT_CACHE = 'public, no-transform, max-age=300, s-maxage=3600';
// The generic default.png is a stand-in for an image that is still being
// pre-rendered (src/lib/og-warm.js), so it must never be cached for long:
// a crawler that pins it keeps showing the generic card after the real one
// exists. Not `immutable`; the worker also caps its edge copy at this s-maxage.
const DEFAULT_FALLBACK_CACHE = 'public, no-transform, max-age=60, s-maxage=60';

// Upper bound on the R2 existence probe. If storage is slow or unreachable we
// would rather render the image (correct, just slower) than stall the crawler.
const PROBE_TIMEOUT_MS = 1500;

const GOLD = '#F2C14E';
const INK = '#1C1917';

async function probe(url) {
    if (!url) return false;
    try {
        const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
        return res.ok;
    } catch {
        return false;
    }
}

function redirect(location, cacheControl) {
    return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': cacheControl } });
}

export async function GET(request) {
    try {
        const { searchParams } = new URL(request.url);
        const input = normalizeOgInput(searchParams);
        const [bg1, bg2, fg, accentRaw] = THEME_BG[input.theme] || THEME_BG.fun;
        const accent = accentRaw || fg;
        const paid = !!input.plan;

        // Internal pre-render hook, used by src/lib/og-warm.js. Only an
        // authorised warm request is allowed to boot Satori + resvg; every
        // other caller gets a redirect to a PNG that is already in R2.
        // Without this the warmer would follow the redirect below and store
        // the generic default image under a card's own key, permanently.
        const warmSecret = (process.env.CRON_SECRET || '').trim();
        const isWarmRender =
            searchParams.get('warm') === '1' &&
            warmSecret.length > 0 &&
            request.headers.get('authorization') === `Bearer ${warmSecret}`;

        if (!isWarmRender) {
            // Fast path. Cards are rendered once and stored in R2; every later
            // unfurl (from any region) is served that static object by
            // Cloudflare's CDN. Redirecting avoids booting Satori + resvg here,
            // which is where ~1.2s of CPU per cold render was going.
            const storedUrl = ogPublicUrl(ogStorageKey(input));
            if (storedUrl && (await probe(storedUrl))) {
                return redirect(storedUrl, IMMUTABLE_CACHE);
            }

            // A gold-framed (plan) preview that has not been stored yet: use
            // the same card's plain stored image before the generic default.
            if (paid) {
                const plainUrl = ogPublicUrl(ogStorageKey({ ...input, plan: '' }));
                if (plainUrl && (await probe(plainUrl))) {
                    return redirect(plainUrl, SHORT_CACHE);
                }
            }

            // Fast fallback path: When a custom card image has not been pre-rendered into R2,
            // redirect to the pre-rendered default preview image.
            // Booting Satori / resvg WASM on Cloudflare Workers Free exceeds the 10ms CPU limit.
            const defaultOgUrl = ogPublicUrl('og/v1/default.png');
            if (defaultOgUrl) {
                return redirect(defaultOgUrl, DEFAULT_FALLBACK_CACHE);
            }
        }

        // Slow path: an authorised warm request, or local dev without R2.
        const { ImageResponse } = await import('next/og');

        const planLabel = OG_PLAN_LABEL[input.plan] || '';
        // Occasion cards say their own line and never mention candles or an age.
        const occasion = input.occasion;
        const heading = (occasion && OG_OCCASION_HEADING[occasion]) || 'Happy Birthday';
        const surprise = occasion ? 'surprise' : 'birthday surprise';
        const badge = paid
            ? `A ${planLabel} surprise for ${input.name}`
            : input.sender
                ? `A ${surprise} from ${input.sender}`
                : `You have a ${surprise}`;
        const footer = occasion
            ? 'Tap to open your surprise'
            : input.age
                ? `Turning ${input.age} · Tap to open and blow out the candles`
                : 'Tap to open and blow out the candles';
        const nameSize = input.name.length > 14 ? 92 : input.name.length > 9 ? 112 : 132;

        return new ImageResponse(
            (
                <div
                    style={{
                        display: 'flex',
                        width: '100%',
                        height: '100%',
                        backgroundColor: bg1,
                        backgroundImage: `radial-gradient(circle at 50% -10%, ${bg2}, ${bg1} 70%)`,
                        fontFamily: 'system-ui, -apple-system, sans-serif',
                        padding: paid ? 28 : 0,
                    }}
                >
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: '100%',
                            height: '100%',
                            padding: '40px 64px',
                            borderRadius: paid ? 28 : 0,
                            border: paid ? `3px solid ${GOLD}` : 'none',
                            boxShadow: paid ? 'inset 0 0 0 10px rgba(242, 193, 78, 0.12)' : 'none',
                        }}
                    >
                        {/* Gift mark: bow, lid, box and a ribbon in the background colour. */}
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 22 }}>
                            <div style={{ display: 'flex', gap: 6, marginBottom: -2 }}>
                                <div style={{ display: 'flex', width: 26, height: 18, borderRadius: 12, border: `5px solid ${paid ? GOLD : accent}`, transform: 'rotate(-18deg)' }} />
                                <div style={{ display: 'flex', width: 26, height: 18, borderRadius: 12, border: `5px solid ${paid ? GOLD : accent}`, transform: 'rotate(18deg)' }} />
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'center', width: 100, height: 24, borderRadius: 7, backgroundColor: paid ? GOLD : accent }}>
                                <div style={{ display: 'flex', width: 14, height: '100%', backgroundColor: bg1, opacity: 0.85 }} />
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'center', width: 86, height: 54, marginTop: 4, borderRadius: 9, backgroundColor: paid ? GOLD : accent, opacity: 0.88 }}>
                                <div style={{ display: 'flex', width: 14, height: '100%', backgroundColor: bg1, opacity: 0.85 }} />
                            </div>
                        </div>

                        <div
                            style={{
                                display: 'flex',
                                fontSize: 28,
                                fontWeight: 700,
                                letterSpacing: 1,
                                color: paid ? INK : fg,
                                backgroundColor: paid ? GOLD : 'rgba(127, 127, 127, 0.14)',
                                padding: '10px 26px',
                                borderRadius: 9999,
                            }}
                        >
                            {badge}
                        </div>

                        <div
                            style={{
                                display: 'flex',
                                fontSize: 64,
                                fontWeight: 800,
                                color: fg,
                                marginTop: 26,
                                lineHeight: 1.05,
                                letterSpacing: -1,
                            }}
                        >
                            {heading}
                        </div>

                        <div
                            style={{
                                display: 'flex',
                                fontSize: nameSize,
                                fontWeight: 900,
                                color: accent,
                                marginTop: 6,
                                lineHeight: 1.02,
                                letterSpacing: -2,
                                textAlign: 'center',
                            }}
                        >
                            {input.name}
                        </div>

                        <div
                            style={{
                                display: 'flex',
                                fontSize: 30,
                                fontWeight: 600,
                                color: fg,
                                marginTop: 28,
                                opacity: 0.82,
                            }}
                        >
                            {footer}
                        </div>
                    </div>
                </div>
            ),
            {
                width: 1200,
                height: 630,
                headers: {
                    'Cache-Control': IMMUTABLE_CACHE,
                },
            }
        );
    } catch (e) {
        return new Response(`OG error: ${e?.message || 'unknown'}`, { status: 500 });
    }
}
