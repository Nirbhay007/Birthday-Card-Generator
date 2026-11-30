'use client';

/* eslint-disable @next/next/no-img-element -- decorative lazy polaroid inside a CSS-only demo */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import CardPreview from '@/components/card-preview/CardPreview';
import { prefersReducedMotion } from '@/lib/reducedMotion';
import { trackViewOnce } from './InViewMark';
import { useDisplayName } from './HeroNameForm';
import styles from './HeroStage.module.css';

// The Unwrap: a 9s loop (seconds → ms). Each beat lasts until the next one.
const BEATS = [
    { scene: 'idle', at: 0 },
    { scene: 'tap', at: 1200 },
    { scene: 'open', at: 1500 },
    { scene: 'title', at: 2100 },
    { scene: 'cake', at: 3200 },
    { scene: 'blow', at: 5000 },
    { scene: 'memory', at: 6200 },
    { scene: 'reset', at: 8400 },
];
const LOOP_MS = 9000;
const FADE_IN_MS = 300;
const INDEX = Object.fromEntries(BEATS.map((b, i) => [b.scene, i]));

// 16 confetti pieces: angle, distance, rotation and colour are fixed so the
// server and client markup always match.
const PALETTE = ['#ff69b4', '#ffb23e', '#f9a8d4', '#c5401a', '#fde68a', '#fb7185'];
const PIECES = Array.from({ length: 16 }, (_, i) => {
    const angle = (-90 + (i - 7.5) * 13) * (Math.PI / 180);
    const dist = 70 + ((i * 37) % 5) * 14;
    return {
        dx: `${Math.round(Math.cos(angle) * dist)}px`,
        dy: `${Math.round(Math.sin(angle) * dist * 0.9)}px`,
        r: `${(i % 2 ? 1 : -1) * (160 + ((i * 53) % 4) * 60)}deg`,
        c: PALETTE[i % PALETTE.length],
        d: `${(i % 4) * 22}ms`,
    };
});

const LABELS = {
    gift: 'Demo card: open the gift',
    blow: 'Demo card: blow out the candles',
    relight: 'Demo card: light the candles again',
};

function labelFor(scene) {
    if (scene === 'idle' || scene === 'tap') return LABELS.gift;
    if (scene === 'blow' || scene === 'memory' || scene === 'out') return LABELS.relight;
    return LABELS.blow;
}

function saveDataOn() {
    try {
        return !!navigator.connection?.saveData;
    } catch {
        return false;
    }
}

/**
 * HeroStage: "The Unwrap". A phone frame around a real CardPreview, played
 * as a CSS scene loop. The loop only runs while >= 40% of the stage is
 * visible and the tab is visible; it starts after idle (or 1.2s after load)
 * and never autoplays with Data Saver. Reduced motion renders the final
 * frame, and taps swap state instantly.
 */
