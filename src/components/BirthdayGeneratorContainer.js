'use client';

import { Suspense, useCallback, useState, useSyncExternalStore } from 'react';
import { MotionConfig } from 'framer-motion';
import CreateForm, { loadDraft } from '@/components/CreateForm';
import StepStrip from '@/components/create/StepStrip';
import DesktopPreview, { hasVipPicks } from '@/components/create/DesktopPreview';
import PreviewSheet from '@/components/create/PreviewSheet';
import { track } from '@/lib/track';

export const EMPTY_FORM = {
    recipientName: '',
    relationship: '',
    birthdayDate: '',
    age: '',
    senderName: '',
    message: '',
    theme: 'fun',
    music: 'classic',
    photos: [],
    // Premiere inputs, captured free and saved with the card.
    voice: null, // { blob, url, mimeType, durationMs } | null
    revealAtMidnight: false,
    secretGift: '',
};

const DESKTOP_QUERY = '(min-width: 1024px)';
function subscribeDesktop(onChange) {
    const mq = window.matchMedia(DESKTOP_QUERY);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
}
const getDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;

function boot() {
    const draft = loadDraft();
    if (!draft) return { formData: EMPTY_FORM, step: 1, lostPhotos: 0 };
    return {
        formData: { ...EMPTY_FORM, ...draft.fields },
        step: draft.step,
        lostPhotos: draft.photosCount,
    };
}

/**
 * The create flow (default export, no props). Loaded lazily by WP2's
 * CreateIsland. Owns the card being built (formData, including the Premiere
 * voice note, midnight switch and secret gift), the step, and the previews:
 * StepStrip + PreviewSheet below 1024px, the sticky DesktopPreview beside
 * the form from 1024px. The root height matches GeneratorSkeleton.
 */
export default function BirthdayGeneratorContainer() {
    const [initial] = useState(boot);
    const [formData, setFormData] = useState(initial.formData);
    const [nav, setNav] = useState({ step: initial.step, dir: 1 });
    const [previewOpen, setPreviewOpen] = useState(false);
    const [chosenVariant, setChosenVariant] = useState(null);
    // The phone preview only renders where it is shown (no hidden work on phones).
    const desktop = useSyncExternalStore(subscribeDesktop, getDesktop, () => false);

    const goToStep = useCallback((next) => {
        setNav((prev) => (prev.step === next ? prev : { step: next, dir: next > prev.step ? 1 : -1 }));
    }, []);

    // 'With VIP' is the default only when they picked something VIP shows.
    const variant = chosenVariant || (hasVipPicks(formData) ? 'paid' : 'free');

    const openPreview = () => {
        track('create_preview_open');
        setPreviewOpen(true);
    };

    return (
        <MotionConfig reducedMotion="user">
            <div className="min-h-[680px] lg:min-h-[720px]" data-create-flow="">
                <div className="mx-auto w-full max-w-6xl lg:grid lg:grid-cols-12 lg:items-start lg:gap-10 xl:gap-14">
                    <div className="mx-auto w-full max-w-xl lg:col-span-7 lg:max-w-none">
                        {!desktop ? (
                            <StepStrip
                                step={nav.step}
                                name={formData.recipientName}
                                theme={formData.theme}
                                photosCount={(formData.photos || []).length}
                                onPreview={openPreview}
                            />
                        ) : null}
                        <Suspense fallback={<div className="min-h-[620px]" aria-hidden="true" />}>
                            <CreateForm
                                formData={formData}
                                setFormData={setFormData}
                                step={nav.step}
                                direction={nav.dir}
                                goToStep={goToStep}
                                restoredPhotos={initial.lostPhotos}
                            />
                        </Suspense>
                    </div>

                    <div className="hidden lg:col-span-5 lg:block lg:self-stretch">
                        {desktop ? <DesktopPreview data={formData} variant={variant} onVariantChange={setChosenVariant} /> : null}
                    </div>
                </div>

                <PreviewSheet
                    open={previewOpen && !desktop}
                    onClose={() => setPreviewOpen(false)}
                    data={formData}
                    variant={variant}
                    onVariantChange={setChosenVariant}
                />
            </div>
        </MotionConfig>
    );
}
