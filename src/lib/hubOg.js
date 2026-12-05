/**
 * Share images of the content hubs (wish hubs, occasion hubs, the /hi and
 * /hinglish landings, the free tools).
 *
 * Every hub segment has an opengraph-image.js and a twitter-image.js that call
 * renderHubOg() with a spec from this file. They are file-convention images, so
 * Next builds them once at build time and serves the PNG as a static asset: no
 * Satori or resvg runs when a link is unfurled (the dynamic /api/og route stays
 * for cards). Text is Latin only, because Satori cannot shape Devanagari:
 * "Birthday Wishes for Sister in Hindi", never the Hindi title.
 *
 *   export default async function Image({ params }) {
 *       const { slug } = await params;
 *       return renderHubOg(wishOgSpec('en', slug));
 *   }
 *
 * Server only.
 */
import { getOccasionEntry } from '@/content/occasions/index';
import { fillEntry, isRenderable, wishCount } from '@/content/schema';
import { getWishEntry } from '@/content/wishes/index';
import { THEME_BG } from './og';
import { OCCASIONS } from './occasions';
import { SITE_URL } from './site';

export const HUB_OG_SIZE = { width: 1200, height: 630 };
export const HUB_OG_CONTENT_TYPE = 'image/png';

const BRAND = 'BirthdayGen';
const LATIN_TEXT = /^[ -~ -ɏ‘-”–•·]+$/;
const LANG_TAIL = { en: '', hi: ' in Hindi', hinglish: ' in English Text' };
const WISH_SPECIALS = { shayari: 'Birthday Shayari', 'with-name': 'Birthday Wishes with Name' };

/** The text if Satori can draw all of it (Latin), else null. */
function latinOnly(text) {
    const value = typeof text === 'string' ? text.trim() : '';
    return value && LATIN_TEXT.test(value) ? value : null;
}

function titleCase(slug) {
    return String(slug).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function host() {
    try {
        return new URL(SITE_URL).host;
    } catch {
        return '';
    }
}

/**
 * Render a hub share image (1200 x 630 PNG).
 * spec: { title, subtitle?, kicker?, theme? }; theme is a card look id (THEME_BG), default 'fun'.
 */
export async function renderHubOg({ title, subtitle = '', kicker = '', theme = 'fun' }) {
    const { ImageResponse } = await import('next/og');
    const [bg1, bg2, fg, accentRaw] = THEME_BG[theme] || THEME_BG.fun;
    const accent = accentRaw || fg;
    const text = String(title || BRAND);
    const titleSize = text.length > 56 ? 62 : text.length > 38 ? 74 : text.length > 22 ? 88 : 104;

    return new ImageResponse(
        (
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    width: '100%',
                    height: '100%',
                    padding: '56px 72px',
                    backgroundColor: bg1,
                    backgroundImage: `radial-gradient(circle at 50% -10%, ${bg2}, ${bg1} 70%)`,
                    color: fg,
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                }}
            >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                        <div style={{ display: 'flex', width: 40, height: 40, borderRadius: 10, backgroundColor: accent, marginRight: 16 }} />
                        <div style={{ display: 'flex', fontSize: 34, fontWeight: 800, letterSpacing: -0.5 }}>{BRAND}</div>
                    </div>
                    {kicker ? (
                        <div
                            style={{
                                display: 'flex',
                                fontSize: 28,
                                fontWeight: 700,
                                padding: '10px 26px',
                                borderRadius: 9999,
                                backgroundColor: 'rgba(127, 127, 127, 0.16)',
                            }}
                        >
                            {kicker}
                        </div>
                    ) : null}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <div style={{ display: 'flex', fontSize: titleSize, fontWeight: 900, lineHeight: 1.06, letterSpacing: -2, color: fg }}>
                        {text}
                    </div>
                    {subtitle ? (
                        <div style={{ display: 'flex', fontSize: 38, fontWeight: 600, marginTop: 28, color: accent }}>{subtitle}</div>
                    ) : null}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 28, fontWeight: 600, opacity: 0.8 }}>
                    <div style={{ display: 'flex' }}>Free card maker. No signup.</div>
                    <div style={{ display: 'flex' }}>{host()}</div>
                </div>
            </div>
        ),
        { ...HUB_OG_SIZE },
    );
}

/** Spec of a wish hub ('en' | 'hi' | 'hinglish', slug). A missing or placeholder hub gets a generic image. */
export function wishOgSpec(lang, slug) {
    const entry = getWishEntry(lang, slug);
    const english = getWishEntry('en', slug);
    const renderable = isRenderable(entry);
    const n = renderable ? wishCount(entry) : 0;
    let title = renderable && lang !== 'hi' ? latinOnly(fillEntry(entry).h1) : null;
    if (!title) {
        const name = latinOnly(english?.nav) || titleCase(slug);
        title = `${WISH_SPECIALS[slug] || `Birthday Wishes for ${name}`}${LANG_TAIL[lang] || ''}`;
    }
    return {
        kicker: lang === 'hi' ? 'Hindi' : lang === 'hinglish' ? 'Hinglish' : 'Birthday wishes',
        title,
        subtitle: n ? `${n} wishes to copy and send` : 'Wishes to copy and send',
        theme: entry?.preview?.theme || entry?.generator?.theme || 'fun',
    };
}

/** Spec of an occasion hub. */
export function occasionOgSpec(lang, id) {
    const entry = getOccasionEntry(lang, id);
    const renderable = isRenderable(entry);
    const n = renderable ? wishCount(entry) : 0;
    const name = OCCASIONS[id]?.name || latinOnly(entry?.nav) || titleCase(id);
    return {
        kicker: lang === 'hi' ? 'Hindi' : lang === 'hinglish' ? 'Hinglish' : 'Occasion wishes',
        title: `${name} ${id === 'anniversary' ? 'Messages' : 'Wishes'}${LANG_TAIL[lang] || ''}`,
        subtitle: n ? `${n} messages to copy and send` : 'Messages to copy and send',
        theme: entry?.preview?.theme || entry?.generator?.theme || 'fun',
    };
}

/** Specs of the pages that have no entry of their own: the /wishes and /occasions indexes and the two landings. */
export const INDEX_OG_SPECS = {
    wishes: { kicker: 'Wishes library', title: 'Birthday Wishes, Quotes and Messages', subtitle: 'Copy one, or turn it into a free card', theme: 'fun' },
    occasions: { kicker: 'Occasions', title: 'Festival and Occasion Wishes', subtitle: 'Messages to copy and send', theme: 'royal' },
    hi: { kicker: 'Hindi', title: 'Birthday Wishes in Hindi', subtitle: 'Shubhkamnayein, shayari and messages to copy', theme: 'fun' },
    hinglish: { kicker: 'Hinglish', title: 'Birthday Wishes in English Text', subtitle: 'Hinglish wishes and shayari to copy', theme: 'fun' },
};
