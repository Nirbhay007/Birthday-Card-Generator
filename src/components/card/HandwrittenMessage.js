'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { PenLine, Type } from 'lucide-react';
import { cn } from '@/lib/utils';
import { getLook } from '@/lib/cardLooks';
import { prefersReducedMotion } from '@/lib/reducedMotion';
import styles from './HandwrittenMessage.module.css';

/**
 * HandwrittenMessage (VIP letter).
 *
 * Contract:
 *   <HandwrittenMessage text={message} recipientName={...} senderName={...}
 *                       theme={clientPage.theme} className={...} />
 *   Paid cards (clientPage.ent.handwriting): the message writes itself in
 *   ink on paper, then settles into readable text with a "Read as text"
 *   toggle. Reduced motion → the finished letter, no animation. The full
 *   message text is always in the DOM for screen readers and copy.
 *
 * Optional props (all default off, so mounting with the contract props alone
 * never repeats a line the page already shows):
 *   showSalutation  write "Dear {recipientName}," above the message
 *   showSignoff     write "With love, {senderName}" under it
 *   recipientName / senderName otherwise only name the letter for screen readers.
 *
 * How it works: the message is one real text node, masked line by line. The
 * line boxes are measured with Range rects (so a short last line takes
 * proportionally less time), and a rAF loop moves a two-layer CSS mask plus
 * the pen nib along them. Total time scales with length and is capped at
 * 6 s, so a 2,000-character letter never drags. The write-on waits for the
 * handwriting font (1.8 s at most) and for the letter to scroll into view;
 * a tap on the paper or on "Read as text" finishes it at once. Without mask
 * support or under prefers-reduced-motion the finished letter shows
 * immediately. Server markup is the finished letter too, so nothing is
 * hidden before JavaScript runs.
 */

const MS_PER_CHAR = 26;
const MIN_MS = 1800;
const MAX_MS = 6000; // brief: cap the whole write-on at about 6 s
const START_DELAY_MS = 450;
const FONT_WAIT_MS = 1800;
const PAD_RATIO = 0.12; // keep in step with --hw-pad in the CSS module
const NIB_W = 22;
const NIB_H = 28;

function maskSupported() {
    try {
        const probe = 'linear-gradient(#000, #000)';
        return !!(window.CSS && (CSS.supports('mask-image', probe) || CSS.supports('-webkit-mask-image', probe)));
    } catch {
        return false;
    }
}

/** Where each written line sits, relative to the .body box. */
function measureLines(body, textEl) {
    const bodyRect = body.getBoundingClientRect();
    const lh = parseFloat(getComputedStyle(textEl).lineHeight);
    if (!bodyRect.width || !Number.isFinite(lh) || lh <= 0) return null;
    const lines = [];
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.nodeValue || !node.nodeValue.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of range.getClientRects()) {
            if (r.width < 1) continue;
            const cy = r.top + r.height / 2 - bodyRect.top;
            const left = r.left - bodyRect.left;
            const right = r.right - bodyRect.left;
            const line = lines.find((l) => Math.abs(l.cy - cy) < lh * 0.4);
            if (line) {
                line.left = Math.min(line.left, left);
                line.right = Math.max(line.right, right);
            } else {
                lines.push({ cy, left, right });
            }
        }
    }
    if (!lines.length) return null;
    lines.sort((a, b) => a.cy - b.cy);
    const rows = lines.map((l) => ({ top: l.cy - lh / 2, left: l.left, right: l.right, w: Math.max(1, l.right - l.left) }));
    const cum = [0];
    rows.forEach((row, i) => cum.push(cum[i] + row.w));
    return { lh, rows, cum, total: cum[cum.length - 1] };
}

