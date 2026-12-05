'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Crown, Music2, Palette, Play, Square } from 'lucide-react';
import Sheet from '@/components/ui/Sheet';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import CardPreview from '@/components/card-preview/CardPreview';
import { FREE_TRACKS, VIP_TRACKS, PRO_TRACKS, playAudioPreview, stopAllAudioPreviews } from '@/lib/music';
import { COUNTS } from '@/lib/pricing';
import { getPlan } from '@/lib/entitlements';
import { CARD_LOOKS, LOOK_GROUPS, lookName as nameOfLook } from '@/lib/cardLooks';
import { haptic } from '@/lib/motion';
import { cn } from '@/lib/utils';

// VIP looks first (the reason they paid), grouped as in the picker: the
// signature looks in a hand-picked order, then Festival and Kids, and the two
// free looks last. Names and groups come from src/lib/cardLooks.js.
const SIGNATURE_ORDER = ['royal', 'midnight', 'aurora', 'sunset', 'neon', 'princess', 'holo', 'retro'];
const LOOKS = [
    ...SIGNATURE_ORDER.map((id) => CARD_LOOKS.find((l) => l.id === id)),
    ...CARD_LOOKS.filter((l) => l.group === 'festival' || l.group === 'kids'),
    ...CARD_LOOKS.filter((l) => !l.vip),
].map(({ id, name, group, vip }) => ({ id, name, group, vip }));
const GROUP_LABEL = Object.fromEntries(LOOK_GROUPS.map((g) => [g.id, g.label]));

const TRACKS = [
    ...VIP_TRACKS,
    ...PRO_TRACKS,
    ...FREE_TRACKS,
];

function photoUrl(p) {
    if (!p) return '';
    if (typeof p === 'string') return p;
    return p.url || p.src || '';
}

function initialTheme(page) {
    const t = page?.originalTheme || page?.theme;
    return LOOKS.some((l) => l.id === t) ? t : 'royal';
}

function initialMusic(page) {
    const m = page?.originalMusic || page?.music;
    return TRACKS.some((t) => t.id === m) ? m : 'musicbox';
}