export default function HeroStage() {
    const name = useDisplayName();
    const stageRef = useRef(null);
    const phoneRef = useRef(null);
    const timer = useRef(0);
    const beat = useRef(0);
    const mode = useRef('auto'); // 'auto' | 'static' (reduced motion) | 'manual' (Data Saver)
    const live = useRef({ started: false, visible: false, pageVisible: true });
    const [label, setLabel] = useState(LABELS.gift);

    const setScene = useCallback((scene) => {
        const stage = stageRef.current;
        if (!stage) return;
        stage.dataset.scene = scene;
        setLabel(labelFor(scene));
    }, []);

    const canRun = () => mode.current === 'auto' && live.current.started && live.current.visible && live.current.pageVisible;

    const schedule = useCallback(function run(index) {
        window.clearTimeout(timer.current);
        const stage = stageRef.current;
        if (!stage) return;
        beat.current = index;
        const b = BEATS[index];
        if (b.scene === 'idle' && stage.dataset.scene === 'reset') {
            // Snap everything back while the screen is dark, then fade in.
            stage.dataset.snap = 'true';
            setScene('idle');
            void stage.offsetHeight;
            window.requestAnimationFrame(() => {
                if (stageRef.current) stageRef.current.dataset.snap = 'false';
            });
        } else {
            setScene(b.scene);
        }
        if (!canRun()) return;
        const nextIndex = (index + 1) % BEATS.length;
        const until = nextIndex === 0 ? LOOP_MS - FADE_IN_MS : BEATS[nextIndex].at;
        const wait = Math.max(120, until - b.at + (b.scene === 'idle' && index === 0 ? FADE_IN_MS : 0));
        timer.current = window.setTimeout(() => run(nextIndex), wait);
    }, [setScene]);

    const resume = useCallback(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const running = canRun();
        stage.dataset.run = running ? 'true' : 'false';
        if (running) {
            delete stage.dataset.offscreen;
            schedule(beat.current);
        } else {
            window.clearTimeout(timer.current);
            stage.dataset.offscreen = '';
        }
    }, [schedule]);

    // Measure the gift and the cake so the fx layer can line up with them.
    const measure = useCallback(() => {
        const phone = phoneRef.current;
        const stage = stageRef.current;
        if (!phone || !stage) return;
        const gift = phone.querySelector('[data-part="gift"]');
        const cake = phone.querySelector('[data-part="cake"]');
        if (gift) {
            stage.style.setProperty('--gx', `${gift.offsetLeft + gift.offsetWidth / 2}px`);
            stage.style.setProperty('--gy', `${gift.offsetTop + gift.offsetHeight / 2}px`);
        }
        if (cake) {
            // The cake is scaled from its top edge (layout boxes ignore transforms).
            const scale = parseFloat(window.getComputedStyle(cake).scale) || 1;
            stage.style.setProperty('--kx', `${cake.offsetLeft + cake.offsetWidth / 2}px`);
            stage.style.setProperty('--ky', `${cake.offsetTop}px`);
            stage.style.setProperty('--kb', `${cake.offsetTop + cake.offsetHeight * scale}px`);
        }
    }, []);

    useEffect(() => {
        measure();
    }, [name, measure]);

    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return undefined;
        const cleanups = [];

        if (typeof ResizeObserver === 'function') {
            const ro = new ResizeObserver(() => measure());
            ro.observe(stage);
            cleanups.push(() => ro.disconnect());
        }

        if (prefersReducedMotion()) {
            mode.current = 'static';
            stage.dataset.static = 'true';
            setScene('final');
            return () => cleanups.forEach((fn) => fn());
        }
        if (saveDataOn()) {
            mode.current = 'manual';
            setScene('final');
            return () => cleanups.forEach((fn) => fn());
        }

        live.current.pageVisible = document.visibilityState === 'visible';
        const onVisibility = () => {
            live.current.pageVisible = document.visibilityState === 'visible';
            resume();
        };
        document.addEventListener('visibilitychange', onVisibility);
        cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));

        if (typeof IntersectionObserver === 'function') {
            const io = new IntersectionObserver(
                (entries) => {
                    const e = entries[entries.length - 1];
                    const next = !!e && e.isIntersecting && e.intersectionRatio >= 0.4;
                    if (next === live.current.visible) return;
                    live.current.visible = next;
                    resume();
                },
                { threshold: [0, 0.4, 0.6, 1] },
            );
            io.observe(stage);
            cleanups.push(() => io.disconnect());
        } else {
            live.current.visible = true;
        }

        // Start after the page settles: idle callback, or 1.2s after load.
        let idleId = 0;
        let startTimer = 0;
        const start = () => {
            if (live.current.started) return;
            live.current.started = true;
            measure();
            resume();
        };
        const afterLoad = () => {
            if (typeof window.requestIdleCallback === 'function') {
                idleId = window.requestIdleCallback(start, { timeout: 1200 });
            } else {
                startTimer = window.setTimeout(start, 1200);
            }
        };
        if (document.readyState === 'complete') afterLoad();
        else {
            window.addEventListener('load', afterLoad, { once: true });
            cleanups.push(() => window.removeEventListener('load', afterLoad));
        }
        cleanups.push(() => {
            if (idleId && typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(idleId);
            window.clearTimeout(startTimer);
            window.clearTimeout(timer.current);
        });

        return () => cleanups.forEach((fn) => fn());
    }, [measure, resume, setScene]);

    const onTap = () => {
        const stage = stageRef.current;
        if (!stage) return;
        const scene = stage.dataset.scene || 'idle';
        trackViewOnce('hero_demo_interact');

        if (mode.current !== 'auto') {
            // Static / Data Saver: swap between lit and blown, instantly.
            if (scene === 'out') setScene('final');
            else {
                setScene('out');
                import('@/lib/motion').then((m) => m.celebrate('small', { el: stage })).catch(() => { });
            }
            return;
        }

        live.current.started = true;
        if (scene === 'idle' || scene === 'tap') {
            schedule(INDEX.open);
        } else if (scene === 'blow' || scene === 'memory') {
            schedule(INDEX.cake);
        } else if (scene === 'reset') {
            schedule(INDEX.idle);
        } else {
            schedule(INDEX.blow);
            const cake = stage.querySelector('[data-part="cake"]');
            import('@/lib/motion').then((m) => m.celebrate('small', { el: cake || stage })).catch(() => { });
        }
    };

    return (
        <div className="relative">
            <div ref={stageRef} className={styles.stage} data-scene="idle" data-run="false">
                <div ref={phoneRef} className={styles.phone}>
                    <span className={styles.glow} aria-hidden="true" />
                    <CardPreview
                        key={name}
                        theme="fun"
                        variant="free"
                        size="phone"
                        name={name}
                        sender="Ravi"
                        message="Here’s to midnight cake and terrible dancing."
                        scene="stage"
                    />
                    <div className={styles.fx} aria-hidden="true">
                        <span className={styles.ring} />
                        <span className={styles.dot} />
                        {PIECES.map((p, i) => (
                            <span
                                key={i}
                                className={styles.piece}
                                style={{ '--dx': p.dx, '--dy': p.dy, '--r': p.r, '--c': p.c, '--d': p.d }}
                            />
                        ))}
                        <span className={styles.wind} />
                        <span className={styles.wind} />
                        <span className={styles.polaroid}>
                            <img src="/sample-memory-240.webp" alt="" width={120} height={120} loading="lazy" decoding="async" draggable={false} />
                        </span>
                        <span className={styles.chip}>
                            <Sparkles size={14} strokeWidth={1.75} />
                            Wish made
                        </span>
                    </div>
                    <button type="button" className={styles.hit} aria-label={label} onClick={onTap} />
                </div>
            </div>
        </div>
    );
}

export { HeroStage };
