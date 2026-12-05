'use client';

import '@/components/card/card-experience.css';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Check, RotateCcw, X } from 'lucide-react';
import { useBackToClose } from '@/hooks/useBackToClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useScrollLock } from '@/hooks/useScrollLock';
import { getEdition } from '@/lib/editions/catalog';
import { EditionEffects, EditionGate, EditionHero } from '@/components/editions/EditionHost';

const noopSubscribe = () => () => { };

/** A form photo ({ preview, url } or a URL string) → { url } for the opening, or null. */
function photoOf(item) {
    const url = typeof item === 'string' ? item : item?.preview || item?.url;
    return typeof url === 'string' && url ? { url } : null;
}

/** The client page an opening draws from, built from the unsaved form. */
function pageFrom(form, edition) {
    const age = Number.parseInt(form.age, 10);
    return {
        recipientName: (form.recipientName || '').trim() || 'Friend',
        senderName: (form.senderName || '').trim(),
        message: form.message || '',
        age: Number.isFinite(age) && age > 0 ? age : null,
        birthdayDate: form.birthdayDate || '',
        theme: form.theme,
        edition,
        places: edition === 'plane' ? { from: form.fromPlace || null, to: form.toPlace || null } : null,
    };
}

function PreviewLayer({ edition, form, selected, onUse, onClose }) {
    const [stage, setStage] = useState('gate');
    const [run, setRun] = useState(0);
    const rootRef = useRef(null);
    const closeRef = useRef(null);
    const headingRef = useRef(null);
    const opening = getEdition(edition) || getEdition('classic');
    const page = useMemo(() => pageFrom(form, edition), [form, edition]);
    const photos = useMemo(() => (form.photos || []).map(photoOf).filter(Boolean), [form.photos]);
    const latest = useRef(onClose);
    useEffect(() => {
        latest.current = onClose;
    });

    useScrollLock(true);
    useFocusTrap(rootRef, true, { initialFocusRef: closeRef, returnFocus: true });
    useBackToClose(true, () => latest.current?.(), 'opening-preview');

    useEffect(() => {
        const onKeyDown = (event) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            event.preventDefault();
            latest.current?.();
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, []);

    // As on the real card, focus lands on the heading once the message begins.
    useEffect(() => {
        if (stage !== 'open') return;
        try { headingRef.current?.focus({ preventScroll: true }); } catch { }
    }, [stage]);

    const replay = () => {
        setStage('gate');
        setRun((n) => n + 1);
    };
    const message = (form.message || '').trim();
    const differs = selected !== edition;

    return (
        <div
            ref={rootRef}
            role="dialog"
            aria-modal="true"
            aria-label={`Preview of the ${opening.name} opening`}
            tabIndex={-1}
            className="fixed inset-0 z-[75] overflow-y-auto overscroll-contain outline-none"
        >
            <div className="bgc-main" data-theme={form.theme}>
                <button
                    ref={closeRef}
                    type="button"
                    onClick={onClose}
                    aria-label="Close preview"
                    className="bgc-btn bgc-btn-ghost fixed right-3 top-[max(12px,env(safe-area-inset-top))] z-[20] h-11 w-11 min-w-[44px] p-0"
                >
                    <X size={20} strokeWidth={1.75} aria-hidden="true" />
                </button>
                <p className="bgc-chip fixed left-3 top-[max(12px,env(safe-area-inset-top))] z-[20] m-0 inline-flex min-h-[44px] items-center rounded-full px-4 text-sm font-semibold">
                    Preview · {opening.name}
                </p>

                {stage === 'gate' ? (
                    <EditionGate
                        key={run}
                        page={page}
                        photos={photos}
                        edition={edition}
                        onOpened={() => setStage('open')}
                    />
                ) : (
                    <section
                        aria-label={`The ${opening.name} opening, played`}
                        className="relative z-10 mx-auto flex min-h-[100dvh] w-full max-w-xl flex-col items-center justify-center gap-5 px-6 pb-12 pt-20 text-center"
                    >
                        <EditionEffects page={page} photos={photos} edition={edition} />
                        <h2
                            ref={headingRef}
                            tabIndex={-1}
                            className="bgc-heading m-0 text-[2rem] font-bold leading-tight outline-none sm:text-[2.5rem]"
                        >
                            Happy Birthday
                        </h2>
                        <p className="bgc-heading m-0 text-[1.75rem] font-bold leading-tight">{page.recipientName}</p>
                        <EditionHero page={page} photos={photos} edition={edition} />
                        <div className="bgc-panel w-full rounded-[28px] px-5 py-5 text-left sm:px-8">
                            <p className="m-0 line-clamp-6 whitespace-pre-wrap text-[17px] leading-relaxed">
                                {message || 'Your message appears here.'}
                            </p>
                        </div>
                        {page.senderName ? <p className="bgc-heading m-0 text-lg">With all my love, {page.senderName}</p> : null}
                        <p className="bgc-muted m-0 text-sm">This is only the opening. Your photos and music play after it.</p>
                        <div className="flex flex-wrap items-center justify-center gap-2">
                            <button type="button" onClick={replay} className="bgc-btn bgc-btn-ghost px-5">
                                <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />
                                Play again
                            </button>
                            {differs ? (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onUse?.(edition);
                                        onClose?.();
                                    }}
                                    className="bgc-btn bgc-btn-accent px-5"
                                >
                                    <Check size={16} strokeWidth={2} aria-hidden="true" />
                                    Use {opening.name}
                                </button>
                            ) : null}
                            <button type="button" onClick={onClose} className={`bgc-btn px-5 ${differs ? 'bgc-btn-ghost' : 'bgc-btn-accent'}`}>
                                Back to editing
                            </button>
                        </div>
                    </section>
                )}
            </div>
        </div>
    );
}

/**
 * OpeningPreview({ open, edition, form, selected, onUse, onClose })
 *
 * "Play it" in the create flow: the opening plays full screen on the unsaved
 * form (name, look, message, the local photos, the two cities), then lands on
 * its hero frame with Play again. It is load-on-demand (next/dynamic from
 * CreateForm): the engine, card styles and the opening's own chunk arrive only
 * when someone taps Play. `selected` is the form's current pick: a different
 * opening offers 'Use {name}' (onUse(edition)). The phone's back gesture and
 * Escape close it; focus returns to the Play button.
 */
export default function OpeningPreview({ open, edition = 'classic', form, selected, onUse, onClose }) {
    const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
    if (!mounted || !open) return null;
    return createPortal(
        <PreviewLayer key={edition} edition={edition} form={form || {}} selected={selected} onUse={onUse} onClose={onClose} />,
        document.body,
    );
}

export { OpeningPreview };
