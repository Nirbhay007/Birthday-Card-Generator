'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, Crown, MoreHorizontal, PencilLine, RotateCcw } from 'lucide-react';
import Segmented from '@/components/ui/Segmented';
import { OCCASION_IDS, getOccasion } from './occasions';

const ICON = { size: 18, strokeWidth: 1.75, 'aria-hidden': true };

/**
 * StudioBar: the giver's one-row, 48px sticky control strip.
 *
 * [Back] [Film first | Letter first] ...... [Card unlocked …] [More]
 *
 * Replaces the old three-row wrapping ribbon. Recipients (gift mode) never
 * see it. The unlocked line is real text at every width: visible from `sm`,
 * visually hidden (but present for assistive tech) on phones, where a gold
 * crown carries the meaning instead. Once unlocked it is a button that
 * takes the giver to their magic link (which lives below the editor, so it
 * never pushes the page down after the unlock check).
 *
 * Vocabulary: "Film first / Letter first" is how the universe opens (the
 * same words as the editor); "keepsake" only ever means the image.
 */
export default function StudioBar({
    mode = 'cinema',
    onModeChange,
    occasionId = 'birthday',
    occasionHref,
    unlocked = false,
    checking = false,
    fromBuilder = false,
    onEdit,
    onShowLink = null,
    // A plain link on purpose: a full load so every piece of studio state
    // starts clean (stored keys and the saved universe are kept).
    startNewHref = '/premium?fresh=1',
}) {
    const router = useRouter();
    const [open, setOpen] = useState(false);
    const menuRef = useRef(null);
    const buttonRef = useRef(null);
    const menuId = useId();

    // Click-away, Escape (focus back to the trigger), and arrow-key roving.
    useEffect(() => {
        if (!open) return undefined;
        const items = () => Array.from(menuRef.current?.querySelectorAll('[role^="menuitem"]') || []);
        const raf = requestAnimationFrame(() => {
            const list = items();
            (list.find((el) => el.getAttribute('aria-checked') === 'true') || list[0])?.focus();
        });
        const onDown = (e) => {
            if (menuRef.current?.contains(e.target) || buttonRef.current?.contains(e.target)) return;
            setOpen(false);
        };
        const onKey = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
                buttonRef.current?.focus();
                return;
            }
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
            const list = items();
            if (!list.length) return;
            e.preventDefault();
            const i = list.indexOf(document.activeElement);
            let next = 0;
            if (e.key === 'ArrowDown') next = i < 0 || i >= list.length - 1 ? 0 : i + 1;
            else if (e.key === 'ArrowUp') next = i <= 0 ? list.length - 1 : i - 1;
            else if (e.key === 'End') next = list.length - 1;
            list[next]?.focus();
        };
        document.addEventListener('pointerdown', onDown, true);
        document.addEventListener('keydown', onKey);
        return () => {
            cancelAnimationFrame(raf);
            document.removeEventListener('pointerdown', onDown, true);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    const goBack = () => {
        try {
            if (window.history.length > 1) window.history.back();
            else router.push('/#create');
        } catch {
            router.push('/#create');
        }
    };

    const backCls =
        'press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-velvet-ink transition-colors duration-160 hover:bg-velvet-ink/10';

    return (
        <div className="prm-bar sticky top-0 z-40">
            <div className="mx-auto flex h-full max-w-5xl items-center gap-1.5 px-1.5 sm:gap-3 sm:px-4">
                {fromBuilder ? (
                    <button type="button" onClick={goBack} className={backCls} aria-label="Back to card editor">
                        <ArrowLeft {...ICON} />
                    </button>
                ) : (
                    <Link href="/" className={backCls} aria-label="Back to BirthdayGen home" prefetch={false}>
                        <ArrowLeft {...ICON} />
                    </Link>
                )}

                <Segmented
                    ariaLabel="First experience"
                    tone="velvet"
                    size="sm"
                    value={mode}
                    onChange={onModeChange}
                    className="w-[12.5rem] shrink-0 sm:w-[15rem]"
                    options={[
                        { value: 'cinema', label: 'Film first' },
                        { value: 'keepsake', label: 'Letter first' },
                    ]}
                />

                <div className="ml-auto flex min-w-0 items-center gap-1 sm:gap-2" aria-live="polite">
                    {checking ? (
                        <span className="hidden truncate text-sm text-velvet-muted sm:inline">Checking your unlock…</span>
                    ) : unlocked ? (
                        <button
                            type="button"
                            onClick={() => onShowLink?.()}
                            aria-label="Card unlocked. Show your magic link"
                            className="press inline-flex h-11 min-w-[44px] max-w-full items-center justify-center gap-1.5 rounded-full px-2 transition-colors duration-160 hover:bg-velvet-ink/10 sm:px-3"
                        >
                            <Crown size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-gold-400" />
                            <span className="sr-only truncate text-sm font-medium text-velvet-ink sm:not-sr-only sm:overflow-hidden sm:whitespace-nowrap">
                                Card unlocked — your link updates as you edit
                            </span>
                        </button>
                    ) : (
                        <span className="hidden truncate text-sm text-velvet-muted md:inline">Preview is free. Edit, then unlock.</span>
                    )}
                </div>

                <div className="relative shrink-0">
                    <button
                        ref={buttonRef}
                        type="button"
                        onClick={() => setOpen((v) => !v)}
                        aria-haspopup="menu"
                        aria-expanded={open}
                        aria-controls={open ? menuId : undefined}
                        aria-label="More studio options"
                        className="press inline-flex h-11 w-11 items-center justify-center rounded-full text-velvet-ink transition-colors duration-160 hover:bg-velvet-ink/10"
                    >
                        <MoreHorizontal {...ICON} />
                    </button>
                    {open ? (
                        <div
                            ref={menuRef}
                            id={menuId}
                            role="menu"
                            aria-label="Studio options"
                            className="absolute right-0 top-[calc(100%+6px)] z-50 w-64 overflow-hidden rounded-2xl border border-velvet-line bg-velvet-2 p-1.5 shadow-[0_24px_60px_-20px_rgba(0,0,0,0.85)]"
                        >
                            <p className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-[0.16em] text-velvet-muted" aria-hidden="true">
                                Occasion
                            </p>
                            {OCCASION_IDS.map((id) => {
                                const on = id === occasionId;
                                return (
                                    <a
                                        key={id}
                                        role="menuitemradio"
                                        aria-checked={on}
                                        href={occasionHref ? occasionHref(id) : `/premium?occasion=${id}`}
                                        className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl px-3 text-[15px] text-velvet-ink outline-none hover:bg-velvet-3 focus-visible:bg-velvet-3"
                                    >
                                        {getOccasion(id).label}
                                        {on ? <Check size={16} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" /> : null}
                                    </a>
                                );
                            })}
                            <div className="my-1.5 h-px bg-velvet-line" role="separator" />
                            <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                    setOpen(false);
                                    onEdit?.();
                                }}
                                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-[15px] text-velvet-ink outline-none hover:bg-velvet-3 focus-visible:bg-velvet-3"
                            >
                                <PencilLine size={16} strokeWidth={1.75} aria-hidden="true" className="text-velvet-muted" />
                                Edit names and words
                            </button>
                            <a
                                role="menuitem"
                                href={startNewHref}
                                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-[15px] text-velvet-ink outline-none hover:bg-velvet-3 focus-visible:bg-velvet-3"
                            >
                                <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" className="text-velvet-muted" />
                                Start new
                            </a>
                        </div>
                    ) : null}
                </div>
            </div>
        </div>
    );
}
