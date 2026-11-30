'use client';

import { useEffect, useRef } from 'react';

/**
 * Lightweight canvas night sky: twinkling stars + an occasional shooting star.
 *
 * Budget rules (DESIGN.md §10):
 * - DPR capped at 1.5 (1 on the low tier), half the stars on the low tier.
 * - The loop runs only while the canvas is on screen (IntersectionObserver),
 *   the tab is visible, and the film overlay is closed. At most one sky is
 *   ever animating: the film sets html[data-prm-film="open"].
 * - Reduced motion: one static frame, no loop.
 * - 30fps on the low tier.
 */
export default function Starfield({ density = 1, className = '' }) {
    const ref = useRef(null);

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return undefined;
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;
        const root = document.documentElement;
        const low = root?.dataset?.tier === 'low';
        const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const isMobile = Math.min(window.innerWidth, window.innerHeight) < 640;
        const dpr = low ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
        const frameGap = low ? 1000 / 30 : 0;
        let raf = 0;
        let w = 0;
        let h = 0;
        let stars = [];
        let meteors = [];
        let nextMeteor = performance.now() + 2500;
        let inView = false;
        let lastDraw = 0;

        const seed = () => {
            const base = (isMobile ? 64 : 140) * density;
            const count = Math.max(12, Math.round(low ? base / 2 : base));
            stars = Array.from({ length: count }, () => ({
                x: Math.random() * w,
                y: Math.random() * h,
                r: Math.random() * 1.3 + 0.3,
                p: Math.random() * Math.PI * 2,
                s: 0.35 + Math.random() * 1.1,
                warm: Math.random() < 0.24,
            }));
        };

        const resize = () => {
            const parent = canvas.parentElement;
            if (!parent) return;
            const rect = parent.getBoundingClientRect();
            w = Math.max(1, rect.width);
            h = Math.max(1, rect.height);
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
            canvas.style.width = `${w}px`;
            canvas.style.height = `${h}px`;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            seed();
        };

        const filmOpen = () => root?.dataset?.prmFilm === 'open';

        const paint = (t) => {
            ctx.clearRect(0, 0, w, h);
            for (const st of stars) {
                const tw = reduced ? 0.75 : 0.4 + 0.6 * Math.abs(Math.sin((t / 1000) * st.s + st.p));
                ctx.globalAlpha = tw;
                ctx.fillStyle = st.warm ? '#f7dc9a' : '#fff6e8';
                ctx.beginPath();
                ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
            if (reduced) return;
            if (t > nextMeteor && meteors.length < 1) {
                meteors.push({ x: Math.random() * w * 0.7 + w * 0.15, y: -20, vx: -4 - Math.random() * 3, vy: 3 + Math.random() * 2, life: 1 });
                nextMeteor = t + 4500 + Math.random() * 5000;
            }
            meteors = meteors.filter((m) => m.life > 0 && m.y < h + 60);
            for (const m of meteors) {
                m.x += m.vx;
                m.y += m.vy;
                m.life -= 0.02;
                const grad = ctx.createLinearGradient(m.x, m.y, m.x - m.vx * 12, m.y - m.vy * 12);
                grad.addColorStop(0, `rgba(251,231,176,${0.85 * m.life})`);
                grad.addColorStop(1, 'rgba(251,231,176,0)');
                ctx.strokeStyle = grad;
                ctx.lineWidth = 1.6;
                ctx.beginPath();
                ctx.moveTo(m.x, m.y);
                ctx.lineTo(m.x - m.vx * 12, m.y - m.vy * 12);
                ctx.stroke();
            }
        };

        const loop = (t) => {
            raf = 0;
            if (!inView || document.hidden || reduced) return;
            if (!filmOpen() && (!frameGap || t - lastDraw >= frameGap)) {
                lastDraw = t;
                paint(t);
            }
            raf = requestAnimationFrame(loop);
        };
        const start = () => {
            if (!raf && inView && !document.hidden && !reduced) raf = requestAnimationFrame(loop);
        };
        const stop = () => {
            if (raf) cancelAnimationFrame(raf);
            raf = 0;
        };

        resize();
        paint(performance.now());

        let io = null;
        if (typeof IntersectionObserver === 'function') {
            io = new IntersectionObserver(
                ([entry]) => {
                    inView = !!entry?.isIntersecting;
                    if (inView) start();
                    else stop();
                },
                { threshold: 0.01 }
            );
            io.observe(canvas);
        } else {
            inView = true;
            start();
        }

        let resizeTimer = 0;
        const onResize = () => {
            clearTimeout(resizeTimer);
            resizeTimer = setTimeout(() => {
                resize();
                paint(performance.now());
            }, 150);
        };
        const onVis = () => {
            if (document.hidden) stop();
            else start();
        };
        window.addEventListener('resize', onResize);
        document.addEventListener('visibilitychange', onVis);
        return () => {
            stop();
            clearTimeout(resizeTimer);
            io?.disconnect();
            window.removeEventListener('resize', onResize);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, [density]);

    return <canvas ref={ref} className={className} aria-hidden="true" />;
}
