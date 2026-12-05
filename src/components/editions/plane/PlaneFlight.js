'use client';

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './plane.css';
import { emitMoment, useMoment } from '@/lib/editions/moments';
import { loop, tween } from '@/lib/editions/toolkit';
import { EditionPoster } from '../posters';
import { buildScene, decodeLand, landPath, pointAt, routeLine, routePath, TAG_H } from './geo';

// Gate timeline, ms from the tap: fly, land with two small hops, the plane
// folds out into a letter, the card fades into the message.
const FLY_MS = 2200;
const HOP1_MS = 140;
const HOP2_MS = 100;
const UNFOLD_AT = 2400;
const UNFOLD_MS = 420;
const FADE_AT = 2640;
export const PLANE_OPEN_MS = 2900;

// The glyph is 8 units long; on the card it is drawn a quarter bigger.
const BASE = 1.25;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const smooth = (t) => t * t * (3 - 2 * t);

// ── Land ──────────────────────────────────────────────────────────────────

let landPromise = null;
let landCache = null;

/** public/editions/land.v1.json (about 22 KB gzip), fetched once per visit. Resolves null on failure: the card then flies over plain paper. */
function loadLand() {
    landPromise ??= fetch('/editions/land.v1.json')
        .then((res) => (res.ok ? res.json() : Promise.reject(new Error('land'))))
        .then((json) => {
            landCache = decodeLand(json);
            return landCache;
        })
        .catch(() => {
            landPromise = null;
            return null;
        });
    return landPromise;
}

/** The decoded land, or null while it loads. The hero, which opens after the gate, has it from its first render. */
function useLand(wanted) {
    const [land, setLand] = useState(landCache);
    useEffect(() => {
        if (!wanted || landCache) return undefined;
        let alive = true;
        loadLand().then((loaded) => {
            if (alive && loaded) setLand(loaded);
        });
        return () => {
            alive = false;
        };
    }, [wanted]);
    return land;
}

/** The scene for a card's places. Keyed by value: a parent that rebuilds `page` every render does not redraw the map. */
function useScene(page, which) {
    const key = JSON.stringify(page?.places ?? null);
    const places = useMemo(() => JSON.parse(key), [key]);
    return useMemo(() => buildScene(places, which), [places, which]);
}

/** Stable ref callbacks by name (`ref('plane')`), collected in `els`, so the opening can find what it moves. */
function createRegistry() {
    const els = {};
    const setters = {};
    return { els, ref: (name) => (setters[name] ??= (node) => { els[name] = node; }) };
}

// ── Drawing ───────────────────────────────────────────────────────────────

function PaperPlane() {
    return (
        <>
            <path className="pl-wing-a" d="M4 0L-4-3.4-1.6 0z" />
            <path className="pl-wing-b" d="M4 0L-1.6 0-4 3.4z" />
            <path className="pl-plane-edge" d="M4 0L-4-3.4-1.6 0-4 3.4zM4 0H-1.6" />
        </>
    );
}

function Cloud({ x, y, s, id }) {
    return (
        <g transform={`translate(${x} ${y}) scale(${s})`}>
            <use href={`#${id}`} className="pl-cloud-shade" x="0.7" y="1" />
            <use href={`#${id}`} className="pl-cloud" />
        </g>
    );
}

function Tags({ tags }) {
    return tags.map((tag) => (
        <g key={`${tag.text}${tag.x}`} className="pl-tag">
            <rect className="pl-tag-shade" x={tag.x + 0.5} y={tag.y + 0.7} width={tag.w} height={tag.h} />
            <rect className="pl-tag-paper" x={tag.x} y={tag.y} width={tag.w} height={tag.h} />
            <text className="pl-tag-text" x={tag.x + tag.w / 2} y={tag.y + TAG_H / 2 + 1.4} textAnchor="middle">{tag.text}</text>
        </g>
    ));
}

/**
 * Everything that stands still on the map: sky and clouds (no map), land,
 * the dashed route, the two dots and their tags. `children` draws on top.
 */