function CustomizerBody({ page, photos, theme, setTheme, music, setMusic, previewId, togglePreview, titleRef }) {
    const railRef = useRef(null);
    const list = (Array.isArray(photos) ? photos : page.photos || []).map(photoUrl).filter(Boolean);

    const thumbRef = useRef(null);
    const rafRef = useRef(0);

    // Rail progress affordance: thumb width = visible share, offset = scroll.
    const syncThumb = () => {
        const rail = railRef.current;
        const thumb = thumbRef.current;
        if (!rail || !thumb) return;
        const visible = rail.clientWidth / Math.max(1, rail.scrollWidth);
        const max = Math.max(1, rail.scrollWidth - rail.clientWidth);
        const progress = Math.min(1, Math.max(0, rail.scrollLeft / max));
        const scale = Math.min(1, Math.max(0.15, visible));
        // translate is in the unscaled box (100% = track width), then scale from the left.
        thumb.style.transform = `translateX(${progress * (1 - scale) * 100}%) scaleX(${scale})`;
    };
    const onRailScroll = () => {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(syncThumb);
    };

    // Bring the current look into view in the rail.
    useEffect(() => {
        const rail = railRef.current;
        const el = rail?.querySelector('[aria-pressed="true"]');
        if (rail && el) {
            const r = rail.getBoundingClientRect();
            const e = el.getBoundingClientRect();
            const target = rail.scrollLeft + (e.left - r.left) - (r.width - e.width) / 2;
            rail.scrollLeft = Math.max(0, target);
        }
        syncThumb();
        return () => cancelAnimationFrame(rafRef.current);
    }, []);

    const currentName = LOOKS.some((l) => l.id === theme) ? nameOfLook(theme) : 'Royal Gold';

    return (
        <div className="flex flex-col gap-6 pb-2">
            <header className="flex items-center gap-4 pt-2">
                <div className="shrink-0 -rotate-2">
                    <CardPreview
                        theme={theme}
                        variant="paid"
                        size="tile"
                        crown
                        name={page.recipientName}
                        message={page.message}
                        photos={list}
                    />
                </div>
                <div className="min-w-0">
                    <p className="eyebrow-velvet flex items-center gap-1.5"><Crown size={13} strokeWidth={1.75} aria-hidden="true" />VIP</p>
                    <h2 id="customizer-title" ref={titleRef} tabIndex={-1} className="mt-1 font-display text-display-m text-velvet-ink text-balance focus-visible:outline-0">
                        Customize VIP Look &amp; Sound
                    </h2>
                    <p className="mt-1.5 text-sm leading-snug text-velvet-muted text-pretty" aria-live="polite">
                        {currentName} on {page.recipientName ? `${page.recipientName}'s` : 'their'} card. Same link, it updates instantly.
                    </p>
                </div>
            </header>

            <section aria-labelledby="customizer-looks">
                <div className="flex items-baseline justify-between gap-3">
                    <h3 id="customizer-looks" className="flex items-center gap-2 text-[15px] font-semibold text-velvet-ink">
                        <Palette size={16} strokeWidth={1.75} aria-hidden="true" className="text-velvet-muted" />
                        Look
                    </h3>
                    <p className="text-sm text-velvet-muted">{COUNTS.vipLooks} VIP looks</p>
                </div>
                <div
                    ref={railRef}
                    onScroll={onRailScroll}
                    className="snap-rail -mx-5 mt-3 px-5 pb-1 md:-mx-7 md:px-7"
                    role="group"
                    aria-label="Looks"
                >
                    {LOOKS.map((look, index) => {
                        const on = theme === look.id;
                        const startsGroup = index === 0 || LOOKS[index - 1].group !== look.group;
                        return (
                            <button
                                key={look.id}
                                type="button"
                                aria-pressed={on}
                                aria-label={look.name}
                                onClick={() => {
                                    haptic('select');
                                    setTheme(look.id);
                                }}
                                className="press snap-item flex w-[132px] flex-col items-center gap-2 rounded-[18px] text-center"
                            >
                                {/* Group label on the first tile of a group; the others keep an empty line so names share a baseline. */}
                                <span aria-hidden="true" className="block h-4 w-full truncate px-1 text-left text-xs font-semibold uppercase leading-4 tracking-[0.12em] text-velvet-muted">
                                    {startsGroup ? GROUP_LABEL[look.group] : null}
                                </span>
                                <span className={cn('relative block rounded-[16px] p-[3px] transition-colors duration-160 ease-std', on ? 'bg-gold-400' : 'bg-transparent')}>
                                    <CardPreview theme={look.id} variant="paid" size="tile" name={page.recipientName} className="!w-[126px]" />
                                    {on ? (
                                        <span className="absolute right-2 top-2 z-[5] flex h-6 w-6 items-center justify-center rounded-full bg-gold-400 text-ink">
                                            <Check size={14} strokeWidth={2} aria-hidden="true" />
                                        </span>
                                    ) : null}
                                </span>
                                <span className={cn('text-sm font-semibold leading-tight', on ? 'text-velvet-ink' : 'text-velvet-muted')} aria-hidden="true">
                                    {look.name}
                                </span>
                            </button>
                        );
                    })}
                </div>
                <div className="mx-auto mt-3 h-0.5 w-24 overflow-hidden rounded-full bg-velvet-ink/15" aria-hidden="true">
                    <div ref={thumbRef} className="h-full w-full origin-left rounded-full bg-gold-300" style={{ transform: 'scaleX(0.3)' }} />
                </div>
            </section>

            <section aria-labelledby="customizer-songs">
                <div className="flex items-baseline justify-between gap-3">
                    <h3 id="customizer-songs" className="flex items-center gap-2 text-[15px] font-semibold text-velvet-ink">
                        <Music2 size={16} strokeWidth={1.75} aria-hidden="true" className="text-velvet-muted" />
                        Song
                    </h3>
                    <p className="text-sm text-velvet-muted">{COUNTS.extraSongs} extra songs</p>
                </div>
                <ul className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                    {TRACKS.map((trk) => {
                        const on = music === trk.id;
                        const playing = previewId === trk.id;
                        return (
                            <li
                                key={trk.id}
                                className={cn(
                                    'flex min-h-[56px] items-center gap-1 rounded-full border pl-1.5 pr-2 transition-colors duration-160 ease-std',
                                    on ? 'border-gold-400 bg-gold-400/10' : 'border-velvet-line bg-velvet-2',
                                )}
                            >
                                {trk.id !== 'off' ? (
                                    <button
                                        type="button"
                                        onClick={() => togglePreview(trk.id)}
                                        aria-label={playing ? `Stop ${trk.name}` : `Preview ${trk.name}`}
                                        aria-pressed={playing}
                                        className={cn(
                                            'press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
                                            playing ? 'bg-velvet-ink text-ink' : 'text-velvet-ink hover:bg-velvet-ink/10',
                                        )}
                                    >
                                        {playing
                                            ? <Square size={14} strokeWidth={1.75} fill="currentColor" aria-hidden="true" />
                                            : <Play size={16} strokeWidth={1.75} aria-hidden="true" className="translate-x-px" />}
                                    </button>
                                ) : (
                                    <span className="inline-flex h-11 w-11 shrink-0" aria-hidden="true" />
                                )}
                                <button
                                    type="button"
                                    aria-pressed={on}
                                    onClick={() => {
                                        haptic('select');
                                        setMusic(trk.id);
                                    }}
                                    className="press flex min-h-[48px] min-w-0 flex-1 items-center justify-between gap-2 rounded-full pl-1 pr-1 text-left"
                                >
                                    <span className="min-w-0">
                                        <span className="block truncate text-[15px] font-semibold text-velvet-ink">{trk.name}</span>
                                    </span>
                                    {on ? <Check size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-gold-300" /> : null}
                                </button>
                            </li>
                        );
                    })}
                </ul>
            </section>

        </div>
    );
}

/**
 * VipCustomizerModal({ isOpen, onClose, page, onUpdated, photos })
 *
 * Velvet Customize sheet for paid owners: a live CardPreview header, the looks
 * as a snap carousel of real previews, songs as pills with preview. Save
 * PATCHes theme + music, calls onUpdated(updatedPage), dispatches
 * bgen:vip_activated { track, cardId, plan } and never reloads (the parent
 * re-syncs data-theme). Reload only when onUpdated is absent. Errors toast.
 */
export default function VipCustomizerModal({ isOpen, onClose, page, onUpdated, photos }) {
    const [wasOpen, setWasOpen] = useState(false);
    const [theme, setTheme] = useState(() => initialTheme(page));
    const [music, setMusic] = useState(() => initialMusic(page));
    const [saving, setSaving] = useState(false);
    const [previewId, setPreviewId] = useState(null);
    // Initial focus on the title (not the panel, which would draw a ring).
    const titleRef = useRef(null);

    // Every open starts from the card as it is now (adjust state on prop change).
    if (isOpen && !wasOpen) {
        setWasOpen(true);
        setTheme(initialTheme(page));
        setMusic(initialMusic(page));
        setPreviewId(null);
    } else if (!isOpen && wasOpen) {
        setWasOpen(false);
    }

    useEffect(() => () => stopAllAudioPreviews(), []);

    const stopPreview = () => {
        stopAllAudioPreviews();
        setPreviewId(null);
    };

    const togglePreview = (trackId) => {
        if (previewId === trackId) {
            stopPreview();
            return;
        }
        stopAllAudioPreviews();
        if (trackId === 'off') {
            setPreviewId(null);
            return;
        }
        playAudioPreview(trackId, () => setPreviewId((curr) => (curr === trackId ? null : curr)));
        setPreviewId(trackId);
    };

    // Cancel, Escape, the X and drag-to-dismiss all stop preview audio.
    const handleClose = () => {
        stopPreview();
        onClose?.();
    };

    if (!page) return null;
    const paid = getPlan(page) !== 'free';

    const handleSave = async () => {
        if (!paid) {
            handleClose();
            try { window.dispatchEvent(new CustomEvent('vip:open', { detail: { plan: 'vip', source: 'customize' } })); } catch { }
            return;
        }
        setSaving(true);
        stopPreview();
        let editToken = '';
        try { editToken = localStorage.getItem(`bgen_edit_token_${page.id}`) || ''; } catch { }
        try {
            const res = await fetch(`/api/birthday/${page.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ theme, music, ...(editToken ? { editToken } : {}) }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) {
                toast({
                    title: 'Not saved',
                    description: data?.error || 'If you made this card on another device, customize it from that device.',
                    tone: 'error',
                });
                return;
            }
            // Only the look and song change here. The PATCH response also echoes
            // the owner's saved Premiere inputs (voiceUrl, revealAt, secretGift)
            // and raw DB fields; merging those into the card page would switch
            // Premiere-gated surfaces on in the owner's view of a VIP card.
            const savedTheme = typeof data.page?.theme === 'string' ? data.page.theme : theme;
            const savedMusic = typeof data.page?.music === 'string' ? data.page.music : music;
            const updated = { id: page.id, theme: savedTheme, music: savedMusic, originalTheme: savedTheme, originalMusic: savedMusic };
            try {
                window.dispatchEvent(new CustomEvent('bgen:vip_activated', {
                    detail: { track: savedMusic, cardId: page.id, plan: getPlan(page) },
                }));
            } catch { }
            haptic('success');
            toast({ title: 'Saved to the card', description: 'The new look and song are live on the same link.', tone: 'success' });
            if (onUpdated) {
                onUpdated(updated);
                handleClose();
            } else {
                window.location.reload();
            }
        } catch {
            toast({ title: 'Not saved', description: 'Please check your connection and try again.', tone: 'error' });
        } finally {
            setSaving(false);
        }
    };

    const footer = (
        <div className="flex items-center gap-2">
            <button
                type="button"
                onClick={handleClose}
                className="press inline-flex h-14 shrink-0 items-center rounded-full px-3 text-base font-semibold text-velvet-muted hover:text-velvet-ink"
            >
                Cancel
            </button>
            <Button
                variant="vip"
                size="lg"
                fullWidth
                loading={saving}
                onClick={handleSave}
                className="min-w-0 flex-1"
            >
                {paid ? 'Apply & Save to Card' : 'Unlock these with VIP'}
            </Button>
        </div>
    );

    return (
        <Sheet
            open={!!isOpen}
            onClose={handleClose}
            labelledBy="customizer-title"
            tone="velvet"
            size="md"
            closeLabel="Close customizer"
            initialFocusRef={titleRef}
            footer={footer}
        >
            <CustomizerBody
                page={page}
                photos={photos}
                theme={theme}
                setTheme={setTheme}
                music={music}
                setMusic={setMusic}
                previewId={previewId}
                togglePreview={togglePreview}
                titleRef={titleRef}
            />
        </Sheet>
    );
}

export { VipCustomizerModal };
