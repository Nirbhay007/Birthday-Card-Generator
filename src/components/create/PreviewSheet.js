'use client';

import Sheet from '@/components/ui/Sheet';
import { PreviewPanel } from './DesktopPreview';

/**
 * PreviewSheet({ open, onClose, data, variant, onVariantChange })
 * Phones: the StepStrip's 'Preview' opens their card, live, in a bottom sheet
 * with the same 'Free today' / 'With VIP' toggle as the desktop preview.
 */
export default function PreviewSheet({ open, onClose, data, variant, onVariantChange }) {
    const name = (data?.recipientName || '').trim();
    return (
        <Sheet open={open} onClose={onClose} labelledBy="create-preview-title" size="md" closeLabel="Close preview">
            <div className="pb-2">
                <h2 id="create-preview-title" className="pr-12 font-display text-display-m text-ink">
                    {name ? `${name}’s card` : 'Your card'}
                </h2>
                <p className="mt-1 text-sm text-muted">Updates as you type. This is the real thing.</p>
                <PreviewPanel
                    data={data}
                    variant={variant}
                    onVariantChange={onVariantChange}
                    size="phone"
                    className="mt-5"
                    previewClassName="[zoom:0.86] [@media(max-height:760px)]:[zoom:0.74]"
                />
            </div>
        </Sheet>
    );
}

export { PreviewSheet };
