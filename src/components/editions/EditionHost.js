'use client';

/**
 * EditionHost: the engine under every opening (editions) of a card.
 *
 * Load it lazily (next/dynamic, ssr: false) only for cards whose opening is not
 * the Gift box; the server renders GiftGateStatic with an <EditionPoster />.
 *
 *   <EditionGate  page photos isOwner onOpenStart onOpened />   the gate stage
 *   <EditionHero  page photos onReplay />                       the hero frame (open stage)
 *   <EditionEffects page photos />                              mount once in the open stage
 *
 * `page` is the client page ({ edition, places, recipientName, age, ... }),
 * `photos` is [{ url } | 'url']; both take an `edition` override (the try-on
 * and rehearsal trays show an opening the card has not saved).
 *
 * Gate lifecycle (the host owns the order, an opening only draws):
 *   tap → BIRTHDAY_OPENED_EVENT and onOpenStart (synchronous, inside the tap,
 *   so music and sounds may start) → haptic('open') → phase 'opening' → the
 *   opening plays → its onDone → onOpened (the stage becomes 'open'). A host
 *   timer finishes at maxOpenMs + 600 ms whatever happens, and a second tap
 *   while it plays skips ahead. A tap before the opening has loaded (or before
 *   hydration, window.__bgcTap) plays as soon as it is ready. If the chunk
 *   fails or takes over 4 s the classic Gift box takes over, so the card
 *   always opens. Reduced motion ('still'): the poster crossfades 400 ms, no
 *   module needed for the gate.
 *
 * Markup kept for e2e and screen readers: section.bgc-gate.ed-gate.ed-gate--{id}
 * > GateBadge, h1.bgc-gate-name, p.bgc-gate-from, and one
 * button.ed-gate-btn[data-early-gift] labelled "Open birthday surprise for
 * {name}" (an occasion card says its own: "Open Christmas surprise for
 * {name}", occasionCopy.js). The art inside the button is aria-hidden.
 *
 * What the host gives an opening module (see registry.js for its shape):
 *   quality        'still' | 'lite' | 'full', live (a slow probe lowers it)
 *   --ed-tx/ty     for popup and foil (EDITION_SENSORS): the light, -1..1
 *   moments        window 'bgen:moment': 'message' as the open stage mounts,
 *                  'signoff' as "With all my love" appears (revealTimings), plus
 *                  the sound cues whoosh | paper | land (emitMoment)
 *   anchors        [data-ed-anchor="hero" | "message" | "cake"] in the open stage
 *   heartbeat      the host plays the sign-off heartbeat (vibration + sound)
 * The host renders the "Replay the opening" control under the Hero; a Hero
 * must not draw its own.
 */

import './editions.css';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Smartphone } from 'lucide-react';
import { BIRTHDAY_OPENED_EVENT } from '@/lib/music';
import { haptic } from '@/lib/motion';
import GiftGate, { AUDIO_PRIME_EVENT, consumeEarlyTap } from '@/components/card/GiftGate';
import { GateBadge, GateHint, gateLine } from '@/components/card/GiftGateStatic';
import { getCardCopy } from '@/lib/occasionCopy';
import { detectQuality, runQualityProbe, subscribeQuality } from '@/lib/editions/capability';
import { heartbeat } from '@/lib/editions/haptics';
import { emitMoment, revealTimings, useMoment } from '@/lib/editions/moments';
import { useTilt, useTiltVars } from '@/lib/editions/sensors';
import { EDITION_HINTS, EDITION_SENSORS, EDITION_WEBGL, editionId, loadEdition, peekEdition } from './registry';
import { EditionPoster, firstPhotoUrl } from './posters';

const LOAD_TIMEOUT_MS = 4000;
const PROBE_DELAY_MS = 500;
const STILL_FADE_MS = 400;
const DEFAULT_OPEN_MS = 3000;
const SAFETY_MS = 600;

function useQuality(id) {
    const webgl = !!EDITION_WEBGL[id];
    return useSyncExternalStore(subscribeQuality, () => detectQuality({ webgl }), () => 'full');
}

/**
 * The opening's module: synchronous when it is already loaded, else fetched.
 * `failed` turns true on a chunk error or (with `timeout`) after 4 s and then
 * stays true for this mount, so a late arrival cannot swap the gate back
 * mid-opening.
 */
