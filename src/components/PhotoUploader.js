'use client';

/* eslint-disable @next/next/no-img-element -- local blob: previews must render as-is */
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { useDropzone } from 'react-dropzone';
import { AnimatePresence, motion, useDragControls, useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, GripVertical, ImagePlus, Lock, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EASE, haptic } from '@/lib/motion';
import { compressAndNormalizeImage } from '@/lib/imageUtils';
import { DATE_SOURCE_LABEL, readPhotoDate } from '@/lib/photoDate';
import { toast } from '@/components/ui/toast';
import FlameSpinner from '@/components/ui/FlameSpinner';

const MAX_RAW_FILE_SIZE = 25 * 1024 * 1024; // raw camera limit before client compression
const ACCEPT = {
    'image/*': ['.jpeg', '.jpg', '.png', '.webp', '.heic', '.heif', '.gif', '.bmp', '.tiff', '.tif', '.avif'],
};

let photoSeq = 0;
function nextPhotoId() {
    photoSeq += 1;
    return `ph_${Date.now().toString(36)}_${photoSeq}`;
}

export function photoKey(photo, index) {
    if (typeof photo === 'string') return photo;
    return photo?.id || photo?.preview || `photo-${index}`;
}

function srcOf(photo) {
    return typeof photo === 'string' ? photo : photo?.preview || photo?.url;
}

function plural(n, word) {
    return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// `ref` is a plain prop in React 19: AnimatePresence mode="popLayout" hands
// one to each child and needs it on the DOM node to pop an exiting tile out
// of the grid (otherwise it keeps its slot until the exit finishes).
function PhotoTile({ ref, photo, index, count, locked, reduce, dragging, onRemove, onMove, onDragStart, onDragMove, onDragEnd }) {
    const controls = useDragControls();
    const n = index + 1;
    const displayName = typeof photo === 'object' && photo?.name ? photo.name : `Photo ${n}`;
    const enterDelay = typeof photo === 'object' && photo?.enterDelay ? photo.enterDelay : 0;
    const canDrag = !reduce && count > 1;
    const year = Number.isInteger(photo?.meta?.year) ? photo.meta.year : null;
    const yearSource = DATE_SOURCE_LABEL[photo?.meta?.source];

    return (
        <motion.li
            ref={ref}
            layout={reduce ? false : 'position'}
            drag={canDrag}
            dragListener={false}
            dragControls={controls}
            dragSnapToOrigin
            dragMomentum={false}
            dragElastic={0.2}
            onDragStart={() => onDragStart(photo)}
            onDrag={(_e, info) => onDragMove(photo, info)}
            onDragEnd={() => onDragEnd()}
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1, transition: reduce ? { duration: 0 } : { duration: 0.32, ease: EASE.out, delay: enterDelay } }}
            exit={{ opacity: 0, scale: reduce ? 1 : 0.9, transition: { duration: reduce ? 0 : 0.16, ease: EASE.in } }}
            whileDrag={{ scale: 1.06 }}
            transition={{ layout: { type: 'spring', stiffness: 420, damping: 34 } }}
            className={cn(
                'group relative aspect-square list-none overflow-hidden rounded-2xl bg-paper-2',
                dragging ? 'z-20 shadow-lift ring-2 ring-brand-600' : 'z-0 ring-1 ring-line',
            )}
        >
            <img
                src={srcOf(photo)}
                alt={`Upload ${n}`}
                className="h-full w-full select-none object-cover"
                draggable={false}
                decoding="async"
                onError={(e) => {
                    e.currentTarget.style.display = 'none';
                    const fallback = e.currentTarget.parentElement?.querySelector('[data-img-fallback]');
                    if (fallback) fallback.style.display = 'flex';
                }}
            />
            <div data-img-fallback="" className="absolute inset-0 hidden flex-col items-center justify-center gap-1 p-2 text-center text-muted">
                <ImagePlus size={22} strokeWidth={1.75} aria-hidden="true" />
                <span className="max-w-full truncate px-1 text-xs font-semibold">{displayName}</span>
                <span className="text-xs">Ready to upload</span>
            </div>

            {locked ? (
                <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 bg-ink/40">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ink/70 text-gold-400">
                        <Lock size={15} strokeWidth={2} />
                    </span>
                    <span className="text-xs font-bold tracking-wide text-gold-200">VIP</span>
                </div>
            ) : null}
            {locked ? <span className="sr-only">Photo {n} shows with VIP.</span> : null}

            {index === 0 ? (
                <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-full bg-ink/75 px-2 py-0.5 text-xs font-semibold leading-4 text-white">
                    Cover
                </span>
            ) : null}

            {year ? (
                <>
                    <span aria-hidden="true" data-photo-year={year} className="pointer-events-none absolute left-1.5 top-1.5 rounded-full bg-ink/75 px-2 py-0.5 text-xs font-semibold leading-4 tabular-nums text-white">
                        {year}
                    </span>
                    <span className="sr-only">Photo {n} is from {year}{yearSource ? `, ${yearSource}` : ''}.</span>
                </>
            ) : null}

            <button
                type="button"
                onClick={() => onRemove(index)}
                aria-label={`Remove photo ${n}`}
                className="absolute right-0 top-0 z-10 inline-flex h-11 w-11 items-center justify-center"
            >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-ink/70 text-white transition-colors duration-160 fine:group-hover:bg-ink/85">
                    <X size={15} strokeWidth={2} aria-hidden="true" />
                </span>
            </button>

            {canDrag ? (
                <span
                    aria-hidden="true"
                    title="Drag to reorder"
                    onPointerDown={(event) => {
                        event.preventDefault();
                        controls.start(event);
                    }}
                    className="absolute bottom-0 right-0 z-10 inline-flex h-11 w-11 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
                >
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-ink/70 text-white">
                        <GripVertical size={15} strokeWidth={2} />
                    </span>
                </span>
            ) : null}

            {/* Keyboard reordering: the 44px arrows appear when a control in the tile has focus. */}
            <div className="pointer-events-none absolute inset-x-0 top-1/2 z-10 flex -translate-y-1/2 justify-between opacity-0 focus-within:pointer-events-auto focus-within:opacity-100">
                <button
                    type="button"
                    onClick={() => onMove(index, -1)}
                    disabled={index === 0}
                    aria-label={`Move photo ${n} left`}
                    className="inline-flex h-11 w-11 items-center justify-center disabled:opacity-30"
                >
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ink/80 text-white">
                        <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => onMove(index, 1)}
                    disabled={index === count - 1}
                    aria-label={`Move photo ${n} right`}
                    className="inline-flex h-11 w-11 items-center justify-center disabled:opacity-30"
                >
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-ink/80 text-white">
                        <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
                    </span>
                </button>
            </div>
        </motion.li>
    );
}

