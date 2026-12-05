'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Menu, X } from 'lucide-react';
import WhatsNew from '@/components/WhatsNew';
import { cn } from '@/lib/utils';
import { track } from '@/lib/track';
import { scrollToCreate } from '@/lib/prefill';

// Route-safe: every link works from any page. The FAQ lives on the homepage
// and in the footer; Occasions takes its place here. `current` is a page key
// (or several) that marks the link as the current page.
const NAV_LINKS = [
    { href: '/#how-it-works', label: 'How it works', id: 'how' },
    { href: '/#themes', label: 'Looks', id: 'looks' },
    { href: '/#pricing', label: 'Pricing', id: 'pricing' },
    { href: '/wishes', label: 'Wishes', id: 'wishes', current: 'wishes' },
    { href: '/occasions', label: 'Occasions', id: 'occasions', current: ['occasions', 'anniversary'] },
];

// The two free tools (no index page): shown in the phone menu.
const TOOL_LINKS = [
    { href: '/tools/age-calculator', label: 'Age calculator' },
    { href: '/tools/birthday-countdown', label: 'Birthday countdown' },
];

const isCurrent = (link, current) => !!link.current && (Array.isArray(link.current) ? link.current.includes(current) : link.current === current);

/**
 * SiteNavClient({ current, langs }): the sticky marketing nav (h-16), rendered
 * by SiteNav (the server wrapper that decides which language pages are live).
 *
 * langs: [{ id: 'hi' | 'hinglish', href, label, lang }] the approved Hindi and
 * Hinglish landings, shown in the phone menu next to the free tools.
 *
 * - The "Create free card" pill is FIRST in the DOM (and in tab order) at
 *   every width; on / it scrolls to the generator instead of navigating.
 * - Solid paper at every pointer (no translucency or blur): a see-through
 *   bar turns muddy grey over the velvet rooms (DESIGN.md §12: no
 *   glassmorphism on marketing chrome).
 * - A hairline appears once the page scrolls (IntersectionObserver sentinel).
 * - Phones: a CSS top sheet (y -12px → 0 + opacity, 240ms) that closes on
 *   Escape and on any press outside the header (so a touch on the scrim
 *   closes it instead of scrolling the page), focuses its first link and
 *   returns focus to the toggle. It deliberately does not use useScrollLock:
 *   locking <body> overflow turns <body> into the scroll container, and the
 *   sticky header (with this menu inside it) then sticks to <body> and
 *   vanishes off-screen whenever the page was scrolled.
 * current: 'home'|'wishes'|'ages'|'occasions'|'anniversary'|'tools'|'premium'|'legal' (aria-current).
 */
