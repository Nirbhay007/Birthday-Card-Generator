'use client';

/* eslint-disable @next/next/no-img-element -- card photos are R2/blob URLs rendered as-is */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, ChevronRight, Lock } from 'lucide-react';
import { motion, AnimatePresence, useIsPresent, useReducedMotion } from 'framer-motion';
import { track } from '@/lib/track';
import { useBackToClose } from '@/hooks/useBackToClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useScrollLock } from '@/hooks/useScrollLock';

const TILTS = [-2.2, 1.6, -1.1, 2.4, -1.8, 1.2];
const AMBIENCE_PAUSE_EVENT = 'bgen:ambience_pause';

const getPhotoUrl = (p) => (typeof p === 'string' ? p : (p?.url || ''));

function Lightbox({ photos, index, onIndex, onClose }) {
    const ref = useRef(null);
    const reduce = useReducedMotion();
    const isPresent = useIsPresent();
    const [dir, setDir] = useState(0);
    const total = photos.length;

    useScrollLock(true);
    useFocusTrap(ref, true, { returnFocus: true });
    // Back closes the viewer (a recipient from WhatsApp has no page behind it,
    // so Back would otherwise close the tab).
    useBackToClose(isPresent, onClose, 'lightbox');

    const go = useCallback((delta) => {
        if (total < 2) return;
        setDir(delta);
        onIndex((i) => (i + delta + total) % total);
    }, [onIndex, total]);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') { e.preventDefault(); onClose(); }
            if (e.key === 'ArrowRight') go(1);
            if (e.key === 'ArrowLeft') go(-1);
        };
        document.addEventListener('keydown', onKey);
        try { window.dispatchEvent(new CustomEvent(AMBIENCE_PAUSE_EVENT, { detail: { on: true } })); } catch { }
        return () => {
            document.removeEventListener('keydown', onKey);
            try { window.dispatchEvent(new CustomEvent(AMBIENCE_PAUSE_EVENT, { detail: { on: false } })); } catch { }
        };
    }, [go, onClose]);

    const variants = reduce
        ? { enter: { opacity: 0 }, center: { opacity: 1 }, exit: { opacity: 0 } }
        : {
            enter: (d) => ({ opacity: 0, x: d >= 0 ? '40%' : '-40%' }),
            center: { opacity: 1, x: 0 },
            exit: (d) => ({ opacity: 0, x: d >= 0 ? '-40%' : '40%' }),
        };

    const btn = 'grid h-12 w-12 place-items-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

    return (
        <motion.div
            ref={ref}
            className="fixed inset-0 z-[60] flex flex-col bg-[rgba(12,10,9,0.94)]"
            role="dialog"
            aria-modal="true"
            aria-label="Photo memories viewer"
            tabIndex={-1}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: reduce ? 0.12 : 0.2 } }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
        >
            <div className="flex items-center justify-between px-3" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
                <p className="m-0 px-2 text-sm font-semibold tabular-nums text-white/80" aria-live="polite">
                    {index + 1} / {total}
                </p>
                <button type="button" onClick={onClose} className={btn} aria-label="Close photo viewer">
                    <X size={22} strokeWidth={1.75} aria-hidden="true" />
                </button>
            </div>

            <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-3" onClick={onClose}>
                <AnimatePresence initial={false} custom={dir} mode="popLayout">
                    <motion.img
                        key={index}
                        custom={dir}
                        variants={variants}
                        initial="enter"
                        animate="center"
                        exit="exit"
                        transition={{ duration: reduce ? 0.12 : 0.28, ease: [0.16, 1, 0.3, 1] }}
                        src={getPhotoUrl(photos[index])}
                        alt={`Memory ${index + 1} of ${total}`}
                        className="max-h-full max-w-full select-none rounded-xl object-contain shadow-2xl"
                        style={{ maxHeight: 'calc(100dvh - 170px)', touchAction: 'pan-y' }}
                        draggable={false}
                        drag={total > 1 ? 'x' : false}
                        dragConstraints={{ left: 0, right: 0 }}
                        dragElastic={0.7}
                        dragMomentum={false}
                        onDragEnd={(_e, info) => {
                            if (info.offset.x < -70 || info.velocity.x < -450) go(1);
                            else if (info.offset.x > 70 || info.velocity.x > 450) go(-1);
                        }}
                        onClick={(e) => e.stopPropagation()}
                    />
                </AnimatePresence>
            </div>

            <div className="flex items-center justify-center gap-4 px-3" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))', paddingTop: 12 }}>
                <button type="button" onClick={() => go(-1)} className={btn} aria-label="Previous photo" disabled={total < 2}>
                    <ChevronLeft size={24} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <div className="flex max-w-[50vw] flex-wrap items-center justify-center gap-1.5" aria-hidden="true">
                    {photos.map((p, i) => (
                        <span
                            key={`${getPhotoUrl(p)}-${i}`}
                            className="h-1.5 rounded-full bg-white transition-[opacity,transform] duration-200"
                            style={{ width: 6, opacity: i === index ? 1 : 0.35, transform: i === index ? 'scale(1.35)' : 'none' }}
                        />
                    ))}
                </div>
                <button type="button" onClick={() => go(1)} className={btn} aria-label="Next photo" disabled={total < 2}>
                    <ChevronRight size={24} strokeWidth={1.75} aria-hidden="true" />
                </button>
            </div>
        </motion.div>
    );
}

