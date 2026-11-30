'use client';

import { useEffect, useRef, useState } from 'react';
import { Heart } from 'lucide-react';
import { haptic, prefersReducedMotion } from '@/lib/motion';

const HEART_PATH = 'M12 21s-7.5-4.6-9.6-9.2C.9 8.4 3 4.5 6.8 4.5c2.1 0 3.6 1.1 4.4 2.6.8-1.5 2.3-2.6 4.4-2.6 3.8 0 5.9 3.9 4.4 7.3C19.5 16.4 12 21 12 21z';
const MAX_LIVE = 18;

function rand(min, max) {
    return min + Math.random() * (max - min);
}

/**
 * Spawn one heart on a randomized curve: a cubic-ish path approximated with
 * four keyframes (rise, drift, rotate, fade) over ~900ms. Transform + opacity
 * only, via WAAPI; the node removes itself when done.
 */
function spawnHeart(layer, color) {
    if (!layer || layer.childElementCount >= MAX_LIVE) return;
    const size = rand(22, 38);
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    el.setAttribute('viewBox', '0 0 24 24');
    el.setAttribute('width', String(size));
    el.setAttribute('height', String(size));
    el.setAttribute('aria-hidden', 'true');
    el.style.position = 'absolute';
    el.style.left = `calc(50% - ${size / 2}px)`;
    el.style.bottom = '18px';
    el.style.pointerEvents = 'none';
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', HEART_PATH);
    path.setAttribute('fill', color);
    el.appendChild(path);
    layer.appendChild(el);

    const dx = rand(-70, 70);
    const c1 = rand(-40, 40);
    const rise = rand(150, 230);
    const rot = rand(-28, 28);
    const anim = el.animate(
        [
            { transform: 'translate(0, 0) scale(0.4) rotate(0deg)', opacity: 0 },
            { transform: `translate(${c1 * 0.4}px, -${rise * 0.22}px) scale(1.1) rotate(${rot * 0.3}deg)`, opacity: 1, offset: 0.16 },
            { transform: `translate(${c1}px, -${rise * 0.6}px) scale(1) rotate(${rot * 0.7}deg)`, opacity: 0.95, offset: 0.55 },
            { transform: `translate(${dx}px, -${rise}px) scale(0.8) rotate(${rot}deg)`, opacity: 0 },
        ],
        { duration: rand(820, 980), easing: 'cubic-bezier(0.2, 0.6, 0.35, 1)', delay: rand(0, 90), fill: 'both' },
    );
    const done = () => el.remove();
    anim.onfinish = done;
    anim.oncancel = done;
}

/**
 * HeartsBurst({ count, onLove, note })
 * "Send love • N". Every tap throws 3 hearts and grows a combo ("x12");
 * counting/deduping is the parent's job (onLove).
 */
export default function HeartsBurst({ count = 0, onLove, note }) {
    const layerRef = useRef(null);
    const btnRef = useRef(null);
    const comboTimer = useRef(0);
    const [combo, setCombo] = useState(0);

    useEffect(() => () => window.clearTimeout(comboTimer.current), []);

    const tap = () => {
        haptic('tap');
        if (!prefersReducedMotion() && typeof Element !== 'undefined' && Element.prototype.animate) {
            let color = '#ff4f9a';
            try {
                const host = btnRef.current?.closest('[data-theme]');
                if (host) color = getComputedStyle(host).getPropertyValue('--accent-color').trim() || color;
            } catch { }
            for (let i = 0; i < 3; i += 1) spawnHeart(layerRef.current, color);
        }
        setCombo((c) => c + 1);
        window.clearTimeout(comboTimer.current);
        comboTimer.current = window.setTimeout(() => setCombo(0), 1200);
        onLove?.();
    };

    return (
        <div className="flex flex-col items-center text-center">
            <div className="relative">
                <div ref={layerRef} className="pointer-events-none absolute inset-x-0 bottom-0 h-0 overflow-visible" aria-hidden="true" />
                {combo > 1 ? (
                    <span
                        key={combo}
                        className="pop-in bgc-btn-accent absolute -right-3 -top-4 z-10 rounded-full px-2.5 py-1 text-sm font-bold tabular-nums shadow-lift"
                        aria-hidden="true"
                    >
                        x{combo}
                    </span>
                ) : null}
                <button
                    ref={btnRef}
                    type="button"
                    onClick={tap}
                    className="bgc-btn bgc-chip relative h-14 px-7 text-base"
                    aria-label="Send love to this birthday page"
                >
                    <Heart size={20} strokeWidth={1.75} aria-hidden="true" style={{ color: 'var(--accent-color)', fill: 'var(--accent-color)' }} />
                    <span>{count > 0 ? `Send love • ${count}` : 'Be the first to send love!'}</span>
                </button>
            </div>
            {note ? <p className="bgc-muted m-0 mt-3 max-w-xs text-sm">{note}</p> : null}
        </div>
    );
}
