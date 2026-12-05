'use client';

import { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, Crown, Gift, Layers, Plane, RotateCcw, Sparkles, Star, X } from 'lucide-react';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { Price } from '@/components/ui/Price';
import { toast } from '@/components/ui/toast';
import PlacePicker from '@/components/editions/PlacePicker';
import { CARD_LOOKS, LOOK_GROUPS } from '@/lib/cardLooks';
import { EDITIONS } from '@/lib/editions/catalog';
import { FREE_TRACKS, editionsFor, isFreeLook } from '@/lib/entitlements';
import { ALL_TRACKS } from '@/lib/music';
import { PLAN_RANK, PLAN_TO_TIER, PREMIERE_ENABLED } from '@/lib/pricing';

// Every song worth trying: the classic and the paid ones (not 'No Music').
const SONGS = ALL_TRACKS.filter((t) => t.id !== 'off');

// The openings this build offers (Premiere ones only while Premiere is on), Gift box first.
const OPENINGS = EDITIONS.filter((e) => PREMIERE_ENABLED || e.plan !== 'premiere');
const OPENING_ICON = { classic: Gift, popup: Layers, foil: Sparkles, plane: Plane, stardust: Star };

const GOLD = '#F2C14E';

const TABS = { openings: 'Openings', looks: 'Looks', songs: 'Songs' };

function joinList(items) {
    if (items.length <= 1) return items[0] || '';
    return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The highest plan of a list (null entries lose); null when the list is empty. */
function topPlan(plans) {
    return plans.reduce((best, p) => (p && (best === null || PLAN_RANK[p] > PLAN_RANK[best]) ? p : best), null);
}

function readToken(cardId) {
    try {
        return window.localStorage.getItem(`bgen_edit_token_${cardId}`) || '';
    } catch {
        return '';
    }
}

function Chip({ selected, note, onClick, children, label }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={selected}
            aria-label={label}
            className="bgc-btn bgc-chip bgc-focus shrink-0 snap-start gap-2 whitespace-nowrap px-3.5 text-sm"
            style={selected ? { borderColor: GOLD, boxShadow: `0 0 0 2px ${GOLD}` } : undefined}
        >
            {children}
            {note && !selected ? <span className="bgc-muted text-xs font-normal">{note}</span> : null}
        </button>
    );
}

/**
 * The Paper plane's two cities, in a sheet (the city list pushes the page down,
 * which a tray at the bottom of the screen has no room for). Mounted only while
 * open, so each visit starts from the saved cities. Saving sends both ids
 * (null clears one) with the edit token, and with `edition: 'plane'` when the
 * card has not saved the plane yet, since the route drops cities from any other
 * opening. The response `page` goes to `onSaved` (BirthdayExperience applies it).
 */