function MapLayer({ scene, landD, className, children }) {
    const uid = useId();
    const cloudId = `${uid}-cloud`;
    const { cfg, start, end } = scene;
    return (
        <svg className={className} viewBox={`0 0 ${cfg.w} ${cfg.h}`} aria-hidden="true" focusable="false">
            {scene.clouds.length ? (
                <>
                    <defs>
                        <g id={cloudId}>
                            <circle cx="8" cy="6" r="4" />
                            <circle cx="13.5" cy="4.5" r="4.5" />
                            <circle cx="19" cy="6.5" r="3.5" />
                            <rect x="4" y="6" width="18.5" height="4" rx="2" />
                        </g>
                    </defs>
                    <rect className="pl-sky" x={cfg.band.x - 3} y={cfg.band.y - 3} width={cfg.band.w + 6} height={cfg.band.h + 6} rx="3" />
                    <g className="pl-clouds">
                        {scene.clouds.map((c) => <Cloud key={`${c.x}${c.y}`} id={cloudId} {...c} />)}
                    </g>
                </>
            ) : null}
            {landD ? <path className="pl-land" d={landD} fillRule="evenodd" /> : null}
            <path className="pl-route" d={routePath(scene)} />
            <circle className="pl-dot-from" cx={start[0]} cy={start[1]} r="1.5" />
            <circle className="pl-dot-to" cx={end[0]} cy={end[1]} r="1.8" />
            <Tags tags={scene.tags} />
            {children}
        </svg>
    );
}

// ── The opening ───────────────────────────────────────────────────────────

/**
 * What the opening moves, found once: the plane and its shadow, the trail,
 * the landing ripple, the letter and the card. Returns render(t), a pure
 * function of the time since the tap, so a skipped or slow frame is harmless.
 */
