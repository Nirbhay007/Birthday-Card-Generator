'use client';

import '@/app/premium/premium.css';
import React, { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import {
    Download,
    Heart,
    Lock,
    Maximize2,
    Minimize2,
    Pause,
    Play,
    RotateCcw,
    ScrollText,
    SkipBack,
    SkipForward,
    Volume2,
    VolumeX,
    X,
} from 'lucide-react';
import CinemaCanvas from './CinemaCanvas';
import CandleBlower from '@/components/CandleBlower';
import { BIRTHDAY_OPENED_EVENT } from '@/lib/music';
import { track } from '@/lib/track';
import { useBackToClose } from '@/hooks/useBackToClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useScrollLock } from '@/hooks/useScrollLock';
import { getFilmCopy, fill } from './occasions';
import { Monogram } from './SealGateStatic';

const SCENE_DURATIONS = [6500, 7500, 8500, 12000]; // ms per scene
const AUDIO_STATE_EVENT = 'bgen:audio_state';
const NO_AUDIO = { present: false, playing: false };

// The card's AudioPlayer publishes { present, playing } (window.__bgenAudio +
// the event). The film has no sound of its own: the song is its soundtrack.
const subscribeAudio = (onChange) => {
    window.addEventListener(AUDIO_STATE_EVENT, onChange);
    return () => window.removeEventListener(AUDIO_STATE_EVENT, onChange);
};
const readAudio = () => window.__bgenAudio || NO_AUDIO;
const SCENE_NAMES = ['Overture', 'The memory', 'Heartstrings', 'The wish'];
const I = { strokeWidth: 1.75, 'aria-hidden': true };

/**
 * InstantCinemaPlayer: a four-scene, story-style film starring the recipient.
 *
 * Props (frozen, see sharedContracts §14): to, from, photoUrl, quote, letter,
 * age, theme, unlocked, giftMode, onUnlock, onSaveKeepsake, onCloseToScroll,
 * onClose. New optional: unlockLabel (curtain CTA text; defaults to the
 * region-aware universe price), occasion ('birthday' by default), trackPath.
 *
 * - Teaser (not unlocked, not giftMode): scenes 1–2, then the curtain. The
 *   curtain never renders once unlocked or in giftMode.
 * - A modal dialog: role=dialog, aria-modal, focus trap, Escape closes, focus
 *   returns to the trigger, page scroll is locked.
 * - Motion is CSS (transform/opacity), keyed per scene; reduced motion gets
 *   still frames. The canvas pauses when the tab is hidden.
 * - The soundtrack is the card's own music (AudioPlayer keeps playing; the
 *   film never ducks it). The mute button mirrors and drives that player, and
 *   is hidden when the card has none (music 'off').
 * - Back (phone gesture) closes the film instead of leaving the page.
 * - Styles ship with the component (premium.css), so it renders the same on
 *   /premium, the card page and the upgrade sheet.
 */
export default function InstantCinemaPlayer({
    to = 'Aisha',
    // May be empty (sender unknown): lines that would name them are dropped.
    from = '',
    photoUrl = null,
    quote = null,
    letter = '',
    age = null,
    theme = 'gold',
    unlocked = false,
    giftMode = false,
    onUnlock = null,
    onSaveKeepsake = null,
    onCloseToScroll = null,
    onClose = null,
    unlockLabel = null,
    occasion = 'birthday',
    // Optional analytics path override for the teaser events (e.g. a card
    // upsell can group them under '/b/[id]#premiere').
    trackPath = null,
}) {
    const isTeaser = !giftMode && !unlocked;
    const copy = getFilmCopy(occasion);
    const sender = String(from || '').trim();
    const ctx = { to, from: sender };
    const titleId = useId();
    const [currentScene, setCurrentScene] = useState(0);
    const [showPaywallScene, setShowPaywallScene] = useState(false);
    const [isPlaying, setIsPlaying] = useState(true);
    const [heartBurst, setHeartBurst] = useState(0);
    const [loveCount, setLoveCount] = useState(0);
    const [candleBlown, setCandleBlown] = useState(false);
    const [ended, setEnded] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [photoBroken, setPhotoBroken] = useState(false);

    const theaterRef = useRef(null);
    const closeRef = useRef(null);
    const timerRef = useRef(null);
    const segRefs = useRef([]);
    const sceneStartRef = useRef(0);
    const elapsedBeforePauseRef = useRef(0);
    const candleEndTimerRef = useRef(null);
    const swipeRef = useRef({ x: 0, y: 0, t: 0 });
    const wasPlayingRef = useRef(false);
    const curtainTracked = useRef(false);

    // Refs mirroring state so event listeners (visibility, keys) never go stale.
    const isPlayingRef = useRef(isPlaying);
    const endedRef = useRef(ended);
    const paywallSceneRef = useRef(showPaywallScene);
    useEffect(() => {
        isPlayingRef.current = isPlaying;
        endedRef.current = ended;
        paywallSceneRef.current = showPaywallScene;
    }, [isPlaying, ended, showPaywallScene]);

    // Unlocked mid-film (or opened as a gift): the curtain can never stay up.
    if (showPaywallScene && !isTeaser) setShowPaywallScene(false);

    const audio = useSyncExternalStore(subscribeAudio, readAudio, () => NO_AUDIO);
    const muted = !audio.playing;

    useFocusTrap(theaterRef, true, { initialFocusRef: closeRef });
    useScrollLock(true);

    // Only the giver's teaser has a price on screen: the pricing and region
    // code is fetched for that alone, so the recipient's film never loads it.
    const [fallbackLabel, setFallbackLabel] = useState('Unlock everything');
    useEffect(() => {
        if (!isTeaser || unlockLabel) return undefined;
        let alive = true;
        Promise.all([import('@/lib/pricing'), import('@/lib/region')])
            .then(([{ priceOf }, { detectRegion }]) => {
                const p = priceOf('universe', detectRegion());
                if (alive && p?.label) setFallbackLabel(`Unlock everything for ${p.label}`);
            })
            .catch(() => { });
        return () => { alive = false; };
    }, [isTeaser, unlockLabel]);
    const curtainLabel = unlockLabel || fallbackLabel;

    const handleDismiss = useCallback(() => {
        if (onClose) onClose();
        else if (onCloseToScroll) onCloseToScroll();
    }, [onClose, onCloseToScroll]);

    useBackToClose(true, handleDismiss, 'film');

    const displayQuote = String(quote || '').trim() || 'Of all the moments I keep close, the ones with you shine the brightest.';
    // The letter scene never repeats the memory scene's line word for word.
    const sceneLetter = String(letter || '').trim() && String(letter).trim() !== displayQuote ? letter : copy.letterFallback;

    // Music starts with the film; page skies pause while it is open; the
    // teaser open is counted once (never for recipients).
    useEffect(() => {
        try {
            window.dispatchEvent(new CustomEvent(BIRTHDAY_OPENED_EVENT));
        } catch { }
        const root = document.documentElement;
        root.dataset.prmFilm = 'open';
        if (isTeaser) track('film_teaser_open', trackPath ? { path: trackPath } : {});
        return () => {
            delete root.dataset.prmFilm;
        };
        // Mount-only by design.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const setSegments = useCallback((target, current = 0) => {
        for (let i = 0; i < 4; i++) {
            const el = segRefs.current[i];
            if (!el) continue;
            const v = i < target ? 1 : i === target ? current : 0;
            el.style.transform = `scaleX(${v})`;
        }
    }, []);

    const showCurtain = useCallback(() => {
        setSegments(2, 0);
        setShowPaywallScene(true);
        setIsPlaying(false);
        if (!giftMode && !curtainTracked.current) {
            curtainTracked.current = true;
            track('film_teaser_curtain', trackPath ? { path: trackPath } : {});
        }
    }, [giftMode, setSegments, trackPath]);

    // Keep the film honest when the tab goes to the background: pause, and
    // resume only if it was actually playing (never resurrect a manual pause).
    const pausePlayback = useCallback(() => {
        if (!isPlayingRef.current) return;
        elapsedBeforePauseRef.current += Date.now() - sceneStartRef.current;
        setIsPlaying(false);
    }, []);

    const resumePlayback = useCallback(() => {
        if (isPlayingRef.current || endedRef.current || paywallSceneRef.current) return;
        sceneStartRef.current = Date.now();
        setIsPlaying(true);
    }, []);

    useEffect(() => {
        const onVis = () => {
            if (document.hidden) {
                if (isPlayingRef.current && !paywallSceneRef.current) {
                    wasPlayingRef.current = true;
                    pausePlayback();
                }
            } else if (wasPlayingRef.current) {
                wasPlayingRef.current = false;
                resumePlayback();
            }
        };
        document.addEventListener('visibilitychange', onVis);
        return () => document.removeEventListener('visibilitychange', onVis);
    }, [pausePlayback, resumePlayback]);

    const goToScene = useCallback(
        (sceneIndex) => {
            if (isTeaser && sceneIndex >= 2) {
                showCurtain();
                return;
            }
            if (candleEndTimerRef.current) {
                clearTimeout(candleEndTimerRef.current);
                candleEndTimerRef.current = null;
            }
            const target = Math.max(0, Math.min(3, sceneIndex));
            setEnded(false);
            setShowPaywallScene(false);
            setCandleBlown(false);
            setCurrentScene(target);
            elapsedBeforePauseRef.current = 0;
            sceneStartRef.current = Date.now();
            setSegments(target, 0);
            setHeartBurst((h) => h + 1);
        },
        [isTeaser, setSegments, showCurtain]
    );

    const nextScene = useCallback(() => {
        if (isTeaser && currentScene >= 1) {
            showCurtain();
            return;
        }
        if (currentScene < 3) goToScene(currentScene + 1);
        else {
            // Roll credits instead of a dead stop: the film formally ends.
            setSegments(4, 0);
            setEnded(true);
            setIsPlaying(false);
        }
    }, [currentScene, goToScene, isTeaser, setSegments, showCurtain]);

    const prevScene = useCallback(() => {
        if (showPaywallScene) {
            goToScene(1);
            setIsPlaying(true);
            return;
        }
        goToScene(Math.max(0, currentScene - 1));
    }, [currentScene, goToScene, showPaywallScene]);

    // Timeline ticker: writes progress straight to the DOM (transform only),
    // so a 60fps tick never re-renders the whole player.
    useEffect(() => {
        if (!isPlaying || showPaywallScene || ended || (currentScene === 3 && candleBlown)) {
            if (timerRef.current) cancelAnimationFrame(timerRef.current);
            return undefined;
        }
        const duration = SCENE_DURATIONS[currentScene];
        const tick = () => {
            const elapsed = Date.now() - sceneStartRef.current + elapsedBeforePauseRef.current;
            const pct = Math.min(1, elapsed / duration);
            const el = segRefs.current[currentScene];
            if (el) el.style.transform = `scaleX(${pct})`;
            if (elapsed >= duration) {
                if (isTeaser && currentScene >= 1) showCurtain();
                else if (currentScene < 3) nextScene();
                // The wish waits for the candles: the film never ends on its
                // own while they are still lit (the credits roll after the
                // blow, or on Next / swipe).
                else if (el) el.style.transform = 'scaleX(1)';
            } else {
                timerRef.current = requestAnimationFrame(tick);
            }
        };
        sceneStartRef.current = Date.now();
        timerRef.current = requestAnimationFrame(tick);
        return () => {
            if (timerRef.current) cancelAnimationFrame(timerRef.current);
        };
    }, [isPlaying, currentScene, nextScene, candleBlown, isTeaser, showPaywallScene, ended, showCurtain, setSegments]);

    const replay = useCallback(() => {
        goToScene(0);
        setIsPlaying(true);
    }, [goToScene]);

    const togglePlay = useCallback(() => {
        if (showPaywallScene || ended) {
            replay();
            return;
        }
        if (isPlaying) pausePlayback();
        else resumePlayback();
    }, [ended, isPlaying, pausePlayback, replay, resumePlayback, showPaywallScene]);

    // ---- Fullscreen (progressive: hidden where unsupported) ----
    const [canFullscreen] = useState(() => {
        try {
            const el = typeof document !== 'undefined' ? document.createElement('div') : null;
            return !!(el && (el.requestFullscreen || el.webkitRequestFullscreen));
        } catch {
            return false;
        }
    });

    const toggleFullscreen = useCallback(() => {
        const el = theaterRef.current;
        if (!el) return;
        try {
            if (document.fullscreenElement || document.webkitFullscreenElement) {
                (document.exitFullscreen || document.webkitExitFullscreen)?.call(document);
            } else {
                (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el);
            }
        } catch { }
    }, []);

    useEffect(() => {
        const onFsChange = () => setIsFullscreen(!!(document.fullscreenElement || document.webkitFullscreenElement));
        document.addEventListener('fullscreenchange', onFsChange);
        document.addEventListener('webkitfullscreenchange', onFsChange);
        return () => {
            document.removeEventListener('fullscreenchange', onFsChange);
            document.removeEventListener('webkitfullscreenchange', onFsChange);
        };
    }, []);

    // ---- Mute: the AudioPlayer owns the actual sound; we ask it to toggle and
    // follow the state it publishes (so the button never lies).
    const toggleMute = useCallback(() => {
        if (!audio.present) return;
        try {
            window.dispatchEvent(new CustomEvent('bgen:audio_toggle'));
        } catch { }
    }, [audio.present]);

    // ---- Keyboard: ← → scenes, Space play/pause, Esc close, F fullscreen, M mute
    useEffect(() => {
        const onKeyDown = (e) => {
            const t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
            const onControl = !!(t && typeof t.closest === 'function' && t.closest('button, a'));
            switch (e.key) {
                case 'ArrowLeft':
                    e.preventDefault();
                    prevScene();
                    break;
                case 'ArrowRight':
                    e.preventDefault();
                    nextScene();
                    break;
                case ' ':
                case 'Spacebar':
                    // A focused button keeps its own Space behaviour.
                    if (onControl) return;
                    e.preventDefault();
                    togglePlay();
                    break;
                case 'Escape':
                    e.preventDefault();
                    handleDismiss();
                    break;
                case 'f':
                case 'F':
                    toggleFullscreen();
                    break;
                case 'm':
                case 'M':
                    toggleMute();
                    break;
                default:
                    break;
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [prevScene, nextScene, togglePlay, handleDismiss, toggleFullscreen, toggleMute]);

    // ---- Swipe: vertical gestures stay with scrolling, horizontal flips scenes
    const onTouchStartSwipe = (e) => {
        const t = e.touches[0];
        if (!t) return;
        swipeRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
    };
    const onTouchEndSwipe = (e) => {
        const t = e.changedTouches?.[0];
        if (!t) return;
        const dx = t.clientX - swipeRef.current.x;
        const dy = t.clientY - swipeRef.current.y;
        if (Date.now() - swipeRef.current.t > 700) return;
        if (Math.abs(dx) < 64 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
        if (dx < 0) nextScene();
        else prevScene();
    };

    const handleCandleBlown = () => {
        // CandleBlower runs its own celebration; we add hearts and roll credits.
        setCandleBlown(true);
        setHeartBurst((h) => h + 2);
        if (!isTeaser) {
            if (candleEndTimerRef.current) clearTimeout(candleEndTimerRef.current);
            candleEndTimerRef.current = setTimeout(() => {
                setSegments(4, 0);
                setEnded(true);
                setIsPlaying(false);
            }, 3200);
        }
    };

    useEffect(
        () => () => {
            if (candleEndTimerRef.current) clearTimeout(candleEndTimerRef.current);
        },
        []
    );

    const handleShowerLove = () => {
        setLoveCount((c) => c + 1);
        setHeartBurst((h) => h + 1);
    };

    const sceneKey = showPaywallScene ? 'curtain' : ended ? 'credits' : `scene-${currentScene}`;
    const status = isTeaser
        ? showPaywallScene
            ? 'Preview finished'
            : `Preview · Scene ${currentScene + 1} of 2`
        : ended
            ? 'The end'
            : `Scene ${currentScene + 1} of 4`;
    const iconBtn =
        'press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-[#f6efe6] transition-colors duration-160 hover:bg-white/[0.14]';
    const softBtn =
        'press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#f6efe6]/45 px-5 text-[15px] font-semibold text-[#f6efe6] transition-colors duration-160 hover:bg-[#f6efe6]/10';
    const showPhoto = !!photoUrl && !photoBroken;

    return (
        <div
            ref={theaterRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="prm-cin-theater fixed inset-0 z-[60] flex select-none flex-col justify-between overflow-hidden text-[#f6efe6]"
            onTouchStart={onTouchStartSwipe}
            onTouchEnd={onTouchEndSwipe}
        >
            <h2 id={titleId} className="sr-only">
                {sender ? `A film for ${to}, from ${sender}` : `A film for ${to}`}
            </h2>
            <CinemaCanvas heartBurstTrigger={heartBurst} theme={theme} />
            <div className="prm-cin-grain" aria-hidden="true" />
            <div className="prm-cin-vignette" aria-hidden="true" />
            <div key={`leak-${sceneKey}`} className="prm-leak pointer-events-none absolute inset-0 z-10" aria-hidden="true" />

            {/* Top letterbox: progress + controls */}
            <header className="relative z-20 w-full bg-[#0b0807]/70 px-3 pb-1 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-8">
                <div className="mx-auto flex max-w-2xl items-center gap-1.5">
                    {[0, 1, 2, 3].map((idx) => {
                        const lockedSeg = isTeaser && idx >= 2;
                        return (
                            <button
                                key={idx}
                                type="button"
                                onClick={() => goToScene(idx)}
                                className="group relative flex h-8 flex-1 items-center"
                                aria-label={`Jump to scene ${idx + 1}${lockedSeg ? ' (locked)' : ''}`}
                            >
                                <span className="relative block h-1 w-full overflow-hidden rounded-full bg-white/15 transition-transform duration-160 group-hover:scale-y-150">
                                    <span
                                        ref={(el) => {
                                            segRefs.current[idx] = el;
                                        }}
                                        className="prm-seg-fill absolute inset-0 rounded-full bg-[color:var(--prm-gold-soft)]"
                                        style={{ transform: 'scaleX(0)' }}
                                    />
                                </span>
                                {lockedSeg ? (
                                    <Lock size={10} {...I} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[#f7dc9a]/70" />
                                ) : null}
                            </button>
                        );
                    })}
                </div>

                <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-xs font-medium uppercase tracking-[0.14em] text-[#f6efe6]/70" aria-live="polite">
                        {status}
                        {!isTeaser && !ended ? <span className="hidden sm:inline"> · {SCENE_NAMES[currentScene]}</span> : null}
                    </p>
                    <div className="flex items-center gap-1.5">
                        {audio.present ? (
                            <button
                                type="button"
                                onClick={toggleMute}
                                className={iconBtn}
                                aria-label={muted ? 'Unmute background music (M)' : 'Mute background music (M)'}
                            >
                                {muted ? <VolumeX size={18} {...I} /> : <Volume2 size={18} {...I} />}
                            </button>
                        ) : null}
                        {canFullscreen ? (
                            <button
                                type="button"
                                onClick={toggleFullscreen}
                                className={`${iconBtn} hidden sm:inline-flex`}
                                aria-label={isFullscreen ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'}
                            >
                                {isFullscreen ? <Minimize2 size={18} {...I} /> : <Maximize2 size={18} {...I} />}
                            </button>
                        ) : null}
                        {onCloseToScroll && !isTeaser ? (
                            <button
                                type="button"
                                onClick={onCloseToScroll}
                                className="press inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3.5 text-sm font-medium text-[#f6efe6] transition-colors hover:bg-white/[0.14]"
                                aria-label="Read the letter instead"
                            >
                                <ScrollText size={16} {...I} />
                                <span className="hidden sm:inline">Read the letter</span>
                            </button>
                        ) : null}
                        <button ref={closeRef} type="button" onClick={handleDismiss} className={iconBtn} aria-label="Close film">
                            <X size={18} {...I} />
                        </button>
                    </div>
                </div>
            </header>

            {/* Scenes */}
            <div
                key={sceneKey}
                className="no-scrollbar relative z-20 mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col items-center justify-start overflow-y-auto px-5 py-4 text-center sm:justify-center sm:px-8"
            >
                {ended && !showPaywallScene && (
                    <div className="mx-auto my-auto flex w-full max-w-lg flex-col items-center space-y-5 px-2">
                        <p className="prm-credit-item prm-serif text-5xl font-semibold italic text-[color:var(--prm-gold-soft)] sm:text-6xl" style={{ '--i': 0 }}>
                            The end
                        </p>
                        <div className="prm-credit-item space-y-1" style={{ '--i': 1 }}>
                            <p className="text-xs font-medium uppercase tracking-[0.24em] text-[#f6efe6]/70">Starring</p>
                            <p className="prm-serif text-2xl font-semibold text-[#f6efe6]">{to}</p>
                        </div>
                        {sender ? (
                            <div className="prm-credit-item space-y-1" style={{ '--i': 2 }}>
                                <p className="text-xs font-medium uppercase tracking-[0.24em] text-[#f6efe6]/70">Written and directed with love by</p>
                                <p className="prm-serif text-xl font-semibold text-[#f6efe6]">{sender}</p>
                            </div>
                        ) : null}
                        <div className="prm-credit-item flex flex-wrap items-center justify-center gap-2.5 pt-3" style={{ '--i': 3 }}>
                            <button type="button" onClick={replay} className={softBtn}>
                                <RotateCcw size={16} {...I} /> Replay the film
                            </button>
                            {onSaveKeepsake ? (
                                <button type="button" onClick={onSaveKeepsake} className={softBtn}>
                                    <Download size={16} {...I} /> Save the keepsake
                                </button>
                            ) : null}
                            <button type="button" onClick={handleDismiss} className="press inline-flex min-h-[44px] items-center rounded-full px-4 text-[15px] font-medium text-[#f6efe6]/75 hover:text-[#f6efe6]">
                                Close
                            </button>
                        </div>
                        <p className="prm-credit-item text-xs text-[#f6efe6]/70" style={{ '--i': 4 }}>
                            BirthdayGen · {new Date().getFullYear()}
                        </p>
                    </div>
                )}

                {/* Teaser curtain: only ever in the giver's preview. */}
                {showPaywallScene && isTeaser && (
                    <div className="mx-auto my-auto flex w-full max-w-md flex-col items-center space-y-5 px-2">
                        <span className="prm-cin-item grid h-16 w-16 place-items-center rounded-full border border-[#f7dc9a]/60 bg-[#1b1512]" style={{ '--i': 0 }}>
                            <Lock size={24} {...I} className="text-gold-400" />
                        </span>
                        <div className="prm-cin-item space-y-2" style={{ '--i': 1 }}>
                            <p className="prm-serif text-[1.75rem] font-semibold leading-tight text-[#f6efe6] sm:text-4xl">
                                The rest of {to}&rsquo;s film is sealed.
                            </p>
                            <p className="mx-auto max-w-sm text-[15px] leading-relaxed text-[#f6efe6]/70">
                                That was the first half. Your letter scene and the finale play in full once you unlock.
                            </p>
                        </div>
                        <div className="prm-cin-item w-full max-w-xs space-y-2.5 pt-1" style={{ '--i': 2 }}>
                            {onUnlock ? (
                                <button
                                    type="button"
                                    onClick={onUnlock}
                                    className="press inline-flex min-h-[56px] w-full items-center justify-center gap-2 rounded-full bg-gold-400 px-6 text-base font-semibold text-ink transition-colors hover:bg-gold-300"
                                >
                                    {curtainLabel}
                                </button>
                            ) : null}
                            <button type="button" onClick={replay} className={`${softBtn} w-full`}>
                                <RotateCcw size={16} {...I} /> Replay the preview
                            </button>
                        </div>
                    </div>
                )}

                {/* Scene 1: overture */}
                {!showPaywallScene && !ended && currentScene === 0 && (
                    <div className="my-auto flex max-w-xl flex-col items-center space-y-5">
                        <p className="prm-cin-item prm-eyebrow" style={{ '--i': 0 }}>{copy.kicker}</p>
                        <p className="prm-cin-item prm-serif text-[2rem] font-semibold leading-[1.08] tracking-tight text-[#f6efe6] sm:text-5xl" style={{ '--i': 1 }}>
                            <span className="block [text-wrap:balance]">{copy.titleMain}</span>
                            <span className="block italic text-[color:var(--prm-gold-soft)] [text-wrap:balance]">{copy.titleAccent}</span>
                        </p>
                        <p className="prm-cin-item prm-serif text-3xl font-semibold text-[color:var(--prm-gold-soft)] sm:text-5xl" style={{ '--i': 2 }}>
                            {fill(copy.greeting, ctx)}
                        </p>
                        <p className="prm-cin-item max-w-md text-[15px] leading-relaxed text-[#f6efe6]/70 sm:text-lg" style={{ '--i': 3 }}>
                            {sender ? (
                                <>
                                    Made with love by <span className="font-semibold text-[#f6efe6]">{sender}</span>.{' '}
                                </>
                            ) : null}
                            Sit back. This moment is yours.
                        </p>
                        <div className="prm-cin-item pt-2" style={{ '--i': 4 }}>
                            <button type="button" onClick={() => goToScene(1)} className={softBtn}>
                                Begin <SkipForward size={16} {...I} />
                            </button>
                        </div>
                    </div>
                )}

                {/* Scene 2: the memory */}
                {!showPaywallScene && !ended && currentScene === 1 && (
                    <div className="my-auto flex max-w-xl flex-col items-center space-y-5">
                        <p className="prm-cin-item prm-eyebrow" style={{ '--i': 0 }}>{copy.memoryLabel}</p>
                        <div className="prm-cin-item relative mx-auto" style={{ '--i': 1 }}>
                            <div className="prm-cin-photo relative h-72 max-h-[46vh] w-60 overflow-hidden rounded-[1.75rem] border border-[#f7dc9a]/35 bg-[#1b1512] p-2.5 shadow-[0_30px_70px_-30px_rgba(0,0,0,0.9)] sm:h-96 sm:max-h-[54vh] sm:w-72">
                                <div className="relative h-full w-full overflow-hidden rounded-[1.25rem]">
                                    {showPhoto ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                            src={photoUrl}
                                            alt={`A memory with ${to}`}
                                            onError={() => setPhotoBroken(true)}
                                            className="prm-kenburns h-full w-full object-cover"
                                        />
                                    ) : (
                                        <Monogram name={to} label={`${to}'s monogram`} className="rounded-[1.25rem]" />
                                    )}
                                </div>
                            </div>
                        </div>
                        <blockquote className="prm-cin-item max-w-md rounded-2xl border border-[#f7dc9a]/20 bg-[#1b1512]/85 p-4 sm:p-5" style={{ '--i': 2 }}>
                            <p className="prm-serif text-base italic leading-relaxed text-[#f6efe6] sm:text-lg">&ldquo;{displayQuote.replace(/^["“]|["”]$/g, '')}&rdquo;</p>
                        </blockquote>
                    </div>
                )}

                {/* Scene 3: heartstrings, the letter */}
                {!showPaywallScene && !ended && currentScene === 2 && (
                    <div className="my-auto flex max-w-xl flex-col items-center space-y-5">
                        <p className="prm-cin-item prm-eyebrow" style={{ '--i': 0 }}>{copy.heartKicker}</p>
                        <p className="prm-cin-item prm-serif text-2xl font-semibold leading-tight text-[#f6efe6] sm:text-4xl" style={{ '--i': 1 }}>
                            <span className="block [text-wrap:balance]">{copy.heartMain}</span>
                            <span className="block italic text-[color:var(--prm-gold-soft)] [text-wrap:balance]">{copy.heartAccent}</span>
                        </p>
                        <div className="prm-cin-item w-full max-w-lg rounded-2xl border border-white/10 bg-[#1b1512]/90 p-6 text-left sm:p-8" style={{ '--i': 2 }}>
                            <p className="prm-serif mb-3 text-base italic text-[#f6efe6] sm:text-lg">Dear {to},</p>
                            <p className="prm-serif whitespace-pre-line text-[15px] leading-relaxed text-[#f6efe6]/85 sm:text-base">
                                {sceneLetter}
                            </p>
                            {sender ? (
                                <p className="prm-serif mt-5 border-t border-white/10 pt-4 text-right text-base italic text-[color:var(--prm-gold-soft)]">
                                    {sender}
                                </p>
                            ) : null}
                        </div>
                    </div>
                )}

                {/* Scene 4: the wish */}
                {!showPaywallScene && !ended && currentScene === 3 && (
                    <div className="prm-cin-wish my-auto flex w-full max-w-xl flex-col items-center space-y-5">
                        <p className="prm-cin-item prm-cin-wish-kicker prm-eyebrow" style={{ '--i': 0 }}>{copy.wishKicker}</p>
                        <p className="prm-cin-item prm-cin-wish-title prm-serif text-2xl font-semibold leading-tight text-[#f6efe6] sm:text-4xl" style={{ '--i': 1 }}>
                            <span className="block [text-wrap:balance]">{fill(copy.wishMain, ctx)}</span>
                            <span className="block italic text-[color:var(--prm-gold-soft)] [text-wrap:balance]">{fill(copy.wishAccent, ctx)}</span>
                        </p>
                        <div className="prm-cin-item prm-cin-wish-cake w-full max-w-md rounded-3xl border border-white/10 bg-[#1b1512]/85 p-4 sm:p-6" style={{ '--i': 2 }}>
                            <CandleBlower age={occasion === 'birthday' ? age : null} recipientName={to} onBlow={handleCandleBlown} />
                        </div>
                        <div className="prm-cin-item prm-cin-wish-extras flex flex-wrap items-center justify-center gap-2.5" style={{ '--i': 3 }}>
                            <button type="button" onClick={handleShowerLove} className={softBtn} aria-label={`Send love to ${to}`}>
                                <Heart size={16} {...I} className="text-[color:var(--prm-gold-soft)]" />
                                {loveCount > 0 ? `Love sent · ${loveCount}` : 'Send love'}
                            </button>
                            <button type="button" onClick={replay} className={softBtn}>
                                <RotateCcw size={16} {...I} /> Replay
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* Bottom letterbox: transport */}
            <footer className="relative z-20 w-full bg-[#0b0807]/70 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-8">
                <div className="mx-auto flex max-w-xs items-center justify-between">
                    <button
                        type="button"
                        onClick={prevScene}
                        disabled={currentScene === 0 && !showPaywallScene && !ended}
                        className={`${iconBtn} disabled:pointer-events-none disabled:opacity-30`}
                        aria-label="Previous scene"
                    >
                        <SkipBack size={18} {...I} />
                    </button>
                    <button
                        type="button"
                        onClick={togglePlay}
                        className="press inline-flex h-14 w-14 items-center justify-center rounded-full bg-[#f6efe6] text-[#1c1917] transition-transform"
                        aria-label={showPaywallScene || ended ? 'Replay film' : isPlaying ? 'Pause film' : 'Play film'}
                    >
                        {showPaywallScene || ended ? (
                            <RotateCcw size={22} {...I} />
                        ) : isPlaying ? (
                            <Pause size={22} {...I} />
                        ) : (
                            <Play size={22} {...I} className="ml-0.5" />
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={nextScene}
                        disabled={(currentScene === 3 && !isTeaser) || showPaywallScene || ended}
                        className={`${iconBtn} disabled:pointer-events-none disabled:opacity-30`}
                        aria-label="Next scene"
                    >
                        <SkipForward size={18} {...I} />
                    </button>
                </div>
                <p className="mt-1.5 text-center text-xs text-[#f6efe6]/70">
                    Tap anywhere to send hearts
                    <span className="hidden sm:inline"> · Space play or pause · Arrows change scenes · F fullscreen{audio.present ? ' · M mute' : ''}</span>
                </p>
            </footer>
        </div>
    );
}
