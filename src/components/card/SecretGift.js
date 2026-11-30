'use client';

import { useEffect, useRef, useState } from 'react';
import { Gift } from 'lucide-react';
import { celebrate, haptic, prefersReducedMotion } from '@/lib/motion';
import { track } from '@/lib/track';

const REVEAL_AT = 0.6;
const BRUSH = 34;

/**
 * Paint the gold foil. Adapted from the retired Birthday Quest scratch card,
 * now DPR-aware, pointer-event based and themed.
 */
function paintFoil(canvas) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = rect.width;
    const h = rect.height;

    const foil = ctx.createLinearGradient(0, 0, w, h);
    foil.addColorStop(0, '#C8962B');
    foil.addColorStop(0.28, '#F7DC9A');
    foil.addColorStop(0.5, '#E0B04A');
    foil.addColorStop(0.72, '#FBE7B0');
    foil.addColorStop(1, '#C8962B');
    ctx.fillStyle = foil;
    ctx.fillRect(0, 0, w, h);

    // Fine diagonal grain so it reads as foil, not a flat block.
    ctx.strokeStyle = 'rgba(107, 74, 15, 0.08)';
    ctx.lineWidth = 1;
    for (let x = -h; x < w; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + h, h);
        ctx.stroke();
    }

    ctx.fillStyle = 'rgba(28, 25, 23, 0.78)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '600 16px system-ui, -apple-system, sans-serif';
    ctx.fillText('Scratch here', w / 2, h / 2 - 9);
    ctx.font = '500 13px system-ui, -apple-system, sans-serif';
    ctx.fillStyle = 'rgba(28, 25, 23, 0.6)';
    ctx.fillText('with your finger', w / 2, h / 2 + 12);
    return { ctx, w, h };
}

/**
 * SecretGift({ text, sender })
 * "There's one more thing…": a gold scratch card over the secret gift. At 60%
 * scratched it reveals (celebrate('secret'), secret_gift_reveal). A plain
 * button is always there as the accessible way in; under reduced motion it is
 * the only way in.
 */
