'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Clock, Film, Gift, Mic } from 'lucide-react';
import Button from '@/components/ui/Button';
import Price from '@/components/ui/Price';
import Segmented from '@/components/ui/Segmented';
import CardPreview from '@/components/card-preview/CardPreview';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
// The tiny module, not '@/lib/motion' (which would put celebrate() and the
// confetti loader in the homepage's first-load JS).
import { prefersReducedMotion } from '@/lib/reducedMotion';
import { scrollToCreate, writePrefill } from '@/lib/prefill';
import { PLANS } from '@/lib/pricing';
import styles from '@/app/page.module.css';

// Sample cards per relationship. `relationship` uses the create flow's exact
// values (it is only prefilled when unambiguous); ids follow REL_IDS style.
const WHO = [
    { value: 'partner', label: 'Partner', name: 'Aanya', sender: 'Ravi', theme: 'royal', relationship: 'Partner' },
    { value: 'mom', label: 'Mom', name: 'Maa', sender: 'Ishaan', theme: 'sunset', relationship: 'Mom' },
    { value: 'dad', label: 'Dad', name: 'Papa', sender: 'Meera', theme: 'midnight', relationship: 'Dad' },
    {
        value: 'bestfriend',
        label: (
            <>
                <span className="sm:hidden">Bestie</span>
                <span className="hidden sm:inline">Best friend</span>
            </>
        ),
        name: 'Rohan',
        sender: 'Kabir',
        theme: 'neon',
        relationship: 'Best Friend',
    },
    { value: 'sibling', label: 'Sibling', name: 'Pooja', sender: 'Arjun', theme: 'princess', relationship: null },
];

const POINTS = [
    { icon: Clock, text: PLANS.premiere.outcomes[0] },
    { icon: Mic, text: PLANS.premiere.outcomes[1] },
    { icon: Film, text: PLANS.premiere.outcomes[2] },
    { icon: Gift, text: PLANS.premiere.outcomes[3] },
];

const COUNT_FROM = 12;
const OPEN_HOLD_MS = 4200;

const pad = (n) => String(n).padStart(2, '0');

function Chip({ children, className }) {
    return (
        <span
            className={cn(
                'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full bg-[rgba(18,14,12,.78)] px-2.5 text-xs font-semibold text-velvet-ink ring-1 ring-velvet-line',
                className,
            )}
        >
            {children}
        </span>
    );
}

/**
 * The Premiere showcase (homepage velvet band, before #pricing).
 * Client component that server-renders. A royal phone card in gift mode with
 * a ticking demo countdown, a voice-note chip and a film chip; the
 * "Who is it for" control swaps the sample. Pointer tilt only on fine
 * pointers (rAF, 6deg max, transform only). No canvas, no GSAP.
 */
