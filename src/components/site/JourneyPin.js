'use client';

import { useEffect, useRef, useState } from 'react';
import { Heart, Mic } from 'lucide-react';
import CardPreview from '@/components/card-preview/CardPreview';
import { cn } from '@/lib/utils';
import styles from '@/app/page.module.css';

const PHOTOS = ['/sample-memory.jpg', '/sample-memory.jpg', '/sample-memory.jpg'];

const SCENES = [
    {
        id: 'gift',
        step: '01',
        title: 'They tap the gift',
        body: 'Your link opens on a wrapped gift with their name on it. One tap and it bursts open, confetti and all.',
        sceneClass: styles.scene1,
        visual: (
            <>
                <CardPreview theme="fun" mode="gift" size="md" name="Ananya" />
                <span className={styles.tapRing} aria-hidden="true" />
            </>
        ),
    },
    {
        id: 'candles',
        step: '02',
        title: 'They blow out the candles',
        body: 'They blow into the phone and the flames really go out. No mic? A tap works too.',
        sceneClass: styles.scene2,
        visual: (
            <>
                <CardPreview theme="elegant" mode="cake" size="md" name="Ananya" />
                <span className={styles.blowChip} aria-hidden="true">
                    <Mic size={14} strokeWidth={1.75} />
                    Blow to make a wish
                </span>
            </>
        ),
    },
    {
        id: 'memories',
        step: '03',
        title: 'Your memories unfold',
        body: 'Your words, your photos and their song, on their screen to replay all year, not lost in a chat.',
        sceneClass: styles.scene3,
        visual: (
            <>
                <CardPreview
                    theme="fun"
                    mode="full"
                    size="md"
                    name="Ananya"
                    sender="Ravi"
                    message="Here’s to midnight cake and terrible dancing."
                    photos={PHOTOS}
                />
                <span className={styles.loveChip} aria-hidden="true">
                    <Heart size={14} strokeWidth={1.75} />
                    Send love
                </span>
            </>
        ),
    },
];

/**
 * #how-it-works: "What they'll experience", three scenes.
 * - md+ (motion allowed): a sticky stack; each scene is 80svh and the one
 *   underneath recedes (CSS scroll-driven, inside @supports).
 * - Phones (motion allowed): an 86vw snap carousel with progress dots.
 * - Reduced motion: static stacked cards.
 * Each scene's mini loop plays only while it is >= 60% visible.
 * No GSAP.
 */
export default function JourneyPin() {
    const listRef = useRef(null);
    const [active, setActive] = useState(0);

    useEffect(() => {
        const list = listRef.current;
        if (!list) return undefined;
        const slides = Array.from(list.children);
        if (typeof IntersectionObserver !== 'function') {
            slides.forEach((s) => { s.dataset.playing = 'true'; });
            return undefined;
        }
        // In the md+ sticky stack a later scene covers the earlier ones, which
        // still count as "visible" to IntersectionObserver. So only the
        // top-most scene that is >= 60% in view plays its mini loop.
        const inView = new Set();
        const io = new IntersectionObserver(
            (entries) => {
                for (const e of entries) {
                    const i = slides.indexOf(e.target);
                    if (i < 0) continue;
                    if (e.isIntersecting && e.intersectionRatio >= 0.6) inView.add(i);
                    else inView.delete(i);
                }
                const top = inView.size ? Math.max(...inView) : -1;
                slides.forEach((s, i) => { s.dataset.playing = i === top ? 'true' : 'false'; });
                if (top >= 0) setActive(top);
            },
            { threshold: [0, 0.6, 1] },
        );
        slides.forEach((s) => io.observe(s));
        return () => io.disconnect();
    }, []);

    return (
        <section id="how-it-works" aria-labelledby="journey-title" className="scroll-mt-20 max-md:scroll-mt-0 py-12 lg:py-16">
            <div className="mx-auto mb-8 max-w-6xl px-4 sm:px-6 lg:mb-12">
                <div className="max-w-2xl">
                    <h2 id="journey-title" className="font-display text-display-l text-balance text-ink">
                        What they’ll experience
                    </h2>
                    <p className="mt-4 max-w-xl text-body-l text-muted text-pretty">
                        You send one link on WhatsApp. Then come three moments that are all theirs.
                    </p>
                </div>
            </div>

            <ol ref={listRef} className={styles.journey}>
                {SCENES.map((scene) => (
                    <li key={scene.id} className={styles.slide} data-playing="false">
                        <div className={styles.scene}>
                            <div className={styles.copy}>
                                <p className="font-display text-sm font-bold tabular-nums text-brand-600" aria-hidden="true">
                                    {scene.step}
                                </p>
                                <h3 className="mt-2 font-display text-display-m text-ink text-balance">{scene.title}</h3>
                                <p className="mt-3 max-w-md text-base leading-relaxed text-muted text-pretty md:text-body-l">{scene.body}</p>
                            </div>
                            <div className={cn(styles.visual, scene.sceneClass)} aria-hidden="true">
                                {scene.visual}
                            </div>
                        </div>
                    </li>
                ))}
            </ol>

            <div className={styles.journeyDots} aria-hidden="true">
                {SCENES.map((scene, i) => (
                    <span key={scene.id} className={styles.journeyDot} data-on={i === active ? 'true' : 'false'} />
                ))}
            </div>
        </section>
    );
}

export { JourneyPin };
