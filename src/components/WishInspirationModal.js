'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { haptic } from '@/lib/motion';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import Skeleton from '@/components/ui/Skeleton';

// Relationship chip in the create flow → wish library category.
const RELATIONSHIP_SLUG = {
    Mom: 'mom', Dad: 'dad', 'Best Friend': 'best-friend', Partner: 'romantic', Sister: 'sister', Brother: 'brother',
    Wife: 'wife', Husband: 'husband', Boyfriend: 'boyfriend', Girlfriend: 'girlfriend', Son: 'son', Daughter: 'daughter',
    Grandma: 'grandma', Grandpa: 'grandpa', Friend: 'friend', Colleague: 'coworker', Boss: 'boss', Teacher: 'teacher',
};

const GENERAL_SLUGS = ['short-sweet', 'funny', 'best-friend', 'romantic', 'family', 'milestones', 'belated', 'friend', 'whatsapp-status', 'quotes'];

const CHIP_LABEL = {
    'short-sweet': 'Short & sweet',
    funny: 'Funny',
    'best-friend': 'Best friend',
    romantic: 'Romantic',
    family: 'Family',
    milestones: 'Milestones',
    belated: 'Belated',
    friend: 'Friend',
    'whatsapp-status': 'WhatsApp status',
    quotes: 'Quotes',
};

const PICKER_URL = '/wishes/picker.json';

// One request per page load, shared by every time the picker opens. A failure
// is not remembered, so the next open (or "Try again") asks again.
let pickerRequest = null;
function loadPicker() {
    if (!pickerRequest) {
        pickerRequest = fetch(PICKER_URL)
            .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
            .then((hubs) => (Array.isArray(hubs) ? hubs : []))
            .catch(() => {
                pickerRequest = null;
                return null;
            });
    }
    return pickerRequest;
}

function WishPicker({ relationship, hasOwnText, onSelectWish, onClose }) {
    // hubs: null while loading, false when it could not load, else [{ slug, nav, wishes: [{ id, text }] }].
    const [hubs, setHubs] = useState(null);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let alive = true;
        loadPicker().then((data) => {
            if (alive) setHubs(data || false);
        });
        return () => {
            alive = false;
        };
    }, [attempt]);

    const bySlug = useMemo(() => Object.fromEntries((hubs || []).map((h) => [h.slug, h])), [hubs]);
    const allWishes = useMemo(() => {
        const seen = new Set();
        const out = [];
        for (const hub of hubs || []) {
            for (const wish of hub.wishes) {
                if (!wish?.text || seen.has(wish.text)) continue;
                seen.add(wish.text);
                out.push({ key: `${hub.slug}:${wish.id}`, text: wish.text, hub: hub.nav });
            }
        }
        return out;
    }, [hubs]);

    const relSlug = RELATIONSHIP_SLUG[relationship] || null;
    const chips = useMemo(() => {
        const slugs = [relSlug, ...GENERAL_SLUGS].filter((s, i, arr) => s && arr.indexOf(s) === i && (!hubs || bySlug[s]));
        return slugs.map((slug) => ({
            slug,
            label: slug === relSlug ? `For ${relationship}` : (CHIP_LABEL[slug] || bySlug[slug]?.nav || slug),
        }));
    }, [relSlug, relationship, hubs, bySlug]);

    const [chosen, setChosen] = useState(null);
    const [query, setQuery] = useState('');
    const [pending, setPending] = useState(null);
    const replaceRef = useRef(null);
    const active = chips.some((c) => c.slug === chosen) ? chosen : chips[0]?.slug;

    const q = query.trim().toLowerCase();
    const results = useMemo(() => {
        if (q) return allWishes.filter((w) => w.text.toLowerCase().includes(q) || w.hub.toLowerCase().includes(q)).slice(0, 30);
        const hub = bySlug[active];
        return (hub?.wishes || []).map((w) => ({ key: `${hub.slug}:${w.id}`, text: w.text }));
    }, [q, active, allWishes, bySlug]);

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
                    placeholder="Search: funny, mom, best friend, 21st…"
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

            {hubs === null ? (
                <div className="skeleton-sheen mt-4 flex flex-col gap-2.5" role="status" aria-label="Loading wishes">
                    {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[92px] w-full rounded-2xl" />)}
                </div>
            ) : hubs === false ? (
                <div className="mt-6 text-center" role="alert">
                    <p className="text-[15px] text-muted">The wishes did not load. Check your connection and try again.</p>
                    <Button variant="secondary" className="mt-3" onClick={() => { setHubs(null); setAttempt((n) => n + 1); }}>
                        Try again
                    </Button>
                </div>
            ) : (
                <>
                    {!q ? (
                        <div className="snap-rail -mx-5 mt-3 gap-2 px-5 pb-1 md:-mx-7 md:px-7" role="group" aria-label="Wish categories">
                            {chips.map((chip) => (
                                <button
                                    key={chip.slug}
                                    type="button"
                                    aria-pressed={active === chip.slug}
                                    onClick={() => setChosen(chip.slug)}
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
                </>
            )}
        </div>
    );
}

/**
 * WishInspirationModal({ isOpen, onClose, onSelectWish, relationship, hasOwnText })
 *
 * The wish library on a Sheet (bottom sheet on phones). Relationship chips
 * come preselected, a search field covers every hub's wishes, and each wish
 * is a real button with a visible 'Use'. If the creator already wrote their
 * own message, we ask before replacing it. The wishes are not bundled: eight
 * per hub load from /wishes/picker.json when the sheet first opens.
 */
export default function WishInspirationModal({ isOpen, onClose, onSelectWish, relationship, hasOwnText = false }) {
    return (
        <Sheet open={!!isOpen} onClose={onClose} labelledBy="wish-sheet-title" size="lg" closeLabel="Close wishes">
            <WishPicker relationship={relationship} hasOwnText={hasOwnText} onSelectWish={onSelectWish} onClose={onClose} />
        </Sheet>
    );
}