/**
 * PhotoUploader({ photos, setPhotos, maxPhotos = 12, freeLimit = 3, pending = null, onProcessingChange })
 *
 * Photos are prepared on the device (HEIC conversion, downscaling) and kept
 * as local previews: the network upload happens only at Generate. The one
 * file input accepts multiple files; a batch that overflows the cap keeps
 * what fits. Drag the 44px handle to reorder (the page still scrolls
 * everywhere else); keyboard users get 44px arrow buttons. Photos past the
 * free limit carry a gold VIP lock.
 *
 * The year each photo was taken (EXIF, else the file name) is read from the
 * original before it is compressed and kept as `item.meta = { year, month,
 * source }` for the memory lane; PhotoYearsRow edits it, and a year badge
 * shows it on the tile. Nothing else of the original (GPS, camera) is kept.
 *
 * Preparation progress ({ done, total } | null) is reported through
 * onProcessingChange, so the form can hold Generate until every picked photo
 * is in. A batch keeps going if this step unmounts (Back); `pending` is the
 * form's copy of that progress, so a remounted uploader still shows it.
 */
function PhotoUploader({ photos = [], setPhotos, maxPhotos = 12, freeLimit = 3, pending = null, onProcessingChange }) {
    const reduce = useReducedMotion();
    const [ownProcessing, setOwnProcessing] = useState(null); // { done, total } | null
    const processing = ownProcessing || pending;
    const reportRef = useRef(onProcessingChange);
    useEffect(() => {
        reportRef.current = onProcessingChange;
    }, [onProcessingChange]);
    const setProcessing = useCallback((value) => {
        setOwnProcessing(value);
        reportRef.current?.(value);
    }, []);
    const [draggingId, setDraggingId] = useState(null);
    const gridRef = useRef(null);
    const countRef = useRef(photos.length);
    useEffect(() => {
        countRef.current = photos.length;
    }, [photos.length]);

    const full = photos.length >= maxPhotos;

    const handleAddFiles = useCallback(async (fileList, rejectedCount = 0) => {
        const files = Array.from(fileList || []);
        if (!files.length && !rejectedCount) return;

        const oversized = files.filter((f) => f.size > MAX_RAW_FILE_SIZE);
        const usable = files.filter((f) => f.size <= MAX_RAW_FILE_SIZE);
        const room = Math.max(0, maxPhotos - countRef.current);
        const batch = usable.slice(0, room);
        const overflow = usable.length - batch.length;

        if (oversized.length) {
            toast({
                tone: 'error',
                title: oversized.length === 1 ? `“${oversized[0].name}” is over 25MB` : `${oversized.length} photos are over 25MB`,
                description: 'Pick a smaller photo, or a screenshot of it.',
            });
        }
        if (rejectedCount) {
            toast({ tone: 'error', title: rejectedCount === 1 ? 'That file isn’t a photo we can use' : `${rejectedCount} files aren’t photos we can use`, description: 'JPG, PNG, WebP, HEIC, GIF and AVIF all work.' });
        }
        if (!batch.length) {
            if (overflow > 0) toast({ title: `You already have ${maxPhotos} photos`, description: 'Remove one to add another.' });
            return;
        }

        setProcessing({ done: 0, total: batch.length });
        let added = 0;
        let failed = 0;
        try {
            for (let i = 0; i < batch.length; i++) {
                const raw = batch[i];
                if (countRef.current >= maxPhotos) break;
                try {
                    // The date comes from the original: compression drops the EXIF.
                    const taken = await readPhotoDate(raw);
                    const file = await compressAndNormalizeImage(raw);
                    const preview = URL.createObjectURL(file);
                    const item = {
                        id: nextPhotoId(),
                        preview,
                        file,
                        name: file.name || raw.name,
                        enterDelay: Math.min(i, 6) * 0.05,
                        ...(taken ? { meta: { year: taken.year, month: taken.month, source: taken.source } } : {}),
                    };
                    setPhotos((prev) => (prev.length >= maxPhotos ? prev : [...prev, item]));
                    countRef.current += 1;
                    added += 1;
                } catch (err) {
                    failed += 1;
                    console.warn('Image preparation failed', err);
                    toast({ tone: 'error', title: `Couldn’t prepare “${raw.name}”`, description: err?.message || 'Please try another photo.' });
                }
                setProcessing({ done: i + 1, total: batch.length });
            }
        } finally {
            setProcessing(null);
        }

        if (overflow > 0) {
            toast({ title: `Added ${plural(added, 'photo')}. ${overflow} didn’t fit (${maxPhotos} max).` });
        }
        if (added > 0) haptic('tap');
        return { added, failed };
    }, [maxPhotos, setPhotos, setProcessing]);

    const onDrop = useCallback((accepted, rejections) => {
        handleAddFiles(accepted, rejections?.length || 0);
    }, [handleAddFiles]);

    const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
        onDrop,
        accept: ACCEPT,
        multiple: true,
        noClick: true,
        noKeyboard: true,
        disabled: !!processing || full,
    });

    const removePhoto = (index) => {
        const item = photos[index];
        if (item && typeof item === 'object' && item.preview) {
            try { URL.revokeObjectURL(item.preview); } catch { }
        }
        haptic('tap');
        setPhotos((prev) => prev.filter((_, i) => i !== index));
    };

    const movePhoto = (index, dir) => {
        setPhotos((prev) => {
            const j = index + dir;
            if (j < 0 || j >= prev.length) return prev;
            const next = [...prev];
            [next[index], next[j]] = [next[j], next[index]];
            return next;
        });
    };

    // 2-D drag reorder: the pointer's grid slot decides the new index. Slots
    // come from the grid's own geometry (not from animating tiles), so the
    // order never oscillates while neighbours glide.
    const onDragMove = (photo, info) => {
        const grid = gridRef.current;
        if (!grid) return;
        const rect = grid.getBoundingClientRect();
        const cols = Math.max(1, (window.getComputedStyle(grid).gridTemplateColumns || '').split(' ').filter(Boolean).length);
        const gap = parseFloat(window.getComputedStyle(grid).columnGap) || 0;
        const cell = (rect.width - gap * (cols - 1)) / cols;
        const x = info.point.x - window.scrollX - rect.left;
        const y = info.point.y - window.scrollY - rect.top;
        const col = Math.min(cols - 1, Math.max(0, Math.floor(x / (cell + gap))));
        const row = Math.max(0, Math.floor(y / (cell + gap)));
        setPhotos((prev) => {
            const from = prev.findIndex((p, i) => photoKey(p, i) === photoKey(photo, -1));
            if (from === -1) return prev;
            const to = Math.min(prev.length - 1, row * cols + col);
            if (to === from) return prev;
            const next = [...prev];
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved);
            return next;
        });
    };

    const lockedCount = Math.max(0, photos.length - freeLimit);
    const preparing = processing ? `Preparing photo ${Math.min(processing.done + 1, processing.total)} of ${processing.total}` : '';

    return (
        <div {...getRootProps({ className: cn('relative w-full rounded-card outline-none', isDragActive && 'ring-2 ring-brand-600 ring-offset-4 ring-offset-paper') })}>
            <input {...getInputProps({ 'aria-label': 'Choose photos' })} />

            {photos.length === 0 ? (
                <button
                    type="button"
                    onClick={open}
                    disabled={!!processing}
                    className={cn(
                        'press flex min-h-[176px] w-full flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed px-6 py-8 text-center',
                        isDragActive ? 'border-brand-600 bg-brand-50' : 'border-line-strong bg-surface fine:hover:border-brand-600/50 fine:hover:bg-brand-50/40',
                    )}
                >
                    {processing ? (
                        <FlameSpinner size={32} />
                    ) : (
                        <span aria-hidden="true" className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                            <ImagePlus size={22} strokeWidth={1.75} />
                        </span>
                    )}
                    <span className="text-base font-semibold text-ink">
                        {processing ? preparing : isDragActive ? 'Drop them here' : 'Choose photos'}
                    </span>
                    <span className="text-sm text-muted">Photos up to 25MB, we shrink them for you</span>
                </button>
            ) : (
                <>
                    <ul ref={gridRef} className="relative grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label={`${plural(photos.length, 'photo')} added`}>
                        <AnimatePresence initial={false} mode="popLayout">
                            {photos.map((photo, index) => {
                                const key = photoKey(photo, index);
                                return (
                                    <PhotoTile
                                        key={key}
                                        photo={photo}
                                        index={index}
                                        count={photos.length}
                                        locked={index >= freeLimit}
                                        reduce={reduce}
                                        dragging={draggingId === key}
                                        onRemove={removePhoto}
                                        onMove={movePhoto}
                                        onDragStart={(p) => {
                                            haptic('select');
                                            setDraggingId(photoKey(p, -1));
                                        }}
                                        onDragMove={onDragMove}
                                        onDragEnd={() => setDraggingId(null)}
                                    />
                                );
                            })}
                            {!full ? (
                                <motion.li key="__add" layout={reduce ? false : 'position'} className="list-none">
                                    <button
                                        type="button"
                                        onClick={open}
                                        disabled={!!processing}
                                        className="press flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line-strong bg-surface text-center fine:hover:border-brand-600/50 fine:hover:bg-brand-50/40"
                                    >
                                        {processing ? (
                                            <FlameSpinner size={24} />
                                        ) : (
                                            <ImagePlus size={22} strokeWidth={1.75} aria-hidden="true" className="text-brand-600" />
                                        )}
                                        <span className="text-sm font-semibold text-ink">{processing ? 'Preparing' : 'Add more'}</span>
                                        <span className="text-xs text-muted">{maxPhotos - photos.length} left</span>
                                    </button>
                                </motion.li>
                            ) : null}
                        </AnimatePresence>
                    </ul>
                    <p className="mt-3 flex flex-wrap justify-between gap-x-3 gap-y-1 text-sm text-muted">
                        <span>{photos.length > 1 ? 'Drag a handle to reorder. The first photo is the cover.' : 'The first photo is the cover.'}</span>
                        <span className="tabular-nums">
                            {photos.length} of {maxPhotos}
                            {lockedCount > 0 ? ` · ${lockedCount} with VIP` : ''}
                        </span>
                    </p>
                </>
            )}
            <p className="sr-only" aria-live="polite">{preparing}</p>
        </div>
    );
}

// Memoised: typing a secret gift or toggling Premiere extras on step 3 must
// not re-render up to 12 framer tiles on every keystroke.
export default memo(PhotoUploader);
