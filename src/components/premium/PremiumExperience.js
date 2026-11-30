'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ArrowRight, ChevronDown, Clapperboard, Heart, Play, ScrollText } from 'lucide-react';
import CandleBlower from '@/components/CandleBlower';
import { BIRTHDAY_OPENED_EVENT } from '@/lib/music';
import { celebrate, haptic, prefersReducedMotion } from '@/lib/motion';
import { track } from '@/lib/track';
import Starfield from './Starfield';
import Reveal from './Reveal';
import PremiumLocker from './PremiumLocker';
import Marquee from './Marquee';
import StarlightMemoryPortrait from './StarlightMemoryPortrait';
import SealGateStatic, { GateNote, WaxSeal, initialsOf } from './SealGateStatic';
import { OCCASIONS, fill } from './occasions';
import { TONES, getHumanDedication } from './relationships';
import { paletteFor } from './looks';

// Heavy chapters load on demand (DESIGN.md §10): the film only when opened,
// the album and keepsake only once the universe is unsealed.
const InstantCinemaPlayer = dynamic(() => import('./InstantCinemaPlayer'), { ssr: false });
const MemoryAlbum = dynamic(() => import('./MemoryAlbum'), { ssr: false });
const KeepsakeCard = dynamic(() => import('./KeepsakeCard'), {
    ssr: false,
    loading: () => <div className="mx-auto aspect-[4/5] w-full max-w-[320px] rounded-[1.6rem] bg-velvet-3" aria-hidden="true" />,
});

const I = { strokeWidth: 1.75, 'aria-hidden': true };
const outlineBtn = 'press prm-btn-outline';
const quietBtn = 'press prm-btn-quiet';

/**
 * The hero name, letter by letter. Letters are grouped per word in a
 * no-wrap box: per-letter inline-blocks are each a line-break opportunity,
 * which split names mid-word ("Montgome / ry") on phones.
 */
function NameLetters({ text }) {
    let n = 0;
    return String(text || '')
        .split(/(\s+)/)
        .filter(Boolean)
        .map((part, wi) => {
            if (/^\s+$/.test(part)) return ' ';
            return (
                <span key={`w-${wi}`} className="inline-block whitespace-nowrap" aria-hidden="true">
                    {Array.from(part).map((ch) => {
                        const i = n++;
                        return (
                            <span key={i} className="prm-letter" style={{ '--i': Math.min(i, 24) }}>
                                {ch}
                            </span>
                        );
                    })}
                </span>
            );
        });
}

/** Shrinks the hero name only when its longest word would not fit a phone. */
function heroNameSize(name) {
    const longest = Math.max(1, ...String(name || '').split(/\s+/).map((w) => Array.from(w).length));
    return { fontSize: `min(clamp(2.75rem, 1.4rem + 7vw, 6rem), calc((min(100vw, 48rem) - 4rem) / ${(longest * 0.66).toFixed(2)}))` };
}

/** Alternating 3/2 spans on desktop: never a row of equal cards. */
function reasonSpan(i, count) {
    if (count % 2 === 1 && i === count - 1) return 'lg:col-span-5';
    const row = Math.floor(i / 2);
    const first = i % 2 === 0;
    return (row % 2 === 0) === first ? 'lg:col-span-3' : 'lg:col-span-2';
}