export default function CinemaShowcase() {
    const [who, setWho] = useState('partner');
    const [secs, setSecs] = useState(COUNT_FROM);
    const sample = WHO.find((w) => w.value === who) || WHO[0];
    const opened = secs <= 0;

    const sceneRef = useRef(null);
    const tiltRef = useRef(null);

    // Demo countdown: ticks only while visible and the tab is visible.
    useEffect(() => {
        const node = sceneRef.current;
        if (!node) return undefined;
        let visible = false;
        let timer = 0;
        const tick = () => {
            window.clearTimeout(timer);
            if (!visible || document.visibilityState !== 'visible') return;
            timer = window.setTimeout(() => {
                // At zero, hold: the effect below restarts the countdown
                // after OPEN_HOLD_MS so the "opened" frame is actually seen.
                setSecs((s) => (s <= 0 ? s : s - 1));
                tick();
            }, 1000);
        };
        const io = typeof IntersectionObserver === 'function'
            ? new IntersectionObserver((entries) => {
                visible = entries.some((e) => e.isIntersecting);
                node.toggleAttribute('data-offscreen', !visible);
                tick();
            }, { threshold: 0.2 })
            : null;
        io?.observe(node);
        const onVis = () => tick();
        document.addEventListener('visibilitychange', onVis);
        return () => {
            io?.disconnect();
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVis);
        };
    }, []);

    // Hold the "opened" frame a little longer than one tick.
    useEffect(() => {
        if (!opened) return undefined;
        const t = window.setTimeout(() => setSecs(COUNT_FROM), OPEN_HOLD_MS);
        return () => window.clearTimeout(t);
    }, [opened]);

    // Pointer tilt (fine pointers only, never on touch or reduced motion).
    useEffect(() => {
        const scene = sceneRef.current;
        const card = tiltRef.current;
        if (!scene || !card) return undefined;
        if (typeof window.matchMedia !== 'function') return undefined;
        if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches || prefersReducedMotion()) return undefined;
        let raf = 0;
        let target = null;
        const apply = () => {
            raf = 0;
            if (!target) return;
            card.style.transform = `rotateX(${target.rx.toFixed(2)}deg) rotateY(${target.ry.toFixed(2)}deg)`;
        };
        const onMove = (e) => {
            const r = scene.getBoundingClientRect();
            const x = (e.clientX - r.left) / r.width - 0.5;
            const y = (e.clientY - r.top) / r.height - 0.5;
            target = { rx: Math.max(-6, Math.min(6, -y * 12)), ry: Math.max(-6, Math.min(6, x * 12)) };
            card.dataset.tilting = 'true';
            if (!raf) raf = window.requestAnimationFrame(apply);
        };
        const onLeave = () => {
            target = null;
            if (raf) window.cancelAnimationFrame(raf);
            raf = 0;
            card.dataset.tilting = 'false';
            card.style.transform = '';
        };
        scene.addEventListener('pointermove', onMove);
        scene.addEventListener('pointerleave', onLeave);
        return () => {
            scene.removeEventListener('pointermove', onMove);
            scene.removeEventListener('pointerleave', onLeave);
            if (raf) window.cancelAnimationFrame(raf);
        };
    }, []);

    const startPremiere = (e) => {
        e.preventDefault();
        writePrefill({
            plan: 'premiere',
            source: 'showcase',
            ...(sample.relationship ? { relationship: sample.relationship } : {}),
        });
        track('showcase_cta_click', { path: '/#premiere' });
        scrollToCreate();
    };

    const overlay = (
        <>
            <Chip>
                <span className="text-gold-300">Preview</span>
                <span aria-hidden="true" className="h-3 w-px bg-velvet-line" />
                <span className="tabular-nums">{opened ? 'Opened at 12:00 AM' : `Opens in 00:00:${pad(secs)}`}</span>
            </Chip>
            <Chip>
                <span className={cn(styles.eq, 'text-gold-300')} aria-hidden="true">
                    <span /><span /><span /><span />
                </span>
                <span className="tabular-nums">0:24 · From {sample.sender}</span>
            </Chip>
            <Chip>
                <Film size={12} strokeWidth={1.75} className="text-gold-300" aria-hidden="true" />
                Birthday film
            </Chip>
        </>
    );

    return (
        <section id="premiere" aria-labelledby="premiere-title" className="relative scroll-mt-20 max-md:scroll-mt-0">
            <div className="mx-auto grid max-w-6xl gap-10 px-4 pb-14 pt-16 sm:px-6 lg:grid-cols-12 lg:grid-rows-[auto_auto] lg:gap-x-12 lg:gap-y-8 lg:pb-20 lg:pt-24">
                <div className="lg:col-span-6 lg:row-start-1 lg:self-end">
                    <p className="eyebrow-velvet">Premiere</p>
                    <h2 id="premiere-title" className="mt-3 font-display text-display-l text-balance text-velvet-ink">
                        Make it land at midnight.
                    </h2>
                    <p className="mt-4 max-w-lg text-body-l text-velvet-muted text-pretty">
                        Premiere opens at 12:00 AM on their birthday, plays your voice, and ends with a film made from your photos.
                    </p>

                    <div className={cn('mt-7 max-w-[520px]', styles.whoFor)}>
                        <p className="mb-2 text-sm font-medium text-velvet-muted" aria-hidden="true">Who is it for?</p>
                        <Segmented
                            ariaLabel="Who is it for"
                            tone="velvet"
                            options={WHO.map(({ value, label }) => ({ value, label }))}
                            value={who}
                            onChange={setWho}
                        />
                    </div>

                    <ul className="mt-7 hidden gap-x-6 gap-y-3 sm:grid sm:grid-cols-2">
                        {POINTS.map(({ icon: Icon, text }) => (
                            <li key={text} className="flex items-start gap-2.5 text-[15px] leading-snug text-velvet-ink/90">
                                <Icon size={18} strokeWidth={1.75} className="mt-px shrink-0 text-gold-300" aria-hidden="true" />
                                <span className="text-pretty">{text}</span>
                            </li>
                        ))}
                    </ul>

                </div>

                <div className="lg:col-span-6 lg:col-start-7 lg:row-span-2 lg:row-start-1 lg:self-center">
                    <div ref={sceneRef} className={cn('relative mx-auto w-fit', styles.tiltScene)}>
                        <span
                            className="pointer-events-none absolute left-1/2 top-1/2 -z-10 aspect-square w-[150%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(242,193,78,.14),transparent_70%)]"
                            aria-hidden="true"
                        />
                        <div ref={tiltRef} className={styles.tilt} data-tilting="false">
                            <div key={`${sample.value}-${opened ? 'open' : 'gift'}`} className={styles.revealSwap}>
                                <CardPreview
                                    theme={sample.theme}
                                    variant="paid"
                                    mode={opened ? 'full' : 'gift'}
                                    size="phone"
                                    name={sample.name}
                                    sender={sample.sender}
                                    message={opened ? 'You were the first thing I thought of at midnight.' : ''}
                                    overlay={overlay}
                                />
                            </div>
                        </div>
                    </div>
                    <p className="mt-4 text-center text-sm text-velvet-muted">
                        A preview with a sample name. Yours counts down to their real birthday.
                    </p>
                </div>

                <div className="flex flex-col items-stretch gap-4 sm:items-start lg:col-span-6 lg:row-start-2 lg:self-start">
                    <ShowcaseCtas onStart={startPremiere} />
                </div>
            </div>
        </section>
    );
}

function ShowcaseCtas({ onStart }) {
    return (
        <>
            <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-center sm:gap-5">
                <Button as="a" href="#create" variant="vip" size="lg" onClick={onStart} trailing={<ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />}>
                    Start a Premiere card
                </Button>
                <p className="text-center text-sm text-velvet-muted sm:text-left">
                    <span className="font-semibold text-velvet-ink"><Price tier="card_premiere" /></span> one-time, after you make the card
                </p>
            </div>
            <Link
                href="/premium?occasion=anniversary&for=partner"
                prefetch={false}
                className="inline-flex min-h-[44px] items-center gap-1.5 self-center text-[15px] text-velvet-ink underline decoration-velvet-muted/60 decoration-1 underline-offset-4 transition-colors hover:decoration-velvet-ink sm:self-start"
            >
                For a partner or anniversary? Try the Love Letter Universe
            </Link>
        </>
    );
}
