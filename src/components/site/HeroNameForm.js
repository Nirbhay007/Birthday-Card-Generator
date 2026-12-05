'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight } from 'lucide-react';
import { track } from '@/lib/track';
import { scrollToCreate, writePrefill } from '@/lib/prefill';
import { PREMIERE_ENABLED } from '@/lib/pricing';
import { Price } from '@/components/ui/Price';

/*
 * Shared hero-name state. The name lives in memory and travels through a
 * window CustomEvent; it NEVER goes into a URL (no PII in URLs / GA).
 * HeroStage, ThemesRail and the try-on sheet read it with useHeroName().
 */
export const HERO_NAME_EVENT = 'bgen:hero-name';
export const DEFAULT_HERO_NAME = 'Ananya';
const MAX_NAME = 40;
const LABEL_MAX = 12;
const DEBOUNCE_MS = 250;

let heroName = '';

export function getHeroName() {
    return heroName;
}

function setHeroName(value) {
    const next = typeof value === 'string' ? value.trim().slice(0, MAX_NAME) : '';
    if (next === heroName) return;
    heroName = next;
    try {
        window.dispatchEvent(new CustomEvent(HERO_NAME_EVENT, { detail: { name: next } }));
    } catch { }
}

function subscribe(onChange) {
    window.addEventListener(HERO_NAME_EVENT, onChange);
    return () => window.removeEventListener(HERO_NAME_EVENT, onChange);
}

/** The typed hero name ('' until someone types). SSR-safe. */
export function useHeroName() {
    return useSyncExternalStore(subscribe, getHeroName, () => '');
}

/** Display name for previews: the typed name or the sample 'Ananya'. */
export function useDisplayName() {
    return useHeroName() || DEFAULT_HERO_NAME;
}

/** The first name only, at most LABEL_MAX characters ('Anushka Sharma' → 'Anushka'). */
function shortName(name) {
    const first = name.split(/\s+/)[0] || name;
    const chars = Array.from(first);
    return chars.length > LABEL_MAX ? `${chars.slice(0, LABEL_MAX).join('')}…` : first;
}

/**
 * HeroNameForm: "Who's the birthday for?" + input#hero-name joined with a
 * 56px button into one pill. Typing re-names the hero demo card (250ms
 * debounce). Submit writes the prefill, tracks and scrolls to #create; an
 * empty submit just scrolls (hero_cta_click).
 */
export default function HeroNameForm() {
    // Module state survives client-side navigation, so a re-mounted form
    // shows the name its button label already uses ('' on the server and at
    // hydration, so the markup always matches).
    const [value, setValue] = useState(getHeroName);
    const settled = useHeroName();
    const timer = useRef(0);
    const inputRef = useRef(null);

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const onChange = (e) => {
        const next = e.target.value;
        setValue(next);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setHeroName(next), DEBOUNCE_MS);
    };

    const onSubmit = (e) => {
        e.preventDefault();
        window.clearTimeout(timer.current);
        const name = value.trim().slice(0, MAX_NAME);
        setHeroName(name);
        if (name) {
            writePrefill({ recipientName: name, source: 'hero' });
            track('hero_name_submit');
            // Submitting with the keyboard's Go key keeps focus here, and the
            // phone keyboard would then cover the generator we scroll to.
            if (document.activeElement === inputRef.current) inputRef.current?.blur();
            scrollToCreate();
        } else {
            track('hero_cta_click');
            scrollToCreate({ focusId: 'recipientName' });
        }
    };

    // Phones keep the static label so the button never grows and squeezes
    // the name out of the input; the live card above already shows the name.
    // From sm the label personalises with the first name.
    const label = settled ? `Make ${shortName(settled)}’s card` : 'Start their surprise';

    return (
        <form onSubmit={onSubmit} noValidate className="w-full max-w-[30rem]" aria-label="Start a birthday card">
            <label htmlFor="hero-name" className="mb-2 block text-sm font-medium text-muted">
                Who’s the birthday for?
            </label>
            <div className="flex h-14 w-full items-stretch rounded-full border border-line-strong bg-surface shadow-soft transition-[border-color] duration-160 focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/15">
                <input
                    ref={inputRef}
                    id="hero-name"
                    type="text"
                    inputMode="text"
                    autoComplete="off"
                    autoCapitalize="words"
                    autoCorrect="off"
                    spellCheck={false}
                    enterKeyHint="go"
                    maxLength={MAX_NAME}
                    size={1}
                    placeholder="Their name"
                    value={value}
                    onChange={onChange}
                    className="w-0 min-w-0 flex-1 rounded-l-full bg-transparent pl-4 pr-2 text-base text-ink placeholder:text-subtle focus:outline-none focus-visible:outline-none sm:pl-5"
                />
                <button
                    type="submit"
                    className="press -my-px -mr-px inline-flex h-14 max-w-[62%] shrink-0 items-center justify-center gap-2 rounded-full bg-brand-600 px-4 text-[15px] font-semibold text-white transition-colors duration-160 hover:bg-brand-700 fine:hover:shadow-glow-flame sm:px-6 sm:text-base"
                >
                    <span className="truncate sm:hidden">Start their surprise</span>
                    <span className="hidden truncate sm:inline">{label}</span>
                    <ArrowRight className="hidden h-[18px] w-[18px] shrink-0 sm:block" strokeWidth={1.75} aria-hidden="true" />
                </button>
            </div>
            {/* One honest line under the CTA: free first, paid only after they see their card. */}
            <p className="mt-3 text-[13px] leading-snug text-muted text-pretty sm:text-sm">
                Free forever. VIP <Price tier="card_vip" />
                {PREMIERE_ENABLED ? <> or Premiere <Price tier="card_premiere" /></> : null} if you want more, after you see your card.
            </p>
        </form>
    );
}

export { HeroNameForm };