export default function PremiumExperience({
    to = 'Aisha',
    // false while the studio previews a sample name: the gate then speaks
    // to "you" instead of a stranger.
    named = true,
    // The sender may be unknown (never a placeholder): lines that would name
    // them are dropped instead.
    from = '',
    message = '',
    letter = null,
    age = null,
    deck = null,
    custom = null,
    tone = null,
    unlocked = false,
    giftMode = false,
    // gift_open counts real recipients only, not the giver's "Preview as".
    trackGiftOpen = true,
    photoUrl = null,
    photos = null,
    photoCaptions = null,
    mode = 'cinema',
    ptheme = 'midnight',
    rel = null,
    customDedication = null,
    cinemaOpen = null,
    onCinemaToggle = null,
    onUnlockRequest,
    onEditRequest,
    unlockLabel = null,
    // Studio only: the gate's one-line note ({ label, action, onAction,
    // saved, onDismissSaved }). Gift views pass null.
    gateNote = null,
    audioSlot = null,
}) {
    const D = deck || OCCASIONS.birthday;
    const T = tone || TONES.romantic;
    const sender = String(from || '').trim();
    const ctx = { to, from: sender };
    const cinemaTheme = paletteFor(ptheme);
    const albumPhotos = (photos || []).filter((p) => typeof p === 'string' && p).slice(0, 12);
    const albumCaptions = (photoCaptions || []).slice(0, 12);
    const ageBit = age ? fill(D.letterCloseAge, ctx).replaceAll('{age}', String(age)) : '';

    // Giver's own words win over templates whenever present (both modes).
    const customReasons = (custom?.reasons || [])
        .filter((r) => r && (String(r.t || '').trim() || String(r.d || '').trim()))
        .slice(0, 6)
        .map((r, i) => ({ t: String(r.t || '').trim() || `Reason ${i + 1}`, d: String(r.d || '').trim() }));
    const reasonsList = customReasons.length ? customReasons : D.reasons;
    const customVows = (custom?.vows || []).map((v) => String(v || '').trim()).filter(Boolean).slice(0, 3);
    const vowsList = customVows.length ? customVows : T.vows || D.vows;
    // Precedence: the giver's edited letter, then the link's message, then ours.
    const ownLetter = String(letter ?? (custom?.letter || message) ?? '').trim();
    const letterText = ownLetter || fill(T.letterMid || D.letterMid, ctx);
    const introText = fill(T.letterIntro || D.letterIntro, ctx);
    const letterSig = `${introText}||${letterText}||${ageBit}`;
    // One source per surface, so the giver's words never echo back to back:
    // the letter (page) and the film's letter scene carry the letter; the
    // portrait caption and the film's memory quote carry a separate line (a
    // distinct quote if the giver wrote one, else the relationship's
    // dedication). The keepsake keeps the giver's words.
    const ownQuote = String(customDedication || '').trim();
    const captionQuote = ownQuote && ownQuote !== ownLetter ? ownQuote : getHumanDedication(rel);

    const [unsealed, setUnsealed] = useState(false);
    const [localCinemaOpen, setLocalCinemaOpen] = useState(false);
    const cinemaPlayerOpen = cinemaOpen !== null ? cinemaOpen : localCinemaOpen;
    const setCinemaPlayerOpen = onCinemaToggle || setLocalCinemaOpen;
    const [hearts, setHearts] = useState([]);
    const [loves, setLoves] = useState(0);
    // The paywall's mobile sticky CTA owns the bottom edge while it is up.
    const [stickyCtaVisible, setStickyCtaVisible] = useState(false);
    // The floating film pill only appears once the hero's own buttons have
    // scrolled away above (not while they are still below the fold), and
    // stays out of the editor, which has its own preview button.
    const [heroCtaVisible, setHeroCtaVisible] = useState(true);
    const [editorVisible, setEditorVisible] = useState(false);
    const heroCtaRef = useRef(null);
    const rootRef = useRef(null);
    const sealRef = useRef(null);
    const flashRef = useRef(null);
    const heroTitleRef = useRef(null);
    const ritualRunning = useRef(false);

    useEffect(() => {
        const onSticky = (e) => setStickyCtaVisible(!!e?.detail?.visible);
        window.addEventListener('bgen:paywall_sticky', onSticky);
        return () => window.removeEventListener('bgen:paywall_sticky', onSticky);
    }, []);

    useEffect(() => {
        const el = heroCtaRef.current;
        if (!unsealed || !el || typeof IntersectionObserver !== 'function') return undefined;
        const io = new IntersectionObserver(([e]) => setHeroCtaVisible(!!e && (e.isIntersecting || e.boundingClientRect.top >= 0)), { threshold: 0 });
        io.observe(el);
        return () => io.disconnect();
    }, [unsealed]);

    useEffect(() => {
        const el = typeof document !== 'undefined' ? document.getElementById('prm-customize') : null;
        if (!unsealed || !el || typeof IntersectionObserver !== 'function') return undefined;
        const io = new IntersectionObserver(([e]) => setEditorVisible(!!e?.isIntersecting), { threshold: 0 });
        io.observe(el);
        return () => io.disconnect();
    }, [unsealed]);

    // Measured while the seal is still on screen: celebrate() reads its origin
    // after an await, when the gate (and the seal) are already gone, which
    // fired the confetti from the top-left corner.
    const sealOrigin = useRef(null);
    const opened = useRef(false);
    const unseal = () => {
        if (opened.current) return;
        opened.current = true;
        setUnsealed(true);
        celebrate('gift', sealOrigin.current ? { origin: sealOrigin.current } : {});
        if (mode === 'cinema') setTimeout(() => setCinemaPlayerOpen(true), 350);
    };

    // The seal button unmounts with the gate: move focus to the hero title
    // once it is committed (a rAF can fire before the commit when the seal
    // animation finishes outside a React event, which dropped focus to
    // <body>, and the film then returned focus there on close).
    useEffect(() => {
        if (!unsealed) return;
        try {
            heroTitleRef.current?.focus({ preventScroll: true });
        } catch { }
    }, [unsealed]);

    // Breaking the seal: the music event fires synchronously inside the tap
    // (mobile autoplay rules), then a squash and a lift, then the universe.
    const sealRitual = () => {
        if (ritualRunning.current) return;
        try {
            window.dispatchEvent(new CustomEvent(BIRTHDAY_OPENED_EVENT));
        } catch { }
        if (giftMode && trackGiftOpen) track('gift_open');
        haptic('open');
        const seal = sealRef.current;
        try {
            const r = seal?.getBoundingClientRect();
            if (r && r.width) {
                sealOrigin.current = { x: (r.left + r.width / 2) / (window.innerWidth || 1), y: (r.top + r.height / 2) / (window.innerHeight || 1) };
            }
        } catch { }
        if (prefersReducedMotion() || !seal || typeof seal.animate !== 'function') {
            unseal();
            return;
        }
        ritualRunning.current = true;
        try {
            const anim = seal.animate(
                [
                    { transform: 'scale(1)', opacity: 1 },
                    { transform: 'scale(0.92)', opacity: 1, offset: 0.14 },
                    { transform: 'scale(1.12)', opacity: 1, offset: 0.4 },
                    { transform: 'scale(0.3) rotate(120deg)', opacity: 0 },
                ],
                { duration: 620, easing: 'cubic-bezier(0.5, 0, 0.75, 0)', fill: 'forwards' }
            );
            flashRef.current?.animate?.([{ opacity: 0 }, { opacity: 1 }, { opacity: 0 }], { duration: 620, easing: 'ease-out' });
            anim.onfinish = unseal;
            anim.oncancel = unseal;
        } catch {
            unseal();
        }
    };

    // GSAP (this route only, loaded on demand): SplitText line-reads on the
    // letter. Re-run when the text changes (the key on the letter remounts it).
    useEffect(() => {
        if (!unsealed || !unlocked || prefersReducedMotion()) return undefined;
        let cancelled = false;
        let revert = () => { };
        (async () => {
            try {
                const [g, st, sp] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger'), import('gsap/SplitText')]);
                if (cancelled) return;
                const gsap = g.gsap || g.default;
                const { ScrollTrigger } = st;
                const { SplitText } = sp;
                gsap.registerPlugin(ScrollTrigger, SplitText);
                const el = rootRef.current?.querySelector('.prm-gsap-letter');
                if (!el) return;
                const ctxG = gsap.context(() => {
                    const split = new SplitText(el, { type: 'lines', linesClass: 'prm-gsap-line' });
                    gsap.from(split.lines, {
                        opacity: 0.14,
                        y: 12,
                        ease: 'power2.out',
                        stagger: 0.08,
                        scrollTrigger: { trigger: el, start: 'top 82%', end: 'bottom 58%', scrub: 0.6 },
                    });
                    return () => split.revert();
                }, rootRef);
                revert = () => ctxG.revert();
            } catch { }
        })();
        return () => {
            cancelled = true;
            revert();
        };
    }, [unsealed, unlocked, letterSig]);

    // Desktop only: the Reasons gallery pins and scrolls sideways.
    useEffect(() => {
        if (!unsealed || !unlocked || prefersReducedMotion()) return undefined;
        if (!window.matchMedia?.('(min-width: 1024px) and (hover: hover) and (pointer: fine)').matches) return undefined;
        let cancelled = false;
        let revert = () => { };
        (async () => {
            try {
                const [g, st] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]);
                if (cancelled) return;
                const gsap = g.gsap || g.default;
                const { ScrollTrigger } = st;
                gsap.registerPlugin(ScrollTrigger);
                const section = rootRef.current?.querySelector('.prm-reasons-pin');
                const track = section?.querySelector('.prm-reasons-track');
                if (!section || !track) return;
                section.setAttribute('data-pinned', 'true');
                const getX = () => Math.max(0, track.scrollWidth - window.innerWidth);
                const tween = gsap.to(track, {
                    x: () => -getX(),
                    ease: 'none',
                    scrollTrigger: {
                        trigger: section,
                        start: 'top top',
                        end: () => `+=${getX()}`,
                        pin: true,
                        scrub: 1,
                        anticipatePin: 1,
                        invalidateOnRefresh: true,
                    },
                });
                const fonts = document.fonts?.ready?.then(() => ScrollTrigger.refresh()).catch(() => { });
                void fonts;
                revert = () => {
                    tween.scrollTrigger?.kill();
                    tween.kill();
                    gsap.set(track, { clearProps: 'transform' });
                    section.removeAttribute('data-pinned');
                };
            } catch { }
        })();
        return () => {
            cancelled = true;
            revert();
        };
    }, [unsealed, unlocked, reasonsList.length]);

    // Edits change section heights above the triggers: re-measure after
    // typing settles. Timer-only, no setState.
    useEffect(() => {
        if (!unsealed || !unlocked) return undefined;
        const t = setTimeout(async () => {
            try {
                const { ScrollTrigger } = await import('gsap/ScrollTrigger');
                ScrollTrigger.refresh();
            } catch { }
        }, 450);
        return () => clearTimeout(t);
    }, [unsealed, unlocked, letterSig, reasonsList.length, albumPhotos.length]);

    const showerLove = () => {
        const id = `${Date.now()}-${Math.random()}`;
        const dx = Math.round(Math.random() * 80 - 40);
        setHearts((h) => [...h.slice(-10), { id, dx }]);
        setLoves((c) => c + 1);
        haptic('tap');
        setTimeout(() => setHearts((h) => h.filter((x) => x.id !== id)), 1500);
    };

    const scrollToId = (id) => {
        try {
            document.getElementById(id)?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        } catch { }
    };

    const remixHref = `/premium?${new URLSearchParams(sender ? { to: sender, from: to, occasion: D.id } : { from: to, occasion: D.id }).toString()}`;

    return (
        <div ref={rootRef} className="prm-root prm-body relative">
            {/* ── GATE: the sealed envelope (same markup as the SSR first paint) ── */}
            {!unsealed && (
                <SealGateStatic
                    to={named ? to : ''}
                    from={sender}
                    studio={!giftMode}
                    note={gateNote ? <GateNote {...gateNote} /> : null}
                    backdrop={<Starfield className="h-full w-full" />}
                    seal={
                        <span className="relative inline-grid">
                            <span ref={flashRef} className="prm-envelope-flash pointer-events-none absolute -inset-24 rounded-full" aria-hidden="true" />
                            <button
                                ref={sealRef}
                                type="button"
                                onClick={sealRitual}
                                className="prm-seal"
                                data-live="true"
                                aria-label={named ? `Break the seal and open ${to}'s surprise` : 'Break the seal and open the surprise'}
                            >
                                <WaxSeal initial={initialsOf(named ? to : '', 1)} />
                            </button>
                        </span>
                    }
                    hint={<p className="mt-6 text-sm font-medium text-[color:var(--prm-muted)]">Tap the seal to open</p>}
                />
            )}

            {unsealed && (
                <>
                    {/* ── ACT I: arrival ─────────────────────────────────── */}
                    <section className="prm-hero relative flex min-h-[100svh] flex-col items-center justify-center overflow-hidden px-6 py-14 text-center sm:py-20">
                        <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                            <Starfield className="h-full w-full" />
                        </div>
                        <div className="prm-hero-inner relative z-10 mx-auto max-w-3xl">
                            <p className="prm-eyebrow mb-5 justify-center">{D.heroKicker}</p>
                            <h1
                                ref={heroTitleRef}
                                tabIndex={-1}
                                aria-label={`${D.heroKicker}, ${to}`}
                                className="prm-serif prm-h-display break-words px-2 text-[color:var(--prm-ink)] outline-none"
                                style={heroNameSize(to)}
                            >
                                <NameLetters text={to} />
                            </h1>
                            <p className="prm-lead mx-auto mt-5 max-w-xl">{fill(D.heroSub, ctx)}</p>
                            <div className="mb-2 mt-8 flex justify-center sm:mt-10">
                                <StarlightMemoryPortrait to={to} rel={rel || ''} photoUrl={photoUrl} locked={!unlocked} customDedication={captionQuote} />
                            </div>
                            <div ref={heroCtaRef} className="mt-8 flex flex-col items-center justify-center gap-2 sm:flex-row sm:gap-3">
                                {mode === 'cinema' ? (
                                    <>
                                        <button type="button" onClick={() => setCinemaPlayerOpen(true)} className={outlineBtn}>
                                            <Play size={20} {...I} />
                                            {unlocked ? 'Play the film' : 'Preview the film'}
                                        </button>
                                        <button type="button" onClick={() => scrollToId(unlocked ? 'prm-letter' : 'prm-locker')} className={quietBtn}>
                                            {unlocked ? 'Read the letter' : 'See what is sealed inside'}
                                            <ChevronDown size={18} {...I} className="prm-scroll-cue" />
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <button type="button" onClick={() => scrollToId(unlocked ? 'prm-letter' : 'prm-locker')} className={outlineBtn}>
                                            <ScrollText size={20} {...I} />
                                            {unlocked ? 'Read the letter' : 'See what is sealed inside'}
                                        </button>
                                        <button type="button" onClick={() => setCinemaPlayerOpen(true)} className={quietBtn}>
                                            <Play size={16} {...I} />
                                            {unlocked ? 'Play the film' : 'Preview the film'}
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </section>

                    <Marquee items={D.marquee1.map((s) => fill(s, ctx))} />

                    {/* ── LOCKED (giver's preview only) ──────────────────── */}
                    {!unlocked && (
                        <>
                            <div id="prm-locker" className="scroll-mt-14">
                                <PremiumLocker
                                    to={to}
                                    letter={letterText}
                                    reasons={reasonsList}
                                    vowsCount={vowsList.length}
                                    photosCount={albumPhotos.length}
                                    onUnlock={onUnlockRequest}
                                />
                            </div>
                            <MemoryAlbum to={to} photos={albumPhotos} unlocked={false} onUnlock={onEditRequest || onUnlockRequest} theme={cinemaTheme} />
                        </>
                    )}

                    {/* ── UNLOCKED CHAPTERS ─────────────────────────────── */}
                    {unlocked && (
                        <>
                            {/* The letter */}
                            <section id="prm-letter" className="prm-act relative scroll-mt-14 px-5 py-24 sm:px-8 sm:py-32" aria-labelledby="prm-letter-title">
                                <div className="mx-auto max-w-2xl">
                                    <Reveal className="text-center">
                                        <p className="prm-eyebrow mb-5 justify-center">Words from the heart</p>
                                        <h2 id="prm-letter-title" className="prm-serif prm-h-act mb-10">
                                            A letter, <span className="italic prm-accent">just for you</span>
                                        </h2>
                                    </Reveal>
                                    <Reveal delay={120}>
                                        <article className="prm-paper prm-drift rounded-[1.75rem] px-6 py-8 sm:px-12 sm:py-12">
                                            <p className="prm-serif text-xl italic">Dear {to},</p>
                                            {/* key= remounts on any text change so SplitText always gets a clean DOM. */}
                                            <div key={letterSig} className="prm-gsap-letter prm-serif mt-5 space-y-4 text-[17px] leading-[1.85] sm:text-lg">
                                                <p>{introText}</p>
                                                <p className="whitespace-pre-line">{letterText}</p>
                                                <p>
                                                    {D.letterCloseMain}
                                                    {ageBit}.
                                                </p>
                                            </div>
                                            <p className="prm-serif mt-9 text-right text-lg italic">
                                                {sender ? (
                                                    <>
                                                        {T.signOff},
                                                        <br />
                                                        <span className="text-xl not-italic">{sender}</span>
                                                    </>
                                                ) : (
                                                    T.signOff
                                                )}
                                            </p>
                                        </article>
                                    </Reveal>
                                </div>
                            </section>

                            {albumPhotos.length > 0 && (
                                <MemoryAlbum to={to} photos={albumPhotos} captions={albumCaptions} unlocked theme={cinemaTheme} />
                            )}

                            {/* Reasons (both modes; pins sideways on desktop) */}
                            <section className="prm-act prm-reasons-pin relative overflow-hidden py-24 sm:py-32 lg:flex lg:py-0 lg:min-h-screen lg:flex-col lg:justify-center" aria-labelledby="prm-reasons-title">
                                <Reveal className="mx-auto w-full max-w-4xl px-5 text-center sm:px-8">
                                    <p className="prm-eyebrow mb-5 justify-center">Why you mean so much</p>
                                    <h2 id="prm-reasons-title" className="prm-serif prm-h-act mb-4">
                                        {D.reasonsTitleMain} <span className="italic prm-accent">{D.reasonsTitleAccent}</span>
                                    </h2>
                                    <p className="prm-lead mx-auto mb-10 max-w-xl">{customReasons.length ? `${customReasons.length === 1 ? 'One reason' : `${customReasons.length} reasons`}, ${sender ? `in ${sender}’s own words` : 'written just for you'}.` : D.reasonsSub}</p>
                                </Reveal>
                                <ol className="prm-reasons-track mx-auto grid max-w-5xl gap-4 px-5 sm:grid-cols-2 sm:gap-5 sm:px-8 lg:grid-cols-5">
                                    {reasonsList.map((r, i) => (
                                        <li key={`${r.t}-${i}`} className={`prm-reason prm-card prm-lift p-6 lg:p-8 ${reasonSpan(i, reasonsList.length)}`}>
                                            <p className="prm-serif text-4xl font-semibold italic leading-none text-[color:var(--prm-gold-soft)] opacity-80" aria-hidden="true">
                                                {String(i + 1).padStart(2, '0')}
                                            </p>
                                            <h3 className="prm-serif mt-4 text-xl font-semibold text-[color:var(--prm-ink)] lg:text-2xl">{r.t}</h3>
                                            {r.d ? <p className="mt-2 text-[15px] leading-relaxed text-[color:var(--prm-muted)] lg:text-base">{fill(r.d, ctx)}</p> : null}
                                        </li>
                                    ))}
                                </ol>
                            </section>

                            {/* Promises */}
                            <section className="prm-act relative px-5 py-24 text-center sm:px-8 sm:py-32" aria-labelledby="prm-vows-title">
                                <div className="mx-auto max-w-2xl">
                                    <Reveal>
                                        <p className="prm-eyebrow mb-5 justify-center">Promises</p>
                                        <h2 id="prm-vows-title" className="prm-serif prm-h-act mb-4">
                                            {T.vowsTitleMain || D.vowsTitleMain} <span className="italic prm-accent">{T.vowsTitleAccent || D.vowsTitleAccent}</span>
                                        </h2>
                                    </Reveal>
                                    <ol className="mt-10 space-y-3 text-left">
                                        {vowsList.map((v, i) => (
                                            <Reveal as="li" key={i} delay={i * 80} className="prm-card flex items-start gap-5 p-5 sm:p-6">
                                                <span className="prm-serif w-8 shrink-0 pt-0.5 text-2xl font-semibold italic text-[color:var(--prm-gold-soft)]" aria-hidden="true">
                                                    {['I', 'II', 'III'][i]}
                                                </span>
                                                <p className="prm-serif text-[17px] italic leading-relaxed text-[color:var(--prm-ink)] sm:text-lg">{v}</p>
                                            </Reveal>
                                        ))}
                                    </ol>
                                </div>
                            </section>

                            <Marquee items={D.marquee2.map((s) => fill(s, ctx))} />

                            {/* Finale: the wish */}
                            <section className="prm-act relative overflow-hidden px-5 py-24 text-center sm:px-8 sm:py-32" aria-labelledby="prm-finale-title">
                                <div className="pointer-events-none absolute inset-0 opacity-60" aria-hidden="true">
                                    <Starfield density={0.5} className="h-full w-full" />
                                </div>
                                <div className="relative z-10 mx-auto max-w-2xl">
                                    <Reveal>
                                        <p className="prm-eyebrow mb-5 justify-center">Make a wish</p>
                                        <h2 id="prm-finale-title" className="prm-serif prm-h-act mb-4">
                                            {fill(D.finaleTitleMain, ctx)} <span className="block italic prm-accent">{fill(D.finaleTitleAccent, ctx)}</span>
                                        </h2>
                                    </Reveal>
                                    <div className="mt-8 rounded-[2rem] border border-[color:var(--prm-line)] bg-[color:var(--prm-bg1)] p-4 sm:p-8">
                                        {/* "Turning N" only makes sense on a birthday. */}
                                        <CandleBlower age={D.id === 'birthday' ? age : null} recipientName={to} />
                                    </div>
                                    <div className="mt-10">
                                        <div className="relative inline-block">
                                            <button type="button" onClick={showerLove} className={outlineBtn} aria-label={`Send love to ${to}`}>
                                                <Heart size={20} {...I} className="text-[color:var(--prm-gold-soft)]" />
                                                {loves > 0 ? `Love sent · ${loves}` : 'Send them love'}
                                            </button>
                                            {hearts.map((h) => (
                                                <span
                                                    key={h.id}
                                                    className="prm-heart-rise pointer-events-none absolute -top-2 left-1/2 text-[color:var(--prm-gold-soft)]"
                                                    style={{ '--dx': `${h.dx}px` }}
                                                    aria-hidden="true"
                                                >
                                                    <Heart size={22} strokeWidth={1.75} fill="currentColor" />
                                                </span>
                                            ))}
                                        </div>
                                        {sender ? (
                                            <p className="mt-8 text-sm font-medium uppercase tracking-[0.16em] text-[color:var(--prm-muted)]">
                                                Made with all my heart by {sender}
                                            </p>
                                        ) : null}
                                    </div>
                                </div>
                            </section>

                            {/* The keepsake image */}
                            <section id="prm-keepsake" className="prm-act relative scroll-mt-14 px-5 pb-24 pt-4 text-center sm:px-8 sm:pb-32" aria-labelledby="prm-keepsake-title">
                                <div className="mx-auto max-w-md">
                                    <div className="prm-divider mb-14" aria-hidden="true" />
                                    <Reveal>
                                        <p className="prm-eyebrow mb-5 justify-center">One more thing to keep</p>
                                        <h2 id="prm-keepsake-title" className="prm-serif prm-h-act mb-3">
                                            A keepsake for <span className="italic prm-accent">{to}</span>
                                        </h2>
                                        <p className="prm-lead mb-8">A 1080 × 1350 image made from this exact surprise. Set it as a wallpaper, or send it back in the chat.</p>
                                    </Reveal>
                                    <KeepsakeCard
                                        to={to}
                                        from={sender}
                                        photoUrl={photoUrl || (albumPhotos.length ? albumPhotos[0] : null)}
                                        dedication={customDedication || ''}
                                        occasionLabel={D.heroKicker}
                                        theme={cinemaTheme}
                                        unlocked
                                    />
                                </div>
                            </section>

                            {/* Recipient loop: their turn (gift view only) */}
                            {giftMode && (
                                <section className="prm-act relative px-5 pb-28 pt-6 sm:px-8" aria-labelledby="prm-yourturn-title">
                                    <div className="mx-auto max-w-xl rounded-[2rem] border border-[color:var(--prm-line)] bg-[color:var(--prm-bg1)] p-6 text-center sm:p-10">
                                        <p className="prm-eyebrow justify-center">Your turn</p>
                                        <h2 id="prm-yourturn-title" className="prm-serif mt-3 text-3xl font-semibold leading-tight text-[color:var(--prm-ink)] sm:text-4xl">
                                            {sender ? `Make one back for ${sender}` : 'Make one back'}
                                        </h2>
                                        <p className="prm-lead mx-auto mt-3 max-w-md">
                                            Your own letter, your reasons, your photos. Preview it free and see how it feels before you decide.
                                        </p>
                                        <div className="mt-7 flex flex-col items-center gap-2">
                                            <Link
                                                href={remixHref}
                                                prefetch={false}
                                                onClick={() => track('recipient_remix_click', { path: '/premium' })}
                                                className={`${outlineBtn} w-full sm:w-auto`}
                                            >
                                                {sender ? `Make one back for ${sender}` : 'Make one back'}
                                                <ArrowRight size={18} {...I} />
                                            </Link>
                                            <Link href="/" prefetch={false} className={quietBtn}>
                                                Make a free birthday card
                                            </Link>
                                        </div>
                                    </div>
                                </section>
                            )}
                        </>
                    )}

                    {!cinemaPlayerOpen && mode === 'cinema' && !heroCtaVisible && !editorVisible && (
                        <div className={`fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[68px] z-30 ${stickyCtaVisible ? 'hidden sm:block' : ''}`}>
                            <button
                                type="button"
                                onClick={() => setCinemaPlayerOpen(true)}
                                className="press inline-flex min-h-[48px] items-center gap-2 rounded-full border border-[color:var(--prm-line-strong)] bg-[color:var(--prm-bg2)] px-5 text-[15px] font-semibold text-[color:var(--prm-ink)] shadow-[0_18px_40px_-16px_rgba(0,0,0,0.9)] transition-colors hover:bg-[color:var(--prm-bg1)]"
                            >
                                <Clapperboard size={18} {...I} /> {unlocked ? 'Watch the film' : 'Preview the film'}
                            </button>
                        </div>
                    )}
                </>
            )}

            {cinemaPlayerOpen && (
                <InstantCinemaPlayer
                    to={to}
                    from={sender}
                    photoUrl={photoUrl}
                    quote={captionQuote}
                    letter={letterText}
                    age={age}
                    theme={cinemaTheme}
                    unlocked={unlocked}
                    giftMode={giftMode}
                    occasion={D.id}
                    unlockLabel={unlockLabel}
                    onSaveKeepsake={
                        unlocked
                            ? () => {
                                setCinemaPlayerOpen(false);
                                setTimeout(() => scrollToId('prm-keepsake'), 320);
                            }
                            : null
                    }
                    onUnlock={() => {
                        setCinemaPlayerOpen(false);
                        if (document.getElementById('prm-paywall')) {
                            setTimeout(() => scrollToId('prm-paywall'), 60);
                        } else {
                            onUnlockRequest?.();
                        }
                    }}
                    onClose={() => setCinemaPlayerOpen(false)}
                    onCloseToScroll={() => {
                        setCinemaPlayerOpen(false);
                        if (!unsealed) setUnsealed(true);
                        if (unlocked) setTimeout(() => scrollToId('prm-letter'), 320);
                    }}
                />
            )}

            <div className={cinemaPlayerOpen ? 'pointer-events-none opacity-0' : 'opacity-100'} aria-hidden={cinemaPlayerOpen ? 'true' : undefined}>
                {audioSlot}
            </div>
        </div>
    );
}
