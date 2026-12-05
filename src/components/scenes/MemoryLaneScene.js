'use client';

/* eslint-disable @next/next/no-img-element -- card photos are storage or blob URLs rendered as-is */
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { getDeviceTier, prefersReducedMotion } from '@/lib/motion';
import styles from './MemoryLane.module.css';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const COUNT_MS = 500;
const TYPE_STEP_MS = 28;
const TYPE_MAX_MS = 1800;

const hasYear = (photo) => Number.isInteger(photo?.year) && !!photo.url;

function istYear() {
    try {
        return Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date()));
    } catch {
        return new Date().getFullYear();
    }
}

const monthName = (month) => (Number.isInteger(month) && month >= 1 && month <= 12 ? MONTHS[month - 1] : '');

// Basic Latin through Latin Extended-B, plus general punctuation (curly quotes, dashes).
const latinish = (ch) => {
    const code = ch.codePointAt(0);
    return code <= 0x24f || (code >= 0x2000 && code <= 0x206f);
};

/**
 * Words, each an array of the units that appear one by one: letters for Latin
 * text, whole words in other scripts (Devanagari, Tamil...), where a span per
 * letter could break the shaping.
 */
function typedUnits(text) {
    const letters = Array.from(text).every(latinish);
    const words = text.split(/\s+/).filter(Boolean).map((word) => (letters ? Array.from(word) : [word]));
    return { letters, words };
}

function Caption({ text, typed }) {
    if (!typed) return <figcaption className={styles.caption}>{text}</figcaption>;
    const { letters, words } = typedUnits(text);
    const total = words.reduce((sum, word) => sum + word.length, 0);
    const step = Math.min(letters ? TYPE_STEP_MS : TYPE_STEP_MS * 4, TYPE_MAX_MS / Math.max(1, total));
    const starts = words.map((_, w) => words.slice(0, w).reduce((sum, word) => sum + word.length, 0));
    return (
        <figcaption className={styles.caption} style={{ '--step': `${step}ms` }}>
            <span className={styles.sr}>{text}</span>
            <span aria-hidden="true">
                {words.map((units, w) => (
                    <span key={w}>
                        <span className={styles.word}>
                            {units.map((unit, u) => (
                                <span key={u} className={styles.ch} style={{ '--i': starts[w] + u }}>{unit}</span>
                            ))}
                        </span>{' '}
                    </span>
                ))}
            </span>
        </figcaption>
    );
}

/**
 * MemoryLaneScene({ photos, name, age, birthdayDate, reducedMotion, lowTier, onDone })
 *
 * "Through the years": dated photos slide in along a spine of years, the year
 * counts up, captions type themselves, and it ends "and today, Riya, 25".
 * Mount with dynamic(() => import(...), { ssr: false }); props only, no fetch,
 * no tracking, no audio (ducking would pause the song), nothing fixed.
 *
 *   photos         client photos with a year: [{ id, url, year, month?, caption? }]
 *                  (splitLanePhotos(...).dated; sorted again here by year, month)
 *   name, age      the closing line; age is left out when unknown
 *   birthdayDate   'YYYY-MM-DD'; its year is where the last count-up ends
 *                  (else this year in India, and never before the last photo)
 *   reducedMotion  force the calm version (else prefers-reduced-motion)
 *   lowTier        force the light version (else html[data-tier=low])
 *   onDone         once, when the closing line has been shown; with reduced
 *                  motion, right after the first frame
 *
 * <section data-scene="memory-lane" data-state="ready|playing|done">, a list
 * `ol > li[data-year]`. Captions and years have screen-reader twins.
 */