/**
 * PhotoGallery({ photos, lockedCount, isOwner, isVip, onUnlockVip })
 * Polaroid grid + swipeable lightbox (drag-x paging, dots, prev/next on every
 * breakpoint, Escape, Back, focus trap, scroll lock). The '+N · Unlock all' tile is
 * owner-only: recipients never see a lock.
 * e2e: buttons 'View photo memory N', images 'Birthday memory photo N'.
 */
export default function PhotoGallery({ photos, lockedCount = 0, onUnlockVip = null, isOwner = false, isVip = false }) {
    const [selected, setSelected] = useState(null);
    const list = (photos || []).filter((p) => !!getPhotoUrl(p));
    const showLocked = isOwner && !isVip && lockedCount > 0;
    const close = useCallback(() => setSelected(null), []);
    const setIndex = useCallback((fn) => setSelected((i) => (typeof fn === 'function' ? fn(i ?? 0) : fn)), []);

    if (list.length === 0 && !showLocked) return null;

    const openUpsell = () => {
        track('photo_cap_upsell_click', { path: '/b/[id]' });
        if (onUnlockVip) onUnlockVip();
        else {
            try { window.dispatchEvent(new CustomEvent('vip:open', { detail: { plan: 'vip', source: 'photos' } })); } catch { }
        }
    };

    // Layout: 2 columns on phones (an odd count gets a wider hero polaroid on
    // top), 2 or 3 on larger screens so no row is left with a lonely photo.
    const tiles = list.length + (showLocked ? 1 : 0);
    const wideCols = tiles === 4 || tiles <= 2 ? 'sm:grid-cols-2 sm:max-w-2xl' : 'sm:grid-cols-3';
    const hero = tiles >= 3 && tiles % 2 === 1;
    // A single memory is centred on its own, never stranded in a half-empty row.
    const gridCls = tiles === 1
        ? 'mx-auto grid max-w-[300px] grid-cols-1 sm:max-w-[340px]'
        : `mx-auto grid grid-cols-2 gap-x-4 gap-y-5 sm:gap-x-6 sm:gap-y-7 ${wideCols}`;

    return (
        <div className="mx-auto w-full max-w-3xl">
            <div className={gridCls}>
                {list.map((photo, index) => {
                    const url = getPhotoUrl(photo);
                    const isHero = hero && index === 0;
                    return (
                        <button
                            key={photo?.id || `${url}-${index}`}
                            type="button"
                            className={`bgc-focus group block rounded-[6px] bg-white p-2 pb-7 text-left shadow-lift transition-transform duration-200 ease-expo fine:hover:-translate-y-1${isHero ? ' col-span-2 mx-auto w-[74%] sm:col-span-1 sm:mx-0 sm:w-auto' : ''}`}
                            style={{ rotate: `${TILTS[index % TILTS.length]}deg` }}
                            onClick={() => setSelected(index)}
                            aria-label={`View photo memory ${index + 1}`}
                        >
                            <span className="block aspect-square overflow-hidden rounded-[3px] bg-[#ece7e1]">
                                <img
                                    src={url}
                                    alt={`Birthday memory photo ${index + 1}`}
                                    className="h-full w-full object-cover"
                                    loading="lazy"
                                    decoding="async"
                                    draggable={false}
                                    onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
                                />
                            </span>
                        </button>
                    );
                })}

                {showLocked && (
                    <button
                        type="button"
                        onClick={openUpsell}
                        className="bgc-focus flex flex-col rounded-[6px] p-2 pb-7 shadow-lift"
                        style={{ rotate: `${TILTS[list.length % TILTS.length]}deg`, background: '#FBF3DC', border: '1.5px dashed #C8962B' }}
                        aria-label={`${lockedCount} more photo${lockedCount === 1 ? '' : 's'} saved. Unlock all with VIP`}
                    >
                        <span className="grid aspect-square w-full place-items-center rounded-[3px]" style={{ background: '#F2C14E', color: '#1C1917' }}>
                            <span className="flex flex-col items-center gap-1">
                                <Lock size={18} strokeWidth={1.75} aria-hidden="true" />
                                <span className="font-display text-[1.75rem] font-extrabold leading-none tabular-nums">+{lockedCount}</span>
                                <span className="text-sm font-semibold">Unlock all</span>
                            </span>
                        </span>
                    </button>
                )}
            </div>

            {showLocked && (
                <p className="bgc-muted m-0 mt-5 text-center text-sm">
                    Only you see the gold tile. {lockedCount === 1 ? 'Your other photo is saved and switches on with VIP.' : `Your other ${lockedCount} photos are saved and switch on with VIP.`}
                </p>
            )}

            {typeof document !== 'undefined'
                ? createPortal(
                    <AnimatePresence>
                        {selected !== null && list.length > 0 ? (
                            <Lightbox key="lightbox" photos={list} index={Math.min(selected, list.length - 1)} onIndex={setIndex} onClose={close} />
                        ) : null}
                    </AnimatePresence>,
                    document.body,
                )
                : null}
        </div>
    );
}
