'use client';

import { useEffect, useRef } from 'react';

/**
 * CelebrationSounds (VIP soundscape).
 *
 * Contract:
 *   <CelebrationSounds enabled={clientPage.ent.soundscape} theme={clientPage.theme} />
 *   Renders nothing visible. While `enabled`, listens on window for
 *     'bgen:moment'  CustomEvent  detail: { kind }
 *   and plays a short Web Audio effect for each kind lib/sfx.js knows
 *   (SFX_KINDS): 'open' | 'candles' | 'gift' | 'love', and the opening cues
 *   'whoosh' | 'paper' | 'land' | 'heartbeat' (party poppers, a cheering crowd,
 *   chimes, plus a look-specific accent such as dhol for Diwali or sleigh bells
 *   for Christmas). Cue-only kinds ('message', 'signoff') are ignored here.
 *   Silent when the card's music is muted (window.__bgenAudio / the
 *   'bgen:audio_state' event), when the tab is hidden, or before any user
 *   gesture has unlocked audio.
 *
 * Moments are dispatched by the recipient experience (BirthdayExperience,
 * CandleBlower, SecretGift) with:
 *   window.dispatchEvent(new CustomEvent('bgen:moment', { detail: { kind } }))
 *
 * Mount it as soon as the card page mounts (the gate stage included), not
 * after the gift opens: the sound engine is fetched on mount, and the first
 * tap on the page is what unlocks audio, so the 'open' moment can sound
 * inside that same tap.
 *
 * Mute rule: the chip in AudioPlayer publishes { present, playing }. Music
 * that is present but not playing means the recipient muted the card, so the
 * effects stay quiet too. If no music was ever playing yet, the first 'open'
 * waits up to 700 ms for the song to start (it begins inside the same tap
 * and publishes a moment later) before deciding it is muted. A card with no
 * music at all ({ present: false } or no player) still gets the effects.
 */

const FIRST_OPEN_GRACE_MS = 700;
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'];

export default function CelebrationSounds({ enabled = false, theme = 'royal' }) {
    const themeRef = useRef(theme);
    useEffect(() => {
        themeRef.current = theme;
    }, [theme]);

    useEffect(() => {
        if (!enabled || typeof window === 'undefined') return undefined;

        let sfx = null;
        let disposed = false;
        let graceTimer = 0;
        let everPlayed = !!window.__bgenAudio?.playing;
        import('@/lib/sfx')
            .then((mod) => {
                if (!disposed) sfx = mod;
            })
            .catch(() => { });

        const muted = () => {
            const state = window.__bgenAudio;
            return !!state && !!state.present && !state.playing;
        };

        // Only a real gesture may create or resume the AudioContext.
        const onGesture = () => {
            if (sfx && !sfx.isSfxReady()) sfx.unlockSfx();
        };

        const onAudioState = (e) => {
            if (e?.detail?.playing) everPlayed = true;
        };

        const play = (kind) => {
            if (!sfx || document.hidden) return;
            sfx.playMoment(kind, themeRef.current);
        };

        const onMoment = (e) => {
            const kind = e?.detail?.kind;
            if (!sfx || !sfx.SFX_KINDS.includes(kind) || document.hidden) return;
            // The moment may be dispatched inside the tap that opens the card.
            if (!sfx.isSfxReady()) sfx.unlockSfx();
            if (!muted()) {
                play(kind);
                return;
            }
            if (kind === 'open' && !everPlayed) {
                window.clearTimeout(graceTimer);
                graceTimer = window.setTimeout(() => {
                    if (!muted()) play(kind);
                }, FIRST_OPEN_GRACE_MS);
            }
        };

        // A recipient who switches to another app should not hear the tail.
        const onVisibility = () => {
            if (document.hidden) {
                window.clearTimeout(graceTimer);
                sfx?.stopSfx();
            }
        };

        window.addEventListener('bgen:moment', onMoment);
        window.addEventListener('bgen:audio_state', onAudioState);
        document.addEventListener('visibilitychange', onVisibility);
        GESTURES.forEach((name) => window.addEventListener(name, onGesture, { capture: true, passive: true }));
        return () => {
            disposed = true;
            window.clearTimeout(graceTimer);
            window.removeEventListener('bgen:moment', onMoment);
            window.removeEventListener('bgen:audio_state', onAudioState);
            document.removeEventListener('visibilitychange', onVisibility);
            GESTURES.forEach((name) => window.removeEventListener(name, onGesture, { capture: true }));
            sfx?.stopSfx();
        };
    }, [enabled]);

    return null;
}