function useEditionModule(id, { timeout = true } = {}) {
    const [state, setState] = useState({ id: null, mod: null, failed: false });
    const own = state.id === id ? state : null;
    const mod = id ? (own?.mod || peekEdition(id)) : null;

    useEffect(() => {
        if (!id || peekEdition(id)) return undefined;
        let alive = true;
        const timer = timeout
            ? window.setTimeout(() => {
                if (alive) setState((prev) => ({ id, mod: prev.id === id ? prev.mod : null, failed: true }));
            }, LOAD_TIMEOUT_MS)
            : 0;
        loadEdition(id)
            .then((loaded) => {
                if (!alive) return;
                window.clearTimeout(timer);
                setState((prev) => ({ id, mod: loaded, failed: prev.id === id && prev.failed }));
            })
            .catch(() => {
                if (!alive) return;
                window.clearTimeout(timer);
                setState((prev) => ({ id, mod: prev.id === id ? prev.mod : null, failed: true }));
            });
        return () => {
            alive = false;
            window.clearTimeout(timer);
        };
    }, [id, timeout]);

    return { mod, failed: !!own?.failed };
}

/**
 * "Tilt to play with the light": shown only when no readings arrived and the
 * browser asks for motion access (iOS, Chrome 151+). The tap calls both
 * requestPermissions in the same turn; a denial is remembered for the visit.
 * Put it in an opening's GateExtras (outside the gift button).
 */
export function TiltChip({ children = 'Tilt to play with the light' }) {
    const { canAsk, ask } = useTilt();
    if (!canAsk) return null;
    return (
        <button type="button" className="ed-chip" onClick={() => { ask(); }}>
            <Smartphone size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{children}</span>
        </button>
    );
}

