'use client';

import React, { useMemo, useSyncExternalStore } from 'react';

// Emoji balloons are card content (allowed on the card, never in chrome).
const THEME_BALLOONS = {
    royal: ['🎈', '✨', '👑', '💛', '🎈'],
    neon: ['🎈', '💫', '🎉', '✨'],
    midnight: ['🎈', '✨', '⭐', '🌟'],
    princess: ['🎈', '💖', '🌸', '🎀'],
    retro: ['🎈', '👾', '⭐', '🕹️'],
    sunset: ['🎈', '🧡', '✨', '🌟'],
    fun: ['🎈', '🎈', '🎉', '🥳', '🎈'],
    elegant: ['🎈', '✨', '🎈', '⭐'],
    holo: ['🎈', '💎', '✨', '🔮'],
    aurora: ['🎈', '✨', '🍀', '💫'],
    // Growth looks. Only emoji that have shipped since Android 7 / iOS 10
    // (no diya or lotus: older phones draw an empty box), and nothing scary.
    newyear: ['🎆', '✨', '🎇', '🎉', '⭐', '🎈'],
    christmas: ['🎄', '❄️', '⭐', '🎁', '🔔', '🎈'],
    diwali: ['🎆', '✨', '🧡', '🎇', '🌟', '🎈'],
    dino: ['🦖', '🎈', '🦕', '🥚', '🌴', '🎉'],
    space: ['🚀', '⭐', '🌙', '🛸', '🌟', '🎈'],
    superhero: ['💥', '⭐', '⚡', '🎈', '🌟', '💫'],
};

/**
 * matchMedia as an external store. The server snapshot is `initial`, so the
 * SSR output (and the first client render) never contains motion.
 */
const subscribers = new Map();
function subscribeTo(query) {
    if (!subscribers.has(query)) {
        subscribers.set(query, (onChange) => {
            let mq;
            try { mq = window.matchMedia(query); } catch { return () => { }; }
            mq.addEventListener('change', onChange);
            return () => mq.removeEventListener('change', onChange);
        });
    }
    return subscribers.get(query);
}

function useMedia(query, initial = false) {
    return useSyncExternalStore(
        subscribeTo(query),
        () => {
            try { return window.matchMedia(query).matches; } catch { return initial; }
        },
        () => initial,
    );
}

/**
 * CelebrationBackground({ theme, density, fixed, phase })
 *
 * Card mode (`fixed`): a viewport-fixed layer, so the balloons actually cross
 * the visible screen. 6 balloons on phones, 9 on desktop, each floating up
 * twice (a celebration, not a forever loop), plus soft accent sparkles while
 * the gift is still closed (`phase="gate"`). Motion starts false, so
 * reduced-motion users never see a flash of it.
 *
 * Card pages are the only user (marketing pages carry no emoji balloons), so
 * the layer is always viewport-fixed; `fixed` and `density` are accepted for
 * compatibility and ignored.
 */
export default function CelebrationBackground({ theme = 'elegant', phase = 'open' }) {
    const list = THEME_BALLOONS[theme] || THEME_BALLOONS.elegant;
    const reduced = useMedia('(prefers-reduced-motion: reduce)', true);
    const compact = useMedia('(max-width: 640px)', true);
    const motionOk = !reduced;

    const count = phase === 'gate' ? 3 : compact ? 6 : 9;

    const balloons = useMemo(() => Array.from({ length: count }).map((_, i) => ({
        id: i,
        left: (i * 37 + 9) % 92 + 2,
        delay: phase === 'gate' ? 0.6 + i * 2.2 : (i * 1.35) % 7.5,
        duration: 11 + ((i * 2.3) % 5),
        size: 26 + ((i * 7) % 16),
        sway: `${(i % 2 ? -1 : 1) * (10 + ((i * 5) % 14))}px`,
        emoji: list[i % list.length],
    })), [count, list, phase]);

    const sparkles = useMemo(() => Array.from({ length: 10 }).map((_, i) => ({
        id: i,
        left: (i * 41 + 11) % 96,
        top: (i * 29 + 7) % 82,
        size: 4 + ((i * 3) % 6),
        group: i % 2,
    })), []);

    if (!motionOk) return null;

    return (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true" style={{ contain: 'strict' }}>
            {phase === 'gate'
                ? [0, 1].map((g) => (
                    <div key={g} className={`bgc-sparkles${g ? ' is-b' : ''}`}>
                        {sparkles.filter((s) => s.group === g).map((s) => (
                            <span key={s.id} className="bgc-sparkle" style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size }} />
                        ))}
                    </div>
                ))
                : null}
            {balloons.map((b) => (
                <span
                    key={`${phase}-${b.id}`}
                    className="bgc-balloon select-none"
                    style={{
                        left: `${b.left}%`,
                        fontSize: b.size,
                        '--dur': `${b.duration}s`,
                        '--delay': `${b.delay}s`,
                        '--sway': b.sway,
                    }}
                >
                    {b.emoji}
                </span>
            ))}
        </div>
    );
}
