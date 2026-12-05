import { ImageResponse } from 'next/og';

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = 'image/png';

const PAPER = '#FAF9F7';
const INK = '#1C1917';
const MUTED = '#57534E';
const BRAND = '#C5401A';

/**
 * The share image of a tool page, drawn once at build time (the segments'
 * opengraph-image.js and twitter-image.js both call it, so the static file is
 * served from storage with no runtime work). Latin text and the default font
 * only. `title` and `line` are fixed strings per tool, never user input.
 */
export function renderToolOg({ title, line }) {
    return new ImageResponse(
        (
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    width: '100%',
                    height: '100%',
                    backgroundColor: PAPER,
                    padding: '64px 80px',
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                }}
            >
                <div style={{ display: 'flex', fontSize: 28, fontWeight: 700, letterSpacing: 4, color: BRAND, textTransform: 'uppercase' }}>
                    Free tool
                </div>
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <div style={{ display: 'flex', width: 96, height: 6, backgroundColor: BRAND, borderRadius: 6 }} />
                    <div style={{ display: 'flex', marginTop: 32, fontSize: 104, fontWeight: 800, lineHeight: 1.02, letterSpacing: -3, color: INK }}>
                        {title}
                    </div>
                    <div style={{ display: 'flex', marginTop: 28, fontSize: 38, fontWeight: 500, lineHeight: 1.25, color: MUTED }}>
                        {line}
                    </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', fontSize: 34, fontWeight: 800, color: INK }}>BirthdayGen</div>
                    <div style={{ display: 'flex', fontSize: 28, fontWeight: 500, color: MUTED }}>Private. Works on your device.</div>
                </div>
            </div>
        ),
        { ...OG_SIZE },
    );
}
