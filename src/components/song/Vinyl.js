import './song-player.css';

/**
 * Vinyl({ initial, playing = false, size = 220, arm = null, spinup = false, drop = false, className })
 *
 * The record: a dark disc with grooves, a lit label (the card's accent on a
 * card, VU amber in the studio) and, in the studio, a tonearm.
 *   playing  the disc turns at 33⅓ rpm (6 s a turn on low-tier phones) and stops
 *            where it is when paused; none of it moves under prefers-reduced-motion
 *   arm      'up' | 'down' | null: draws the tonearm lifted or resting
 *   spinup   the first turns ramp up to speed (the needle-drop moment)
 *   drop     with arm 'down', the needle falls, bounces and settles once
 * Decorative: aria-hidden. All CSS (no canvas, no library), so it is safe on a
 * card page.
 */
export default function Vinyl({ initial = '', playing = false, size = 220, arm = null, spinup = false, drop = false, className = '' }) {
    const mark = Array.from(String(initial || '')).slice(0, 1).join('').toUpperCase();
    return (
        <div
            className={`sg-vinyl ${className}`.trim()}
            data-song-vinyl=""
            data-playing={playing ? 'true' : 'false'}
            data-arm={arm || undefined}
            data-spinup={spinup ? 'true' : undefined}
            data-drop={drop ? 'true' : undefined}
            style={{ '--sg-vinyl': `${size}px` }}
            aria-hidden="true"
        >
            <div className="sg-vinyl-disc">
                <div className="sg-vinyl-label">{mark ? <span>{mark}</span> : null}</div>
            </div>
            {arm ? (
                <svg className="sg-arm" viewBox="0 0 100 140" focusable="false">
                    <circle cx="80" cy="16" r="11" fill="#2A3040" stroke="#4A5266" strokeWidth="2" />
                    <circle cx="80" cy="16" r="4" fill="#9AA3B2" />
                    <path d="M80 16 L46 108" stroke="#C9CDD6" strokeWidth="4.5" strokeLinecap="round" fill="none" />
                    <rect x="36" y="104" width="20" height="14" rx="3" transform="rotate(-20 46 111)" fill="#E8E2D6" />
                    <circle cx="42" cy="124" r="2.2" fill="#FFB547" />
                </svg>
            ) : null}
        </div>
    );
}

export { Vinyl };
