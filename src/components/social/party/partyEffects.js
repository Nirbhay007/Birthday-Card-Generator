/**
 * The live party's visuals, drawn straight into the DOM (no React): other
 * people's pointers, and emoji floating up the screen.
 *
 * Pointers arrive up to 15 times a second per person, so they never go
 * through React state: each person gets one small element whose transform is
 * set per frame. The layer sits inside main.bgc-main (position: relative), so
 * pointer positions are fractions of the card page and scroll with it. A
 * pointer that stops fades out after 2.5 s; one that wakes up again ripples
 * (that is how a phone's touch shows up: a spark where a finger landed).
 *
 * Nothing here is created under reduced motion or while the person has hidden
 * party effects: PartyLayer does not build the engine then.
 *
 *   const fx = createPartyEffects({ colorOf, nameOf });
 *   fx.cursors([[p, x, y], ...]);   fx.emoji(p, k);   fx.remove(p);   fx.destroy();
 */

import { EMOJI } from '../../../../party/protocol.js';

const IDLE_MS = 2500;
const MAX_FLOATERS = 14;

export function createPartyEffects({ colorOf, nameOf, doc = typeof document === 'undefined' ? null : document }) {
    if (!doc) return null;
    const host = doc.querySelector('main.bgc-main') || doc.body;
    const layer = doc.createElement('div');
    layer.className = 'bgen-pt-layer';
    layer.setAttribute('aria-hidden', 'true');
    host.appendChild(layer);
    const floaters = doc.createElement('div');
    floaters.className = 'bgen-pt-floaters';
    floaters.setAttribute('aria-hidden', 'true');
    doc.body.appendChild(floaters);

    const cursors = new Map(); // participant id → { el, timer }
    const timers = new Set();

    function make(p) {
        const el = doc.createElement('div');
        el.className = 'bgen-pt-cursor';
        el.style.setProperty('--c', colorOf(p));
        const dot = doc.createElement('span');
        dot.className = 'bgen-pt-dot';
        const name = doc.createElement('span');
        name.className = 'bgen-pt-name';
        name.textContent = nameOf(p);
        el.append(dot, name);
        layer.appendChild(el);
        const entry = { el, timer: 0 };
        cursors.set(p, entry);
        return entry;
    }

    return {
        /** u = [[participantId, x, y], ...] with x, y in 0-1 of the card page. */
        cursors(u) {
            const width = layer.clientWidth;
            const height = layer.clientHeight;
            if (!width || !height) return;
            for (const [p, x, y] of u) {
                if (typeof x !== 'number' || typeof y !== 'number') continue;
                const entry = cursors.get(p) || make(p);
                const { el } = entry;
                const fresh = !el.style.transform;
                const wasOn = el.classList.contains('is-on');
                if (fresh) el.style.transition = 'none';
                const left = Math.round(x * width);
                el.style.transform = `translate3d(${left}px, ${Math.round(y * height)}px, 0)`;
                el.classList.toggle('is-left', left + 11 + el.lastChild.offsetWidth > width - 4);
                if (fresh) {
                    // Land the first position without gliding in from the corner.
                    void el.offsetWidth;
                    el.style.transition = '';
                }
                if (!wasOn) {
                    el.classList.add('is-on');
                    el.classList.remove('is-spark');
                    void el.offsetWidth;
                    el.classList.add('is-spark');
                }
                window.clearTimeout(entry.timer);
                entry.timer = window.setTimeout(() => el.classList.remove('is-on', 'is-spark'), IDLE_MS);
            }
        },

        /** An emoji from participant p, floating up from a random spot near the bottom. */
        emoji(p, k) {
            const glyph = EMOJI[k];
            if (!glyph || floaters.childElementCount >= MAX_FLOATERS) return;
            const el = doc.createElement('span');
            el.className = 'bgen-pt-float';
            el.textContent = glyph;
            el.style.left = `${8 + Math.random() * 78}%`;
            el.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 90)}px`);
            floaters.appendChild(el);
            const done = () => {
                el.remove();
                timers.delete(timer);
            };
            const timer = window.setTimeout(done, 2700);
            timers.add(timer);
            el.addEventListener('animationend', done, { once: true });
        },

        /** Someone left: take their pointer away. */
        remove(p) {
            const entry = cursors.get(p);
            if (!entry) return;
            window.clearTimeout(entry.timer);
            entry.el.remove();
            cursors.delete(p);
        },

        destroy() {
            cursors.forEach((entry) => window.clearTimeout(entry.timer));
            cursors.clear();
            timers.forEach((timer) => window.clearTimeout(timer));
            timers.clear();
            layer.remove();
            floaters.remove();
        },
    };
}
