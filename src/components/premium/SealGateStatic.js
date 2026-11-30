/**
 * SealGateStatic: the server-rendered first paint of /premium.
 *
 * Hook-free and server-compatible (no 'use client'), so premium/page.js can
 * hand it to ClientOnly as the fallback: a recipient opening a link inside
 * WhatsApp sees the velvet room, their name and the wax seal in the very
 * first HTML, before any JavaScript arrives. The client gate in
 * PremiumExperience renders this same component with an interactive seal,
 * so the swap is pixel-identical and only one h1 ever exists.
 *
 * Also exports the shared velvet primitives: WaxSeal, Monogram, initialsOf.
 */

import { ArrowRight, X } from 'lucide-react';

/** 'Priya Sharma' → 'PS', 'aisha' → 'A', '' → '♥'. */
export function initialsOf(name, max = 2) {
    const parts = String(name || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (!parts.length) return '♥';
    return parts
        .slice(0, max)
        .map((p) => Array.from(p)[0] || '')
        .join('')
        .toUpperCase();
}

// A deterministic, slightly irregular scalloped wax edge (same on server and
// client: no Math.random).
const SEAL_PATH = (() => {
    const pts = [];
    const n = 120;
    for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        const r = 46 + 1.6 * Math.sin(t * 9) + 0.9 * Math.sin(t * 23 + 1.3) + 0.6 * Math.cos(t * 5);
        pts.push(`${(50 + r * Math.cos(t)).toFixed(2)} ${(50 + r * Math.sin(t)).toFixed(2)}`);
    }
    return `M${pts.join(' L')} Z`;
})();

/** The gold wax seal artwork (solid fills, inset depth from strokes). */
export function WaxSeal({ initial = '', className = '', title }) {
    return (
        <svg viewBox="0 0 100 100" className={className} aria-hidden={title ? undefined : 'true'} role={title ? 'img' : undefined} focusable="false">
            {title ? <title>{title}</title> : null}
            <path d={SEAL_PATH} fill="#F2C14E" />
            <path d={SEAL_PATH} fill="none" stroke="#C8962B" strokeWidth="1.2" opacity="0.7" />
            <circle cx="50" cy="50" r="33" fill="#E9B23F" />
            <circle cx="50" cy="50" r="33" fill="none" stroke="#C8962B" strokeWidth="1.6" />
            <circle cx="50" cy="50" r="29.5" fill="none" stroke="#FBE7B0" strokeWidth="0.8" opacity="0.65" />
            <path d="M24 34 A30 30 0 0 1 46 19" fill="none" stroke="#FFF4D6" strokeWidth="2.4" strokeLinecap="round" opacity="0.55" />
            {initial ? (
                <text
                    x="50"
                    y="51"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontFamily="var(--font-playfair), Georgia, serif"
                    fontWeight="700"
                    fontSize={initial.length > 1 ? 24 : 32}
                    fill="#6B4A0F"
                >
                    {initial}
                </text>
            ) : null}
        </svg>
    );
}

/** Initials on velvet with a gold hairline: the no-photo portrait. */
export function Monogram({ name, className = '', size = 'lg', label }) {
    const text = initialsOf(name);
    const fs = size === 'sm' ? 'text-2xl' : size === 'md' ? 'text-5xl' : 'text-6xl sm:text-7xl';
    return (
        <div className={`prm-monogram ${className}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}>
            <span className={`prm-monogram-text ${fs}`}>{text}</span>
        </div>
    );
}

/**
 * GateNote: the studio's one-line note above the gate (never in gift views).
 * Tells the giver what this screen is ("Free preview", or "Your universe"
 * once unlocked) with one action, or offers the saved universe to continue.
 * A single 44px row at every width, so swapping its content (the server's
 * static copy → the client's live one) never moves the gate.
 * Without onAction it renders the static, server-side version.
 */
export function GateNote({ label = 'Free preview', action = 'Add their name', onAction = null, saved = null, onDismissSaved = null }) {
    if (saved?.href) {
        return (
            <div className="prm-gate-note" role="region" aria-label="Your saved universe">
                <a href={saved.href} className="prm-gate-note-action min-w-0">
                    <span className="truncate">{`Continue ${saved.to}’s universe`}</span>
                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                </a>
                {onDismissSaved ? (
                    <button type="button" onClick={onDismissSaved} className="prm-gate-note-close" aria-label="Start a new one instead">
                        <X size={16} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                ) : null}
            </div>
        );
    }
    return (
        <p className="prm-gate-note">
            <span className="prm-gate-note-text">{label}</span>
            {onAction ? (
                <button type="button" onClick={onAction} className="prm-gate-note-action">
                    {action}
                </button>
            ) : (
                <span className="prm-gate-note-action">{action}</span>
            )}
        </p>
    );
}

/**
 * SealGateStatic({ to, from, studio, seal, backdrop, hint, note })
 * - to: the recipient. Empty in an unnamed studio preview: the gate then
 *   speaks to "you" (never a stranger's sample name).
 * - from: the sender. Empty means unknown: that sentence is dropped (never a
 *   placeholder like "Your Person").
 * - studio: reserves the 48px StudioBar row so the client swap has no shift,
 *   and shows the GateNote row.
 * - seal / backdrop / hint / note: slots the client gate fills (interactive
 *   seal, starfield canvas, live hint, live note). Without them it renders
 *   the static art.
 */
export default function SealGateStatic({ to = '', from = '', studio = false, seal = null, backdrop = null, hint = null, note = null, sectionRef }) {
    const name = String(to || '').trim();
    const sender = String(from || '').trim();
    return (
        <>
            {studio && !seal ? <div className="prm-bar sticky top-0 z-40" aria-hidden="true" /> : null}
            <section ref={sectionRef} className="prm-gate prm-root" data-studio={studio ? 'true' : 'false'} aria-labelledby="prm-gate-title">
                <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                    {backdrop}
                </div>
                <div className="relative z-10 mx-auto w-full max-w-xl">
                    {studio ? note || <GateNote label="Free preview" action={name ? 'Edit' : 'Add their name'} /> : null}
                    <p className="prm-eyebrow mb-6 justify-center">A letter, sealed for you</p>
                    <h1 id="prm-gate-title" className="prm-serif prm-gate-title text-[color:var(--prm-ink)]">
                        {name ? `${name}, this was made just for you.` : 'This was made just for you.'}
                    </h1>
                    <p className="prm-lead mx-auto mt-5 max-w-md">
                        {sender ? `${sender} wrote you something. ` : ''}Find a quiet minute, then break the seal.
                    </p>
                    <div className="mt-10 flex flex-col items-center sm:mt-12">
                        {seal || (
                            <span className="prm-seal" aria-hidden="true">
                                <WaxSeal initial={initialsOf(name, 1)} />
                            </span>
                        )}
                        {hint || (
                            <p className="mt-6 text-sm font-medium text-[color:var(--prm-muted)]">Tap the seal to open</p>
                        )}
                    </div>
                </div>
            </section>
        </>
    );
}