function makeStage(els, scene, getQuality) {
    const { card, plane, shadow, trail, ping, letterSvg, letter, panel2, panel3, shade2, shade3, ink } = els;
    const [endX, endY] = scene.end;
    let landed = false;
    let unfolded = false;

    return function render(t) {
        const u = smooth(clamp01(t / FLY_MS));
        const lite = getQuality() !== 'full';
        const { x, y, angle } = pointAt(scene, u);
        const alt = Math.sin(Math.PI * u) ** 0.8;
        const bounce = t < FLY_MS ? 0
            : t < FLY_MS + HOP1_MS ? 1.7 * Math.sin((Math.PI * (t - FLY_MS)) / HOP1_MS)
                : t < FLY_MS + HOP1_MS + HOP2_MS ? 0.6 * Math.sin((Math.PI * (t - FLY_MS - HOP1_MS)) / HOP2_MS) : 0;
        const size = BASE * (1 + 0.55 * alt);
        const heading = (angle * 180) / Math.PI + (lite ? 0 : Math.sin(u * Math.PI * 5) * 3 * alt);
        plane.setAttribute('transform', `translate(${x.toFixed(2)} ${(y - bounce).toFixed(2)}) rotate(${heading.toFixed(1)}) scale(${size.toFixed(3)})`);
        shadow.setAttribute('transform', `translate(${(x + alt * 1.4).toFixed(2)} ${(y + 0.7 + alt * 2.6).toFixed(2)}) rotate(${heading.toFixed(1)}) scale(${(size * 0.94).toFixed(3)})`);
        shadow.style.opacity = String(0.26 - alt * 0.1);
        trail.setAttribute('stroke-dashoffset', String(1 - u));

        if (!landed && t >= FLY_MS) {
            landed = true;
            emitMoment('land');
            tween(ping, [{ opacity: 0.8, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(3.4)' }], { duration: 620 });
        }

        if (t >= UNFOLD_AT) {
            if (!unfolded) {
                unfolded = true;
                emitMoment('paper');
                letterSvg.style.visibility = 'visible';
            }
            const k = clamp01((t - UNFOLD_AT) / UNFOLD_MS);
            const grow = smooth(clamp01(k / 0.9)) ** 1.5;
            const open2 = easeOutCubic(clamp01((k - 0.2) / 0.5));
            const open3 = easeOutCubic(clamp01((k - 0.38) / 0.5));
            const sx = 0.1 + 0.9 * grow;
            const sy = 0.07 + 0.93 * grow;
            const cx = endX + (50 - endX) * grow;
            const cy = endY + (39.25 - endY) * grow;
            letter.setAttribute('transform', `translate(${cx.toFixed(2)} ${cy.toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(-50 -39.25)`);
            panel2.setAttribute('transform', `translate(33.33 0) scale(${Math.max(open2, 0.001).toFixed(3)} 1)`);
            panel3.setAttribute('transform', `translate(${(33.33 + 33.34 * open2).toFixed(2)} 0) scale(${Math.max(open3, 0.001).toFixed(3)} 1)`);
            shade2.style.opacity = String((1 - open2) * 0.3);
            shade3.style.opacity = String((1 - open3) * 0.3);
            ink.style.opacity = String(clamp01((k - 0.6) / 0.4));
            letterSvg.style.opacity = String(clamp01(k / 0.15));
            plane.style.opacity = String(1 - clamp01(k / 0.3));
            shadow.style.opacity = '0';
        }
        card.style.opacity = t > FADE_AT ? String(1 - clamp01((t - FADE_AT) / (PLANE_OPEN_MS - FADE_AT))) : '';
    };
}

/**
 * Gate: the airmail card shows its route; tap and the paper plane flies it
 * (2.2 s), hops twice on landing, folds out into the letter and the card
 * fades into the message, all by 2.9 s. onDone fires then; the second tap
 * skips (the host's job). The poster underneath is the same card, so the
 * module arriving swaps nothing visible: the map fades in over it.
 */
export function PlaneGate({ page, quality, phase, onDone }) {
    const scene = useScene(page, 'gate');
    const land = useLand(scene.mode === 'route');
    const landD = useMemo(() => landPath(land, scene), [land, scene]);
    const [{ els, ref }] = useState(createRegistry);
    const doneRef = useRef(onDone);
    const qualityRef = useRef(quality);
    const [startX, startY] = scene.start;

    useEffect(() => {
        doneRef.current = onDone;
        qualityRef.current = quality;
    });

    // The plane waits at the departure dot, nose along the route, before the first paint.
    useLayoutEffect(() => {
        const deg = ((pointAt(scene, 0).angle * 180) / Math.PI).toFixed(1);
        els.plane.setAttribute('transform', `translate(${startX.toFixed(2)} ${startY.toFixed(2)}) rotate(${deg}) scale(${BASE})`);
        els.shadow.setAttribute('transform', `translate(${(startX + 0.2).toFixed(2)} ${(startY + 0.7).toFixed(2)}) rotate(${deg}) scale(${(BASE * 0.94).toFixed(3)})`);
    }, [els, scene, startX, startY]);

    useEffect(() => {
        if (phase !== 'opening') return undefined;
        if (!els.card) return undefined;
        emitMoment('whoosh');
        const render = makeStage(els, scene, () => qualityRef.current);
        let elapsed = 0;
        let finished = false;
        const run = loop((dt) => {
            elapsed += dt * 1000;
            render(Math.min(elapsed, PLANE_OPEN_MS));
            if (elapsed >= PLANE_OPEN_MS && !finished) {
                finished = true;
                run.stop();
                doneRef.current?.();
            }
        }, { el: els.card });
        run.start();
        return () => run.stop();
    }, [els, phase, scene]);

    return (
        <span ref={ref('card')} className="pl-card" data-mode={scene.mode} data-quality={quality} data-phase={phase} aria-hidden="true">
            <EditionPoster id="plane" page={page} />
            <MapLayer scene={scene} landD={landD} className="pl-map" />
            <svg className="pl-fly" viewBox={`0 0 ${scene.cfg.w} ${scene.cfg.h}`} aria-hidden="true" focusable="false">
                <path ref={ref('trail')} className="pl-trail" d={routePath(scene)} pathLength="1" strokeDasharray="1" strokeDashoffset="1" />
                <circle ref={ref('ping')} className="pl-ping" cx={scene.end[0]} cy={scene.end[1]} r="1.8" />
                <g ref={ref('shadow')} className="pl-plane-shadow">
                    <path d="M4 0L-4-3.4-1.6 0-4 3.4z" />
                </g>
                <g ref={ref('plane')} className="pl-plane">
                    <g className="pl-bob"><PaperPlane /></g>
                </g>
            </svg>
            <svg ref={ref('letterSvg')} className="pl-letter" viewBox={`0 0 ${scene.cfg.w} ${scene.cfg.h}`} aria-hidden="true" focusable="false">
                <g ref={ref('letter')}>
                    <rect className="pl-sheet" x="0" y="0" width="33.34" height={scene.cfg.h} />
                    <g ref={ref('panel2')} transform="translate(33.33 0) scale(.001 1)">
                        <rect className="pl-sheet" x="0" y="0" width="33.34" height={scene.cfg.h} />
                        <rect ref={ref('shade2')} className="pl-shade" x="0" y="0" width="33.34" height={scene.cfg.h} />
                    </g>
                    <g ref={ref('panel3')} transform="translate(33.33 0) scale(.001 1)">
                        <rect className="pl-sheet" x="0" y="0" width="33.34" height={scene.cfg.h} />
                        <rect ref={ref('shade3')} className="pl-shade" x="0" y="0" width="33.34" height={scene.cfg.h} />
                    </g>
                    <g ref={ref('ink')} className="pl-ink">
                        <path d="M33.33 0V78.5M66.67 0V78.5" className="pl-crease" />
                        <path d="M14 20q4-3 8 0t8 0 8 0 8 0 8 0 8 0 8 0M14 31q4-3 8 0t8 0 8 0 8 0 8 0 8 0 8 0M14 42q4-3 8 0t8 0 8 0 8 0 8 0M14 53q4-3 8 0t8 0 8 0" />
                        <path className="pl-heart" d="M50 71.5c-6-4.6-9.4-7.6-9.4-11a4.6 4.6 0 0 1 9.4-1.6 4.6 4.6 0 0 1 9.4 1.6c0 3.4-3.4 6.4-9.4 11z" />
                    </g>
                </g>
            </svg>
        </span>
    );
}

/**
 * Hero: the route the plane flew, with the plane landed at the far end, and
 * the one line that says it. A small hop on the sign-off, none when motion is
 * reduced. "Replay the opening" is the host's.
 */
export function PlaneHero({ page, quality }) {
    const scene = useScene(page, 'hero');
    const land = useLand(scene.mode === 'route');
    const landD = useMemo(() => landPath(land, scene), [land, scene]);
    const hopRef = useRef(null);
    const { x, y, angle } = pointAt(scene, 1);

    useMoment('signoff', () => {
        if (quality === 'still' || !hopRef.current) return;
        tween(hopRef.current, [{ transform: 'translateY(0px)' }, { transform: 'translateY(-1.8px)', offset: 0.35 }, { transform: 'translateY(0px)' }, { transform: 'translateY(-0.7px)', offset: 0.75 }, { transform: 'translateY(0px)' }], { duration: 520, easing: 'ease-out' });
    });

    return (
        <div className="pl-hero" data-mode={scene.mode} data-quality={quality}>
            <span className="pl-hero-card">
                <MapLayer scene={scene} landD={landD} className="pl-hero-map">
                    <g transform={`translate(${(x + 0.3).toFixed(2)} ${(y + 0.9).toFixed(2)}) rotate(${((angle * 180) / Math.PI).toFixed(1)}) scale(1.1)`} className="pl-plane-shadow">
                        <path d="M4 0L-4-3.4-1.6 0-4 3.4z" />
                    </g>
                    <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${((angle * 180) / Math.PI).toFixed(1)}) scale(1.2)`}>
                        <g ref={hopRef} className="pl-hop"><PaperPlane /></g>
                    </g>
                </MapLayer>
            </span>
            {/* The dot stays with the city, so a wrap never starts a line with it. */}
            <p className="pl-hero-line">{routeLine(scene).replace(' \u00b7', '\u00a0\u00b7')}</p>
        </div>
    );
}
