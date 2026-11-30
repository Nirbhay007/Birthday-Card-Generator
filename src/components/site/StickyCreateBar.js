'use client';

import { useEffect, useState } from 'react';
import Button from '@/components/ui/Button';
import Price from '@/components/ui/Price';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { hasCreateStarted, PREFILL_EVENT, scrollToCreate } from '@/lib/prefill';

/**
 * StickyCreateBar: the phone-only bottom bar (hidden from lg).
 *
 * Shows once the hero has scrolled away (a sentinel, #hero-end) and hides
 * while #create is >= 15% visible, the footer is visible, the keyboard is
 * open (visualViewport) or creation has started. It also reads the page
 * section passing underneath it (the bottom 10% of the viewport):
 * - [data-sticky-zone="hide"] (the final CTA, which has the same two
 *   actions): the bar steps aside instead of stacking a second
 *   "Create a free card" on top of that section's own button.
 * - [data-sticky-zone="velvet"] (the Premiere showcase + pricing room): the
 *   bar takes the room's velvet skin, with the free action as a velvet
 *   outline button (DESIGN.md §4: on velvet only buying actions are filled).
 * IntersectionObserver only, no scroll listeners. Slides with translateY
 * over 240ms (instant under reduced motion); when hidden it is inert.
 */
export default function StickyCreateBar() {
    const [s, setS] = useState({ past: false, create: false, footer: false, keyboard: false, started: false, hideZone: false, velvet: false });
    const visible = s.past && !s.create && !s.footer && !s.keyboard && !s.started && !s.hideZone;
    const velvet = s.velvet;

    useEffect(() => {
        const cleanups = [];
        const patch = (p) => setS((prev) => {
            const next = { ...prev, ...p, started: hasCreateStarted() };
            for (const k of Object.keys(next)) if (next[k] !== prev[k]) return next;
            return prev;
        });

        if (typeof IntersectionObserver === 'function') {
            // The sentinel sits at the end of the hero. We observe the hero
            // itself, which ends exactly there: an instant jump (anchor link,
            // reduced motion) from the top straight past it still flips from
            // intersecting to not, whereas a 1px sentinel below the fold
            // would never have intersected at all.
            const sentinel = document.getElementById('hero-end');
            const hero = sentinel?.closest('section') || sentinel;
            if (hero) {
                const io = new IntersectionObserver(([e]) => {
                    if (!e) return;
                    patch({ past: !e.isIntersecting && e.boundingClientRect.bottom <= 0 });
                });
                io.observe(hero);
                cleanups.push(() => io.disconnect());
            }
            const create = document.getElementById('create');
            if (create) {
                const io = new IntersectionObserver(([e]) => {
                    if (!e) return;
                    const vh = e.rootBounds?.height || window.innerHeight;
                    patch({ create: e.isIntersecting && (e.intersectionRatio >= 0.15 || e.intersectionRect.height >= vh * 0.5) });
                }, { threshold: [0, 0.15, 0.3, 0.6, 1] });
                io.observe(create);
                cleanups.push(() => io.disconnect());
            }
            const footer = document.querySelector('[data-site-footer]');
            if (footer) {
                const io = new IntersectionObserver(([e]) => {
                    if (!e) return;
                    patch({ footer: e.isIntersecting });
                });
                io.observe(footer);
                cleanups.push(() => io.disconnect());
            }
            // Which zones sit under the bar: the root is the bottom 10% of
            // the viewport, where the bar lives.
            const zones = Array.from(document.querySelectorAll('[data-sticky-zone]'));
            if (zones.length) {
                const under = new Set();
                const io = new IntersectionObserver((entries) => {
                    for (const e of entries) {
                        if (e.isIntersecting) under.add(e.target);
                        else under.delete(e.target);
                    }
                    const kinds = new Set(Array.from(under, (el) => el.getAttribute('data-sticky-zone')));
                    patch({ hideZone: kinds.has('hide'), velvet: kinds.has('velvet') });
                }, { rootMargin: '-90% 0px 0px 0px' });
                zones.forEach((z) => io.observe(z));
                cleanups.push(() => io.disconnect());
            }
        }

        const vv = window.visualViewport;
        if (vv) {
            const onResize = () => patch({ keyboard: vv.height < window.innerHeight * 0.75 });
            vv.addEventListener('resize', onResize);
            cleanups.push(() => vv.removeEventListener('resize', onResize));
        }

        const onPrefill = () => patch({});
        window.addEventListener(PREFILL_EVENT, onPrefill);
        cleanups.push(() => window.removeEventListener(PREFILL_EVENT, onPrefill));

        return () => cleanups.forEach((fn) => fn());
    }, []);

    const onCreate = () => {
        track('sticky_cta_click');
        scrollToCreate({ focusId: 'recipientName' });
    };

    return (
        <div
            data-skin={velvet ? 'velvet' : 'paper'}
            className={cn(
                'fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] lg:hidden',
                'transition-[transform,opacity,background-color,border-color] duration-240 ease-expo motion-reduce:transition-none',
                velvet ? 'border-velvet-line bg-velvet/[0.96]' : 'border-line bg-paper/[0.96]',
                visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-full opacity-0',
            )}
            inert={!visible}
            aria-hidden={!visible}
        >
            <div className="mx-auto flex h-16 max-w-xl items-center gap-2.5 px-4">
                <Button size="md" variant={velvet ? 'velvet' : 'primary'} className="h-12 min-w-0 flex-1" onClick={onCreate}>
                    Create a free card
                </Button>
                <a
                    href="#pricing"
                    className={cn(
                        'press inline-flex h-12 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-4 text-sm font-semibold transition-colors duration-160',
                        velvet
                            ? 'border-gold-400/60 text-gold-300 hover:bg-gold-400/10'
                            : 'border-gold-600 text-gold-800 hover:bg-gold-soft',
                    )}
                >
                    Plans from <Price tier="card_vip" />
                </a>
            </div>
        </div>
    );
}

export { StickyCreateBar };