export function EditionGate({ page, photos, isOwner = false, edition, onOpenStart, onOpened }) {
    const id = editionId(edition ?? page?.edition);
    const quality = useQuality(id);
    const { mod, failed } = useEditionModule(id);
    const [phase, setPhase] = useState('idle');
    const sectionRef = useRef(null);
    const openingRef = useRef(false);
    const doneRef = useRef(false);
    const timerRef = useRef(0);
    const liveRef = useRef({});
    const openRef = useRef(null);
    const still = quality === 'still';
    const ready = still || !!mod;

    useEffect(() => {
        liveRef.current = { quality, mod, onOpenStart, onOpened };
    });

    // The light for tilt-driven openings, from first mount (the poster is lit by the same variables).
    useTiltVars(sectionRef, !!EDITION_SENSORS[id] && !still);

    // 45 frames, once, after the page has settled: a slow median lowers full to lite.
    useEffect(() => {
        if (!id) return undefined;
        const timer = window.setTimeout(() => { runQualityProbe({ webgl: !!EDITION_WEBGL[id] }); }, PROBE_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [id]);

    const finish = useCallback(() => {
        if (doneRef.current) return;
        doneRef.current = true;
        window.clearTimeout(timerRef.current);
        liveRef.current.onOpened?.();
    }, []);

    const open = useCallback(() => {
        // A second tap while it plays skips to the message.
        if (openingRef.current) {
            consumeEarlyTap();
            finish();
            return;
        }
        openingRef.current = true;
        consumeEarlyTap();
        // Synchronous, inside the user gesture.
        try { window.dispatchEvent(new CustomEvent(BIRTHDAY_OPENED_EVENT)); } catch { }
        try { liveRef.current.onOpenStart?.(); } catch { }
        const { quality: q, mod: m } = liveRef.current;
        if (q !== 'still') haptic('open');
        setPhase('opening');
        const budget = q === 'still' ? STILL_FADE_MS : (m?.maxOpenMs ?? DEFAULT_OPEN_MS) + SAFETY_MS;
        timerRef.current = window.setTimeout(finish, budget);
    }, [finish]);

    useEffect(() => {
        openRef.current = open;
    });

    // A tap that landed before hydration (the static gate's marker) or before the opening loaded.
    useEffect(() => {
        if (!ready) return undefined;
        const raf = window.requestAnimationFrame(() => {
            if (consumeEarlyTap()) openRef.current?.();
        });
        return () => window.cancelAnimationFrame(raf);
    }, [ready]);

    useEffect(() => () => window.clearTimeout(timerRef.current), []);

    if (!id || (failed && !still)) {
        return <GiftGate page={page} isOwner={isOwner} onOpenStart={onOpenStart} onOpened={onOpened} />;
    }

    const name = page?.recipientName || 'Friend';
    const copy = getCardCopy(page?.occasion, page?.cardLang);
    const Live = mod && !still ? mod.Gate : null;
    const Extras = mod && !still ? mod.GateExtras : null;

    const onTap = () => {
        if (ready) {
            open();
        } else {
            // Not loaded yet: remember it; the effect above plays it the moment we are ready.
            try { window.__bgcTap = Date.now(); } catch { }
        }
    };
    const prime = () => {
        try { window.dispatchEvent(new CustomEvent(AUDIO_PRIME_EVENT)); } catch { }
    };

    return (
        <section
            ref={sectionRef}
            className={`bgc-gate ed-gate ed-gate--${id}${isOwner ? ' is-owner' : ''}`}
            aria-label={copy.gateSection(name)}
            data-ed={id}
            data-quality={quality}
            data-phase={phase}
        >
            <div className="flex flex-col items-center gap-5">
                <GateBadge page={page} />
                <h1 className="bgc-gate-name">{name}</h1>
                <p className="bgc-gate-from">{gateLine(page)}</p>
                <button
                    type="button"
                    className="bgc-gift-btn ed-gate-btn mt-3"
                    data-early-gift=""
                    aria-label={copy.gateLabel(name)}
                    onPointerDown={prime}
                    onClick={onTap}
                >
                    <span className="ed-stage">
                        {Live ? (
                            <Live page={page} photos={photos} quality={quality} phase={phase} onDone={finish} />
                        ) : (
                            <EditionPoster id={id} page={page} photoUrl={firstPhotoUrl(photos)} />
                        )}
                    </span>
                    <GateHint>{EDITION_HINTS[id]}</GateHint>
                </button>
                {Extras ? <Extras page={page} quality={quality} /> : null}
            </div>
        </section>
    );
}

/**
 * The frame the opening ends on, plus "Replay the opening" when `onReplay`
 * is given. Renders nothing until the module is loaded (the gate has already
 * fetched it, so this is synchronous on the open stage).
 */
export function EditionHero({ page, photos, edition, onReplay }) {
    const id = editionId(edition ?? page?.edition);
    const quality = useQuality(id);
    const { mod } = useEditionModule(id, { timeout: false });
    const ref = useRef(null);
    useTiltVars(ref, !!EDITION_SENSORS[id] && quality !== 'still');
    if (!id || !mod) return null;
    const Hero = mod.Hero;
    return (
        <div ref={ref} className="ed-hero" data-ed-anchor="hero" data-ed={id} data-quality={quality}>
            {Hero ? <Hero page={page} photos={photos} quality={quality} onReplay={onReplay} /> : null}
            {onReplay ? (
                <button type="button" className="ed-replay" onClick={onReplay}>Replay the opening</button>
            ) : null}
        </div>
    );
}

/**
 * Mount once while the card is open. Emits 'message' as the open stage mounts
 * and 'signoff' when the sign-off line starts to appear (revealTimings), plays
 * the sign-off heartbeat (vibration on Android, a soft lub-dub when sounds are
 * on), and mounts the opening's own Effects (e.g. the foil shake).
 */
export function EditionEffects({ page, photos, edition }) {
    const id = editionId(edition ?? page?.edition);
    const quality = useQuality(id);
    const { mod } = useEditionModule(id, { timeout: false });
    const pageRef = useRef(page);

    useEffect(() => {
        pageRef.current = page;
    });

    useEffect(() => {
        if (!id) return undefined;
        // Deferred a tick so the Hero (a sibling mounted in the same commit) is already listening.
        const message = window.setTimeout(() => emitMoment('message'), 0);
        const signoff = window.setTimeout(() => emitMoment('signoff'), revealTimings(pageRef.current).senderDelay);
        return () => {
            window.clearTimeout(message);
            window.clearTimeout(signoff);
        };
    }, [id]);

    useMoment('signoff', () => {
        if (!id) return;
        emitMoment('heartbeat');
        heartbeat();
    });

    if (!id || !mod?.Effects) return null;
    const Effects = mod.Effects;
    return <Effects page={page} photos={photos} quality={quality} />;
}