function Nib({ nibRef }) {
    return (
        <svg ref={nibRef} className={styles.nib} width={NIB_W} height={NIB_H} viewBox="0 0 22 28" aria-hidden="true" focusable="false">
            {/* A fountain-pen nib, tip at the bottom-left corner of its box. */}
            <path d="M1 27 L5 13 Q8 5 18 1 Q21 8 17 17 Z" fill="#c8963a" stroke="#7a5617" strokeWidth="1" strokeLinejoin="round" />
            <path d="M1 27 L11 10" stroke="#7a5617" strokeWidth="1" strokeLinecap="round" fill="none" />
            <circle cx="12.5" cy="9" r="1.6" fill="#7a5617" />
        </svg>
    );
}

export default function HandwrittenMessage({
    text,
    recipientName,
    senderName,
    theme,
    className,
    showSalutation = false,
    showSignoff = false,
}) {
    const clean = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    const look = getLook(theme);
    const salutation = showSalutation && recipientName ? `Dear ${recipientName},` : '';
    const signoff = showSignoff && senderName ? `With love, ${senderName}` : '';

    const [mode, setMode] = useState('ink'); // 'ink' | 'text'
    const [phase, setPhase] = useState('done'); // 'done' | 'ready' | 'writing'
    const bodyRef = useRef(null);
    const textRef = useRef(null);
    const nibRef = useRef(null);
    const finishRef = useRef(null);
    const playedRef = useRef(false);
    const lastTextRef = useRef(clean);

    useLayoutEffect(() => {
        if (lastTextRef.current !== clean) {
            lastTextRef.current = clean;
            playedRef.current = false;
        }
        const body = bodyRef.current;
        const textEl = textRef.current;
        const nibEl = nibRef.current;
        if (!clean || !body || !textEl || playedRef.current || mode === 'text' || prefersReducedMotion() || !maskSupported()) {
            setPhase('done');
            return undefined;
        }

        // From here the letter is masked away until it starts writing.
        setPhase('ready');
        body.style.setProperty('--hw-done', '0px');
        body.style.setProperty('--hw-cur', '0px');

        const total = clean.length + salutation.length + signoff.length;
        const duration = Math.min(MAX_MS, Math.max(MIN_MS, total * MS_PER_CHAR));
        let m = null;
        let progress = 0;
        let started = 0;
        let raf = 0;
        let startTimer = 0;
        let fontTimer = 0;
        let io = null;
        let ro = null;
        let alive = true;
        let writing = false;

        const apply = (p) => {
            if (!m) return;
            const front = p * m.total;
            let i = 0;
            while (i < m.rows.length - 1 && front > m.cum[i + 1]) i += 1;
            const row = m.rows[i];
            const frac = Math.min(1, Math.max(0, (front - m.cum[i]) / row.w));
            const pad = m.lh * PAD_RATIO;
            const x = row.left + frac * row.w + (frac >= 1 ? 20 : 0);
            body.style.setProperty('--hw-done', `${Math.max(0, row.top - pad).toFixed(1)}px`);
            body.style.setProperty('--hw-cur', `${x.toFixed(1)}px`);
            if (nibEl) {
                const nx = row.left + frac * row.w;
                const ny = row.top + m.lh * 0.78 + Math.sin(performance.now() / 85) * 1.1;
                nibEl.style.transform = `translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px) rotate(28deg) translate(0px, -${NIB_H}px)`;
            }
        };

        const teardownObservers = () => {
            io?.disconnect();
            ro?.disconnect();
            io = null;
            ro = null;
        };

        const finish = () => {
            if (!alive) return;
            alive = false;
            window.cancelAnimationFrame(raf);
            window.clearTimeout(startTimer);
            window.clearTimeout(fontTimer);
            teardownObservers();
            playedRef.current = true;
            body.style.removeProperty('--hw-done');
            body.style.removeProperty('--hw-cur');
            nibEl?.classList.remove(styles.nibOn);
            setPhase('done');
        };
        finishRef.current = finish;

        const tick = (now) => {
            if (!alive) return;
            if (!started) started = now;
            progress = Math.min(1, (now - started) / duration);
            apply(progress);
            if (progress < 1) raf = window.requestAnimationFrame(tick);
            else finish();
        };

        const begin = () => {
            if (!alive || writing || !m) return;
            writing = true;
            playedRef.current = true;
            setPhase('writing');
            nibEl?.classList.add(styles.nibOn);
            raf = window.requestAnimationFrame(tick);
        };

        let visible = typeof IntersectionObserver !== 'function';
        let measured = false;
        const maybeStart = () => {
            if (!measured || !visible || writing || startTimer) return;
            startTimer = window.setTimeout(begin, START_DELAY_MS);
        };

        const remeasure = () => {
            if (!alive) return;
            const next = measureLines(body, textEl);
            if (!next) {
                finish();
                return;
            }
            m = next;
            if (writing) apply(progress);
        };

        // Wait for the handwriting font (a late swap changes every line
        // break), but never longer than FONT_WAIT_MS.
        const afterFonts = () => {
            if (!alive || measured) return;
            window.clearTimeout(fontTimer);
            remeasure();
            if (!alive) return;
            measured = true;
            if (typeof ResizeObserver === 'function') {
                ro = new ResizeObserver(() => remeasure());
                ro.observe(body);
            }
            maybeStart();
        };
        // Reading the geometry forces layout, which is what asks the browser
        // to fetch the font in the first place.
        void body.offsetHeight;
        const fontsReady = document.fonts?.ready;
        fontTimer = window.setTimeout(afterFonts, FONT_WAIT_MS);
        if (fontsReady && typeof fontsReady.then === 'function') fontsReady.then(afterFonts).catch(afterFonts);
        else afterFonts();

        if (typeof IntersectionObserver === 'function') {
            io = new IntersectionObserver((entries) => {
                if (entries.some((e) => e.isIntersecting)) {
                    visible = true;
                    maybeStart();
                }
            // A long letter is taller than the screen, so no minimum share of
            // it can be required: start once its top edge is on screen.
            }, { threshold: 0.01, rootMargin: '0px 0px -12% 0px' });
            io.observe(body);
        }

        return () => {
            alive = false;
            window.cancelAnimationFrame(raf);
            window.clearTimeout(startTimer);
            window.clearTimeout(fontTimer);
            teardownObservers();
            if (finishRef.current === finish) finishRef.current = null;
            nibEl?.classList.remove(styles.nibOn);
        };
        // salutation / signoff lengths only tune the duration; the text drives a replay.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [clean, mode]);

    const label = senderName && recipientName
        ? `A handwritten letter from ${senderName} to ${recipientName}`
        : 'A handwritten letter';
    const masked = phase !== 'done';

    return (
        <section
            aria-label={label}
            className={cn(styles.root, mode === 'text' && styles.plain, className)}
            data-phase={phase}
            data-mode={mode}
            style={{ '--hw-paper': look.letter.paper, '--hw-ink': look.letter.ink, '--hw-edge': look.letter.edge }}
        >
            {/* A tap on the paper while it writes finishes the letter. */}
            <div className={styles.paper} onClick={() => finishRef.current?.()}>
                {/* The mask lives on .body; the nib sits beside it so the mask never clips it. */}
                <div className={styles.stage}>
                    <div ref={bodyRef} className={cn(styles.body, masked && styles.pending)}>
                        {salutation ? <span className={styles.salut}>{salutation}</span> : null}
                        <p ref={textRef} className={styles.text}>{clean}</p>
                        {signoff ? <span className={styles.sign}>{signoff}</span> : null}
                    </div>
                    <Nib nibRef={nibRef} />
                </div>
            </div>
            {clean ? (
                <div className={styles.actions}>
                    <button
                        type="button"
                        className={styles.toggle}
                        onClick={() => {
                            finishRef.current?.();
                            setMode((v) => (v === 'ink' ? 'text' : 'ink'));
                        }}
                    >
                        {mode === 'ink' ? <Type size={16} strokeWidth={1.75} aria-hidden="true" /> : <PenLine size={16} strokeWidth={1.75} aria-hidden="true" />}
                        {mode === 'ink' ? 'Read as text' : 'Show handwriting'}
                    </button>
                </div>
            ) : null}
        </section>
    );
}
