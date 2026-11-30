'use client';

import { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { haptic } from '@/lib/motion';
import { WISH_CATEGORIES } from '@/lib/wishesData';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';

// Relationship chip in the create flow → wish library category.
const RELATIONSHIP_SLUG = {
    Mom: 'mom', Dad: 'dad', 'Best Friend': 'best-friend', Partner: 'romantic', Sister: 'sister', Brother: 'brother',
    Wife: 'wife', Husband: 'husband', Boyfriend: 'boyfriend', Girlfriend: 'girlfriend', Son: 'son', Daughter: 'daughter',
    Grandma: 'grandma', Grandpa: 'grandpa', Friend: 'friend', Colleague: 'coworker', Boss: 'boss', Teacher: 'teacher',
};

const GENERAL_SLUGS = ['short-sweet', 'funny', 'best-friend', 'romantic', 'family', 'milestones', 'hindi', 'belated', 'friend', 'whatsapp-status', 'quotes'];

const BY_SLUG = Object.fromEntries(WISH_CATEGORIES.map((c) => [c.slug, c]));

const CHIP_LABEL = {
    'short-sweet': 'Short & sweet',
    funny: 'Funny',
    'best-friend': 'Best friend',
    romantic: 'Romantic',
    family: 'Family',
    milestones: 'Milestones',
    hindi: 'Hindi',
    belated: 'Belated',
    friend: 'Friend',
    'whatsapp-status': 'WhatsApp status',
    quotes: 'Quotes',
};

const ALL_WISHES = (() => {
    const seen = new Set();
    const out = [];
    for (const cat of WISH_CATEGORIES) {
        for (const wish of cat.wishes || []) {
            if (!wish?.text || seen.has(wish.text)) continue;
            seen.add(wish.text);
            out.push({ key: `${cat.slug}:${wish.id}`, text: wish.text, tags: wish.tags || [] });
        }
    }
    return out;
})();

function WishPicker({ relationship, hasOwnText, onSelectWish, onClose }) {
    const relSlug = RELATIONSHIP_SLUG[relationship] || null;
    const chips = useMemo(() => {
        const slugs = [relSlug, ...GENERAL_SLUGS].filter((s, i, arr) => s && BY_SLUG[s] && arr.indexOf(s) === i);
        return slugs.map((slug) => ({
            slug,
            label: slug === relSlug ? `For ${relationship}` : (CHIP_LABEL[slug] || BY_SLUG[slug].navTitle),
        }));
    }, [relSlug, relationship]);

    const [active, setActive] = useState(chips[0]?.slug || 'short-sweet');
    const [query, setQuery] = useState('');
    const [pending, setPending] = useState(null);
    const replaceRef = useRef(null);

    const q = query.trim().toLowerCase();
    const results = useMemo(() => {
        if (q) return ALL_WISHES.filter((w) => w.text.toLowerCase().includes(q) || w.tags.some((t) => t.toLowerCase().includes(q))).slice(0, 30);
        const cat = BY_SLUG[active];
        return (cat?.wishes || []).map((w) => ({ key: `${cat.slug}:${w.id}`, text: w.text, tags: w.tags || [] }));
    }, [q, active]);

    const use = (wish) => {
        haptic('select');
        if (hasOwnText) {
            setPending(wish);
            requestAnimationFrame(() => replaceRef.current?.focus());
            return;
        }
        onSelectWish?.(wish.text);
        onClose?.();
    };

    if (pending) {
        return (
            <div className="pb-2 pt-1">
                <h2 id="wish-sheet-title" className="pr-12 font-display text-display-m text-ink">Replace your message?</h2>
                <p className="mt-2 text-[15px] leading-relaxed text-muted">Your own words will be swapped for this wish. You can still edit it after.</p>
                <blockquote className="mt-4 rounded-2xl border border-line bg-surface p-4 text-[15px] leading-relaxed text-ink">
                    {pending.text}
                </blockquote>
                <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
                    <Button
                        ref={replaceRef}
                        size="lg"
                        fullWidth
                        onClick={() => {
                            onSelectWish?.(pending.text);
                            onClose?.();
                        }}
                    >
                        Replace
                    </Button>
                    <Button variant="secondary" size="lg" fullWidth onClick={() => onClose?.()}>
                        Keep mine
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="pb-2 pt-1">
            <h2 id="wish-sheet-title" className="pr-12 font-display text-display-m text-ink">Pick a wish</h2>
            <p className="mt-1 text-[15px] text-muted">Tap one to use it. You can edit it after.</p>

            <div className="relative mt-4">
                <label htmlFor="wish-search" className="sr-only">Search wishes</label>
                <Search size={18} strokeWidth={1.75} aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
                <input
                    id="wish-search"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search: funny, mom, Hindi, 21st…"
                    autoComplete="off"
                    enterKeyHint="search"
                    className="h-[52px] w-full rounded-xl border border-line-strong bg-surface pl-11 pr-12 text-base text-ink placeholder:text-subtle focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20"
                />
                {query ? (
                    <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Clear search"
                        className="absolute right-1 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-muted fine:hover:text-ink"
                    >
                        <X size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                ) : null}
            </div>

            {!q ? (
                <div className="snap-rail -mx-5 mt-3 gap-2 px-5 pb-1 md:-mx-7 md:px-7" role="group" aria-label="Wish categories">
                    {chips.map((chip) => (
                        <button
                            key={chip.slug}
                            type="button"
                            aria-pressed={active === chip.slug}
                            onClick={() => setActive(chip.slug)}
                            className={cn(
                                'snap-item press inline-flex h-11 items-center whitespace-nowrap rounded-full px-4 text-[15px] font-medium',
                                active === chip.slug ? 'bg-ink text-white' : 'border border-line-strong bg-surface text-ink fine:hover:border-ink/30',
                            )}
                        >
                            {chip.label}
                        </button>
                    ))}
                </div>
            ) : null}

            <p className="sr-only" aria-live="polite">{q ? `${results.length} wishes found` : ''}</p>
            <ul className="mt-4 flex flex-col gap-2.5">
                {results.map((wish) => (
                    <li key={wish.key}>
                        <button
                            type="button"
                            onClick={() => use(wish)}
                            className="press group flex w-full items-start gap-3 rounded-2xl border border-line bg-surface p-4 text-left fine:hover:border-brand-600/40"
                        >
                            <span className="min-w-0 flex-1 whitespace-pre-line text-[15px] leading-relaxed text-ink">{wish.text}</span>
                            <span className="inline-flex h-9 shrink-0 items-center rounded-full bg-brand-50 px-3.5 text-sm font-semibold text-brand-700 fine:group-hover:bg-brand-100">
                                Use
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
            {!results.length ? (
                <p className="mt-6 text-center text-[15px] text-muted">No wishes match “{query.trim()}”. Try “funny” or “mom”.</p>
            ) : null}
        </div>
    );
}

/**
 * WishInspirationModal({ isOpen, onClose, onSelectWish, relationship, hasOwnText })
 *
 * The wish library on a Sheet (bottom sheet on phones). Relationship chips
 * come preselected, a search field covers the whole library, and each wish
 * is a real button with a visible 'Use'. If the creator already wrote their
 * own message, we ask before replacing it.
 */
export default function WishInspirationModal({ isOpen, onClose, onSelectWish, relationship, hasOwnText = false }) {
    return (
        <Sheet open={!!isOpen} onClose={onClose} labelledBy="wish-sheet-title" size="lg" closeLabel="Close wishes">
            <WishPicker relationship={relationship} hasOwnText={hasOwnText} onSelectWish={onSelectWish} onClose={onClose} />
        </Sheet>
    );
}