export default function SecretGift({ text, sender, quiet = false }) {
    const canvasRef = useRef(null);
    const [revealed, setRevealed] = useState(false);
    const [reduced] = useState(() => prefersReducedMotion());
    const revealedRef = useRef(false);
    const cardRef = useRef(null);
    const quietRef = useRef(quiet);

    useEffect(() => {
        quietRef.current = quiet;
    }, [quiet]);

    const reveal = () => {
        if (revealedRef.current) return;
        revealedRef.current = true;
        setRevealed(true);
        haptic('success');
        celebrate('secret', { el: cardRef.current });
        if (!quietRef.current) track('secret_gift_reveal', { path: '/b/[id]#premiere' });
    };

    useEffect(() => {
        if (reduced || revealed) return undefined;
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        let foil = paintFoil(canvas);
        if (!foil) return undefined;

        let drawing = false;
        let last = null;
        let lastCheck = 0;
        let lastHaptic = 0;

        const point = (e) => {
            const r = canvas.getBoundingClientRect();
            return { x: e.clientX - r.left, y: e.clientY - r.top };
        };
        const measure = () => {
            try {
                const { width, height } = canvas;
                const data = foil.ctx.getImageData(0, 0, width, height).data;
                let clear = 0;
                let total = 0;
                // Every 8th pixel is plenty for a percentage.
                for (let i = 3; i < data.length; i += 32) {
                    total += 1;
                    if (data[i] < 40) clear += 1;
                }
                if (total && clear / total >= REVEAL_AT) reveal();
            } catch {
                reveal();
            }
        };
        const scratch = (p) => {
            const { ctx } = foil;
            ctx.globalCompositeOperation = 'destination-out';
            ctx.strokeStyle = '#000';
            ctx.globalAlpha = 1;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.lineWidth = BRUSH;
            ctx.beginPath();
            if (last) ctx.moveTo(last.x, last.y);
            else ctx.moveTo(p.x - 0.1, p.y);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
            last = p;
            const t = performance.now();
            if (t - lastCheck > 140) {
                lastCheck = t;
                measure();
            }
            if (t - lastHaptic > 120) {
                lastHaptic = t;
                haptic('tap');
            }
        };
        const down = (e) => {
            drawing = true;
            last = null;
            try { canvas.setPointerCapture(e.pointerId); } catch { }
            scratch(point(e));
        };
        const move = (e) => {
            if (!drawing) return;
            const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
            for (const ev of events.length ? events : [e]) scratch(point(ev));
        };
        const up = () => {
            if (!drawing) return;
            drawing = false;
            last = null;
            measure();
        };
        let resizeTimer = 0;
        const onResize = () => {
            window.clearTimeout(resizeTimer);
            resizeTimer = window.setTimeout(() => {
                if (!revealedRef.current) foil = paintFoil(canvas) || foil;
            }, 200);
        };

        canvas.addEventListener('pointerdown', down);
        canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerup', up);
        canvas.addEventListener('pointercancel', up);
        canvas.addEventListener('lostpointercapture', up);
        window.addEventListener('resize', onResize);
        return () => {
            canvas.removeEventListener('pointerdown', down);
            canvas.removeEventListener('pointermove', move);
            canvas.removeEventListener('pointerup', up);
            canvas.removeEventListener('pointercancel', up);
            canvas.removeEventListener('lostpointercapture', up);
            window.removeEventListener('resize', onResize);
            window.clearTimeout(resizeTimer);
        };
    }, [reduced, revealed]);

    const from = typeof sender === 'string' && sender.trim() ? sender.trim() : null;

    return (
        <section aria-labelledby="bgc-secret-title" className="text-center">
            <h2 id="bgc-secret-title" className="bgc-heading m-0 text-[1.75rem] font-bold leading-tight">
                There&rsquo;s one more thing&hellip;
            </h2>
            <p className="bgc-muted m-0 mt-2 text-[15px]">
                {from ? `${from} hid a secret gift for you.` : 'A secret gift, just for you.'}
            </p>

            <div
                ref={cardRef}
                className="bgc-panel relative mx-auto mt-5 w-full max-w-[420px] overflow-hidden rounded-3xl"
                style={{ minHeight: 168, ...(revealed ? { borderColor: 'rgba(242, 193, 78, 0.6)' } : null) }}
            >
                <div
                    className="flex min-h-[168px] flex-col items-center justify-center gap-2 px-6 py-7"
                    aria-hidden={!revealed}
                    style={{
                        transition: 'transform 420ms cubic-bezier(0.16,1,0.3,1), opacity 420ms',
                        transform: revealed || reduced ? 'scale(1)' : 'scale(0.97)',
                        opacity: revealed || !reduced ? 1 : 0,
                    }}
                >
                    <Gift size={22} strokeWidth={1.75} className="bgc-ink" aria-hidden="true" />
                    <p className="bgc-heading m-0 text-[1.375rem] font-bold leading-snug" style={{ textWrap: 'balance' }}>
                        {revealed ? text : reduced ? '' : text}
                    </p>
                </div>

                {!revealed && !reduced ? (
                    <canvas
                        ref={canvasRef}
                        className="absolute inset-0 h-full w-full cursor-pointer"
                        style={{ touchAction: 'none' }}
                        aria-hidden="true"
                    />
                ) : null}

                {!revealed && reduced ? (
                    <div className="absolute inset-0 grid place-items-center" style={{ background: '#E0B04A' }}>
                        <Gift size={30} strokeWidth={1.75} color="#1C1917" aria-hidden="true" />
                    </div>
                ) : null}
            </div>

            <p className="sr-only" aria-live="polite">{revealed ? `Your secret gift: ${text}` : ''}</p>

            {!revealed ? (
                <button type="button" onClick={() => reveal()} className="bgc-btn bgc-btn-ghost mt-4 px-5 text-[15px]">
                    Reveal your secret gift
                </button>
            ) : null}
        </section>
    );
}