function CitiesForm({ pageId, name, places, saveEdition, planeLocked, onClose, onSaved }) {
    const [from, setFrom] = useState(places?.from || null);
    const [to, setTo] = useState(places?.to || null);
    const [busy, setBusy] = useState(false);

    const save = async () => {
        const token = readToken(pageId);
        if (!token) {
            toast({ title: "Can't save from here", description: 'Open this card on the phone you made it on to add cities.', tone: 'error' });
            return;
        }
        setBusy(true);
        try {
            const res = await fetch(`/api/birthday/${encodeURIComponent(pageId)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json', 'x-edit-token': token },
                body: JSON.stringify({ fromPlaceId: from?.id ?? null, toPlaceId: to?.id ?? null, ...(saveEdition ? { edition: 'plane' } : null) }),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.success || !data.page) throw new Error(data?.error || 'Could not save');
            onSaved?.(data.page);
            toast({ title: from || to ? 'Route saved' : 'Cities removed', tone: 'success' });
            onClose();
        } catch (err) {
            toast({ title: "Couldn't save the cities", description: err?.message || 'Try again in a moment.', tone: 'error' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="px-5 pb-2 pt-6 sm:px-7">
            <p className="eyebrow-velvet m-0">Paper plane</p>
            <h2 id="bgc-cities-title" className="m-0 mt-1 font-display text-display-m text-velvet-ink">Where does it fly?</h2>
            <p className="m-0 mt-2 text-[15px] text-velvet-muted">
                Add both cities to draw the route on {name}&apos;s card. With fewer, it flies over paper clouds.
            </p>
            <div className="mt-5 grid gap-5">
                <PlacePicker id="tryon-from" label="From (your city)" value={from} onChange={setFrom} eventLabel="from" tone="velvet" />
                <PlacePicker id="tryon-to" label="To (their city)" value={to} onChange={setTo} helper="Where it lands." eventLabel="to" tone="velvet" />
            </div>
            {saveEdition ? (
                <p className="m-0 mt-4 text-sm text-velvet-muted">
                    {planeLocked
                        ? 'Saving also saves the Paper plane as your pick. It shows on the card once Premiere is on.'
                        : 'Saving also makes the Paper plane your card\u2019s opening.'}
                </p>
            ) : null}
            <div className="mt-5 flex flex-col gap-2">
                <Button variant="vip" size="lg" fullWidth loading={busy} onClick={save}>Save cities</Button>
                <Button variant="velvet" size="md" fullWidth disabled={busy} onClick={onClose}>Not now</Button>
            </div>
        </div>
    );
}

/**
 * TryOnSheet({ name, shownTheme, shownMusic, trial, onTry, onReset, onKeep, onClose, busy, onHeight,
 *              pageId, plan, shownEdition, places, onOpeningSaved, occasion })
 *
 * "Try it on your card": a bottom tray (not a modal, the card stays visible
 * above it) of chips, in three tabs on a free card (Openings first, then Looks
 * and Songs) and Openings alone on a paid one, which already has every look and
 * song. Tapping a chip repaints the REAL card behind it (BirthdayExperience
 * holds the trial and paints it; an opening replays the card's gate so the
 * owner taps it open) and nothing is saved. The sticky bar keeps it:
 *   a VIP look or song, or an opening above the card's plan, saves with the
 *   existing PATCH and opens the plan sheet at the plan it needs ('Keep this
 *   look · ₹49', 'Keep this opening · ₹99', or +the difference on a paid card);
 *   an opening the plan includes just saves ('Use this opening'); free looks
 *   and songs only save.
 *   shownTheme / shownMusic / shownEdition  what the card has saved (marked 'now')
 *   trial   { theme?, music?, edition? } | null, the picks so far
 *   onTry({ theme } | { music } | { edition })   a chip was tapped
 *   onReset()   back to the saved look, song and opening, the tray stays
 *   onKeep({ pay, plan })   pay is true when anything picked needs a plan, `plan`
 *                           is the highest plan that needs ('vip' | 'premiere')
 *   onClose()   closes the tray, which also puts the card back
 *   onHeight(px)   the tray's height, so the page reserves the room
 *   pageId, plan   the card and its plan ('free' | 'vip' | 'premiere' | 'group')
 *   places   { from, to } | null, the saved Paper plane cities
 *   onOpeningSaved(page)   the PATCH response page after the cities were saved
 *   occasion   the card's occasion, so a festival look is not marked VIP
 */
export default function TryOnSheet({
    name = 'them',
    shownTheme,
    shownMusic,
    shownEdition = 'classic',
    trial,
    onTry,
    onReset,
    onKeep,
    onClose,
    busy = false,
    onHeight,
    pageId,
    plan = 'free',
    places = null,
    onOpeningSaved,
    occasion = null,
}) {
    const tabs = plan === 'free' ? ['openings', 'looks', 'songs'] : ['openings'];
    const [pickedTab, setTab] = useState('openings');
    const tab = tabs.includes(pickedTab) ? pickedTab : 'openings';
    const [citiesOpen, setCitiesOpen] = useState(false);
    const rootRef = useRef(null);
    const heightRef = useRef(onHeight);
    const citiesOpenRef = useRef(false);
    useEffect(() => {
        heightRef.current = onHeight;
        citiesOpenRef.current = citiesOpen;
    });

    useEffect(() => {
        const el = rootRef.current;
        if (!el) return undefined;
        const report = () => heightRef.current?.(Math.ceil(el.getBoundingClientRect().height));
        report();
        if (typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(report);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        const onKey = (e) => {
            // The cities sheet answers its own Escape.
            if (e.key === 'Escape' && !citiesOpenRef.current) onClose?.();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const pickedTheme = trial?.theme || null;
    const pickedMusic = trial?.music || null;
    const pickedEdition = trial?.edition || null;
    const vipLook = !!pickedTheme && !isFreeLook(pickedTheme, occasion);
    const vipSong = !!pickedMusic && !FREE_TRACKS.includes(pickedMusic);

    const included = editionsFor(plan);
    const openingPlan = pickedEdition ? EDITIONS.find((e) => e.id === pickedEdition)?.plan || 'free' : 'free';
    const openingLocked = !!pickedEdition && !included.includes(pickedEdition);
    // The saved opening is already what the tray shows as picked, unless it is locked: then keeping pays.
    const openingChanged = !!pickedEdition && (pickedEdition !== shownEdition || openingLocked);
    // What the card plays now: the saved opening if the plan includes it, else the Gift box.
    const playing = included.includes(shownEdition) ? shownEdition : 'classic';

    const needPlan = topPlan([vipLook || vipSong ? 'vip' : null, openingLocked ? openingPlan : null]);
    const pay = !!needPlan;
    const any = !!pickedTheme || !!pickedMusic || !!pickedEdition;
    const keepable = !!pickedTheme || !!pickedMusic || openingChanged;
    const paidPicks = [vipLook ? 'look' : null, vipSong ? 'song' : null, openingLocked ? 'opening' : null].filter(Boolean);
    const onlyOpening = !pickedTheme && !pickedMusic && openingChanged;
    const lockedTag = openingLocked ? EDITIONS.find((e) => e.id === pickedEdition)?.tag : '';

    // The route row: for a Paper plane on screen, or picked to try.
    const planeShown = pickedEdition ? pickedEdition === 'plane' : playing === 'plane';
    const route = places?.from && places?.to ? `${places.from.n} to ${places.to.n}` : places?.from?.n || places?.to?.n || '';
    const saveEdition = shownEdition !== 'plane';

    const sectionLabel = plan === 'free' ? `Try openings, looks and songs on ${name}'s card` : `Try openings on ${name}'s card`;
    const resetLabel = plan === 'free' ? 'Back to my saved look, song and opening' : 'Back to my saved opening';

    return (
        <div
            className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-2 sm:px-3"
            style={{ paddingBottom: 'max(10px, env(safe-area-inset-bottom))' }}
        >
            <section
                ref={rootRef}
                aria-label={sectionLabel}
                className="bgc-solid pointer-events-auto w-full max-w-[460px] rounded-[26px] p-2.5 shadow-lift"
            >
                <div className="flex items-center justify-between gap-2">
                    {tabs.length > 1 ? (
                        <div role="tablist" aria-label="What to try" className="flex gap-1">
                            {tabs.map((id) => (
                                <button
                                    key={id}
                                    type="button"
                                    role="tab"
                                    aria-selected={tab === id}
                                    onClick={() => setTab(id)}
                                    className={`bgc-btn bgc-focus h-11 px-4 text-sm ${tab === id ? 'bgc-btn-accent' : ''}`}
                                >
                                    {TABS[id]}
                                </button>
                            ))}
                        </div>
                    ) : (
                        <p className="m-0 flex h-11 items-center gap-2 px-2 text-sm font-semibold">
                            <BookOpen size={18} strokeWidth={1.75} aria-hidden="true" />
                            How it opens
                        </p>
                    )}
                    <p className="bgc-muted m-0 hidden min-w-0 flex-1 truncate text-center text-xs min-[400px]:block">Nothing is saved until you keep it</p>
                    <button type="button" onClick={onClose} aria-label="Close and put the card back" className="bgc-focus bgc-muted grid h-11 w-11 shrink-0 place-items-center rounded-full">
                        <X size={20} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                </div>

                <div
                    role="group"
                    aria-label={TABS[tab]}
                    className="-mx-2.5 mt-0.5 flex snap-x gap-2 overflow-x-auto px-2.5 pb-1.5 pt-1"
                    style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}
                >
                    {tab === 'openings'
                        ? OPENINGS.map((opening) => {
                            const Icon = OPENING_ICON[opening.id] || Gift;
                            // 'now' marks what the card plays; 'saved' a pick its plan does not include yet.
                            const state = pickedEdition ? '' : playing === opening.id ? 'now' : shownEdition === opening.id ? 'saved' : '';
                            return (
                                <Chip
                                    key={opening.id}
                                    selected={pickedEdition === opening.id}
                                    onClick={() => onTry?.({ edition: opening.id })}
                                    label={`${opening.name}, ${opening.tag}${state ? `, ${state}` : ''}`}
                                >
                                    <Icon size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                                    {opening.name}
                                    <span className="bgc-muted text-xs font-normal" aria-hidden="true">{state ? `${opening.tag} \u00b7 ${state}` : opening.tag}</span>
                                </Chip>
                            );
                        })
                        : tab === 'looks'
                            ? LOOK_GROUPS.map((group) => {
                                const looks = CARD_LOOKS.filter((l) => l.group === group.id);
                                if (!looks.length) return null;
                                return (
                                    <div key={group.id} role="group" aria-label={group.label} className="flex shrink-0 items-center gap-2">
                                        <span className="bgc-muted shrink-0 pl-1 text-[11px] font-bold uppercase tracking-[0.12em]" aria-hidden="true">{group.label}</span>
                                        {looks.map((look) => (
                                            <Chip
                                                key={look.id}
                                                selected={pickedTheme === look.id}
                                                note={!pickedTheme && shownTheme === look.id ? 'now' : null}
                                                onClick={() => onTry?.({ theme: look.id })}
                                                label={`${look.name}${look.vip && !isFreeLook(look.id, occasion) ? ' (VIP look)' : ''}`}
                                            >
                                                <span className="h-5 w-5 shrink-0 rounded-full border border-black/10" style={{ background: look.swatch }} aria-hidden="true" />
                                                {look.name}
                                            </Chip>
                                        ))}
                                    </div>
                                );
                            })
                            : SONGS.map((song) => (
                                <Chip
                                    key={song.id}
                                    selected={pickedMusic === song.id}
                                    note={!pickedMusic && shownMusic === song.id ? 'now' : null}
                                    onClick={() => onTry?.({ music: song.id })}
                                    label={`${song.name}${song.vip ? ' (VIP song)' : ''}`}
                                >
                                    <span aria-hidden="true">{song.emoji}</span>
                                    {song.name}
                                </Chip>
                            ))}
                </div>

                {tab === 'openings' && (pickedEdition || planeShown) ? (
                    <div className="mt-0.5 flex items-center gap-2 px-1">
                        <p role="status" className="bgc-muted m-0 min-w-0 flex-1 py-1 text-xs leading-snug">
                            {pickedEdition ? 'Tap the card above to open it. ' : ''}
                            {openingLocked ? `Your card keeps the Gift box until ${lockedTag}. ` : ''}
                            {planeShown && route && !pickedEdition ? `Route: ${route}.` : ''}
                        </p>
                        {planeShown ? (
                            <button
                                type="button"
                                onClick={() => setCitiesOpen(true)}
                                aria-haspopup="dialog"
                                className="bgc-btn bgc-btn-ghost bgc-focus h-11 shrink-0 px-3.5 text-sm"
                            >
                                {places?.from || places?.to ? 'Change cities' : 'Add cities'}
                            </button>
                        ) : null}
                    </div>
                ) : null}

                <div className="mt-1 flex items-center gap-2">
                    {any ? (
                        <button type="button" onClick={onReset} disabled={busy} className="bgc-btn bgc-btn-ghost h-12 shrink-0 px-4 text-sm" aria-label={resetLabel}>
                            <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />
                            <span className="hidden min-[360px]:inline">Reset</span>
                        </button>
                    ) : null}
                    {keepable ? (
                        <button
                            type="button"
                            onClick={() => onKeep?.({ pay, plan: needPlan })}
                            disabled={busy}
                            className={`bgc-btn ${pay ? 'bgc-btn-gold' : 'bgc-btn-accent'} h-12 min-w-0 flex-1 px-3 text-sm`}
                        >
                            {busy ? <FlameSpinner size={16} tone="gold" label="Saving" /> : pay ? <Crown size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" /> : <Check size={16} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />}
                            <span className="truncate">
                                {pay
                                    ? <>Keep this {joinList(paidPicks)} · {plan === 'free' ? '' : '+'}<Price tier={PLAN_TO_TIER[needPlan]} upgradeFrom={plan === 'free' ? undefined : plan} /></>
                                    : onlyOpening ? 'Use this opening' : 'Save this'}
                            </span>
                        </button>
                    ) : (
                        <p className="bgc-muted m-0 min-h-12 flex-1 py-3 text-center text-sm">
                            {any
                                ? 'This is already your card’s opening.'
                                : `Tap ${tab === 'looks' ? 'a look' : tab === 'songs' ? 'a song' : 'an opening'} to try it on ${name}’s card.`}
                        </p>
                    )}
                </div>
            </section>

            <Sheet open={citiesOpen} onClose={() => setCitiesOpen(false)} labelledBy="bgc-cities-title" tone="velvet" size="sm" closeLabel="Close">
                <CitiesForm
                    pageId={pageId}
                    name={name}
                    places={places}
                    saveEdition={saveEdition}
                    planeLocked={!included.includes('plane')}
                    onClose={() => setCitiesOpen(false)}
                    onSaved={onOpeningSaved}
                />
            </Sheet>
        </div>
    );
}