export default function MemoryLaneScene({ photos, name = '', age = null, birthdayDate = '', reducedMotion, lowTier, onDone }) {
    const titleId = useId();
    const rootRef = useRef(null);
    const doneRef = useRef(onDone);
    const finishedRef = useRef(false);
    const [phase, setPhase] = useState('ready');
    const [motion] = useState(() => {
        if (reducedMotion ?? prefersReducedMotion()) return 'reduced';
        return (lowTier ?? getDeviceTier() === 'low') ? 'low' : 'full';
    });

    useEffect(() => {
        doneRef.current = onDone;
    });

    const items = useMemo(
        () => (Array.isArray(photos) ? photos : []).filter(hasYear).sort((a, b) => a.year - b.year || (a.month || 0) - (b.month || 0)),
        [photos],
    );
    const lastYear = items.length ? items[items.length - 1].year : istYear();
    const finalYear = Math.max(lastYear, /^\d{4}-/.test(birthdayDate || '') ? Number(birthdayDate.slice(0, 4)) : istYear());
    const who = String(name || '').trim();
    const years = Number(age);
    const closing = `and today${who ? `, ${who}` : ''}${Number.isFinite(years) && years > 0 ? `, ${years}` : ''}`;
    const signature = items.map((photo) => `${photo.id || photo.url}:${photo.year}`).join('|');

    useEffect(() => {
        const root = rootRef.current;
        if (!root) return undefined;
        const finish = () => {
            if (finishedRef.current) return;
            finishedRef.current = true;
            setPhase('done');
            doneRef.current?.();
        };

        if (motion === 'reduced') {
            const frame = requestAnimationFrame(finish);
            return () => cancelAnimationFrame(frame);
        }

        const frames = new Set();
        const timers = new Set();
        const countUp = (el, from, to) => {
            if (!el || from === to) return;
            const start = performance.now();
            const tick = (now) => {
                const t = Math.min(1, (now - start) / COUNT_MS);
                el.textContent = String(Math.round(from + (to - from) * (1 - (1 - t) ** 3)));
                if (t < 1) frames.add(requestAnimationFrame(tick));
            };
            el.textContent = String(from);
            frames.add(requestAnimationFrame(tick));
        };
        const nodes = [...root.querySelectorAll('[data-lane-node]')];
        // Show an item. `animate` is false for items already scrolled past.
        const reveal = (node, animate) => {
            if (node.dataset.on === 'true') return;
            node.dataset.on = 'true';
            setPhase((current) => (current === 'ready' ? 'playing' : current));
            const to = Number(node.dataset.countTo);
            if (animate && Number.isFinite(to)) {
                const index = nodes.indexOf(node);
                const before = Number(nodes[index - 1]?.dataset.countTo);
                const from = Number.isFinite(before) ? before : to - Math.min(8, Math.max(0, to - 1900));
                countUp(node.querySelector('[data-count]'), from, to);
            }
            if (node.dataset.laneNode === 'today') timers.add(window.setTimeout(finish, animate ? 700 : 0));
        };

        if (typeof IntersectionObserver !== 'function') {
            nodes.forEach((node) => reveal(node, false));
            return () => timers.forEach((timer) => window.clearTimeout(timer));
        }
        const observer = new IntersectionObserver((entries) => {
            for (const entry of entries) {
                const above = entry.boundingClientRect.top < 0 && !entry.isIntersecting;
                if (!entry.isIntersecting && !above) continue;
                reveal(entry.target, !above);
                observer.unobserve(entry.target);
            }
        }, { threshold: 0.25, rootMargin: '0px 0px -8% 0px' });
        nodes.filter((node) => node.dataset.on !== 'true').forEach((node) => observer.observe(node));
        return () => {
            observer.disconnect();
            frames.forEach((frame) => cancelAnimationFrame(frame));
            timers.forEach((timer) => window.clearTimeout(timer));
        };
    }, [motion, signature]);

    if (items.length === 0) return null;

    return (
        <section
            ref={rootRef}
            className={styles.root}
            data-scene="memory-lane"
            data-state={phase}
            data-motion={motion}
            aria-labelledby={titleId}
        >
            <h2 id={titleId} className={styles.title}>Through the years</h2>
            <ol className={styles.list}>
                {items.map((photo) => {
                    const month = monthName(photo.month);
                    return (
                    <li key={photo.id || photo.url} className={styles.item} data-year={photo.year} data-lane-node="year" data-count-to={photo.year}>
                        <span className={styles.spine} aria-hidden="true" />
                        <span className={styles.dot} aria-hidden="true" />
                        <p className={styles.when}>
                            <span className={styles.year} aria-hidden="true" data-count="">{photo.year}</span>
                            {month ? <span className={styles.month} aria-hidden="true">{month}</span> : null}
                            <span className={styles.sr}>{month ? `${month} ` : ''}{photo.year}</span>
                        </p>
                        <figure className={styles.figure}>
                            <div className={styles.frame}>
                                <img
                                    className={styles.photo}
                                    src={photo.url}
                                    alt={`Memory from ${photo.year}`}
                                    loading="lazy"
                                    decoding="async"
                                    draggable={false}
                                    onError={(event) => {
                                        event.currentTarget.style.visibility = 'hidden';
                                    }}
                                />
                            </div>
                            {photo.caption ? <Caption text={photo.caption} typed={motion === 'full'} /> : null}
                        </figure>
                    </li>
                    );
                })}
            </ol>
            <div className={styles.today} data-lane-node="today" data-count-to={finalYear} data-today="">
                <span className={styles.dot} aria-hidden="true" />
                <p className={styles.todayYear} aria-hidden="true" data-count="">{finalYear}</p>
                <p className={styles.todayLine}>{closing}</p>
            </div>
        </section>
    );
}