export default function SiteNavClient({ current, langs = [] } = {}) {
    const [open, setOpen] = useState(false);
    const [scrolled, setScrolled] = useState(false);
    const sentinelRef = useRef(null);
    const headerRef = useRef(null);
    const toggleRef = useRef(null);
    const firstLinkRef = useRef(null);

    useEffect(() => {
        const node = sentinelRef.current;
        if (!node || typeof IntersectionObserver !== 'function') return undefined;
        const io = new IntersectionObserver(([e]) => setScrolled(!!e && !e.isIntersecting));
        io.observe(node);
        return () => io.disconnect();
    }, []);

    const close = useCallback((returnFocus = true) => {
        setOpen(false);
        if (returnFocus) window.requestAnimationFrame(() => toggleRef.current?.focus({ preventScroll: true }));
    }, []);

    useEffect(() => {
        if (!open) return undefined;
        const raf = window.requestAnimationFrame(() => firstLinkRef.current?.focus({ preventScroll: true }));
        // A dialog opened from the menu ("What's new") owns Escape and its own
        // presses until it closes; the menu stays open underneath it.
        const inDialog = () => !!document.querySelector('[role="dialog"][aria-modal="true"]');
        const onKey = (e) => {
            if (e.key === 'Escape' && !e.defaultPrevented && !inDialog()) {
                e.preventDefault();
                close(true);
            }
        };
        const onDown = (e) => {
            if (inDialog()) return;
            if (headerRef.current && !headerRef.current.contains(e.target)) close(false);
        };
        document.addEventListener('keydown', onKey);
        document.addEventListener('pointerdown', onDown, true);
        return () => {
            window.cancelAnimationFrame(raf);
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('pointerdown', onDown, true);
        };
    }, [open, close]);

    // Close the sheet when the viewport grows past the mobile layout.
    useEffect(() => {
        if (!open || typeof window.matchMedia !== 'function') return undefined;
        const mq = window.matchMedia('(min-width: 1024px)');
        const onChange = () => { if (mq.matches) setOpen(false); };
        mq.addEventListener('change', onChange);
        return () => mq.removeEventListener('change', onChange);
    }, [open]);

    const onCreate = (e) => {
        track('nav_cta_click');
        if (open) setOpen(false);
        if (document.getElementById('create')) {
            e.preventDefault();
            scrollToCreate({ focusId: 'recipientName' });
        }
    };

    const onLink = () => setOpen(false);

    const onNavLink = (link) => {
        if (link.id === 'occasions') track('occasion_switch_open', { label: 'nav' });
        setOpen(false);
    };

    return (
        <>
            <div ref={sentinelRef} aria-hidden="true" className="pointer-events-none h-px -mb-px w-full" />
            <header
                ref={headerRef}
                className={cn(
                    'sticky top-0 z-50 h-16 border-b bg-paper transition-colors duration-160 ease-std',
                    scrolled || open ? 'border-line' : 'border-transparent',
                )}
            >
                <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center gap-1 px-4 sm:gap-2 sm:px-6">
                    <Link
                        href="/#create"
                        onClick={onCreate}
                        className="press relative order-3 ml-1 inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full bg-ink px-4 text-sm font-semibold text-paper transition-colors duration-160 after:absolute after:inset-x-0 after:-inset-y-1 hover:bg-ink-2 sm:ml-2"
                    >
                        Create free card
                    </Link>

                    <Link href="/" onClick={onLink} className="order-1 mr-auto flex min-h-[44px] shrink-0 items-center gap-2" aria-label="BirthdayGen home">
                        {/* A plain <img>: next/image would ship its client runtime on every page for a 28px SVG. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/icon.svg" alt="" width={28} height={28} className="h-7 w-7" decoding="async" />
                        <span className="font-display text-[17px] font-extrabold tracking-[-0.02em] text-ink max-[359px]:sr-only">BirthdayGen</span>
                    </Link>

                    <ul className="order-2 hidden items-center gap-1 lg:flex">
                        {NAV_LINKS.map((l) => (
                            <li key={l.id}>
                                <Link
                                    href={l.href}
                                    onClick={() => onNavLink(l)}
                                    aria-current={isCurrent(l, current) ? 'page' : undefined}
                                    className={cn(
                                        'inline-flex min-h-[44px] items-center rounded-full px-3 text-[15px] font-medium transition-colors duration-160 hover:bg-ink/[0.04] hover:text-ink',
                                        isCurrent(l, current) ? 'text-ink' : 'text-muted',
                                    )}
                                >
                                    {l.label}
                                </Link>
                            </li>
                        ))}
                    </ul>
                    <WhatsNew className="order-2 hidden lg:inline-flex" />

                    <button
                        ref={toggleRef}
                        type="button"
                        onClick={() => setOpen((v) => !v)}
                        aria-expanded={open}
                        aria-controls="site-menu"
                        aria-label="Menu"
                        className="press order-4 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink transition-colors duration-160 hover:bg-ink/5 lg:hidden"
                    >
                        {open ? <X size={22} strokeWidth={1.75} aria-hidden="true" /> : <Menu size={22} strokeWidth={1.75} aria-hidden="true" />}
                    </button>
                </nav>

                <div
                    id="site-menu"
                    inert={!open}
                    className={cn(
                        'absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-b border-line bg-paper shadow-sheet lg:hidden',
                        'transition-[transform,opacity] duration-240 ease-expo motion-reduce:transition-none',
                        open ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-3 opacity-0',
                    )}
                >
                    <ul className="mx-auto flex max-w-6xl flex-col px-2 pb-3 pt-2 sm:px-4">
                        {NAV_LINKS.map((l, i) => (
                            <li key={l.id}>
                                <Link
                                    ref={i === 0 ? firstLinkRef : undefined}
                                    href={l.href}
                                    onClick={() => onNavLink(l)}
                                    aria-current={isCurrent(l, current) ? 'page' : undefined}
                                    className="flex min-h-[48px] items-center rounded-xl px-3 text-base font-medium text-ink transition-colors duration-160 hover:bg-ink/[0.04]"
                                >
                                    {l.label}
                                </Link>
                            </li>
                        ))}
                        <li className="mt-1 border-t border-line px-3 pt-3">
                            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-subtle">Free tools</p>
                            <ul className="mt-2 flex flex-wrap gap-2">
                                {TOOL_LINKS.map((t) => (
                                    <li key={t.href}>
                                        <Link
                                            href={t.href}
                                            onClick={onLink}
                                            className="press inline-flex min-h-[44px] items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink"
                                        >
                                            {t.label}
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </li>
                        {langs.length ? (
                            <li className="mt-3 border-t border-line px-3 pt-3">
                                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-subtle">Wishes in</p>
                                <ul className="mt-2 flex flex-wrap gap-2">
                                    {langs.map((l) => (
                                        <li key={l.id}>
                                            <Link
                                                href={l.href}
                                                lang={l.lang}
                                                onClick={() => {
                                                    track('lang_switch', { label: l.id });
                                                    setOpen(false);
                                                }}
                                                className="press inline-flex min-h-[44px] items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink"
                                            >
                                                {l.label}
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </li>
                        ) : null}
                        <li className="mt-3 border-t border-line px-1 pt-2">
                            <WhatsNew showLabel className="justify-start" />
                        </li>
                    </ul>
                </div>
            </header>
            {/* z-[45]: above the sticky create bar (z-40), below the header (z-50). */}
            {open ? <div className="fixed inset-0 top-16 z-[45] bg-[rgba(28,25,23,.18)] lg:hidden" aria-hidden="true" /> : null}
        </>
    );
}

export { SiteNavClient };
