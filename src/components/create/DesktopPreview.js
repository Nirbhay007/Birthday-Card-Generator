'use client';

import { cn } from '@/lib/utils';
import { FREE_PHOTO_LIMIT } from '@/lib/entitlements';
import { getTrackName } from '@/lib/music';
import { COUNTS } from '@/lib/pricing';
import CardPreview from '@/components/card-preview/CardPreview';
import Segmented from '@/components/ui/Segmented';
import { Price } from '@/components/ui/Price';
import { freeThemeFor, isVipTheme, themeName } from './ThemeCarousel';
import { isVipTrack } from './MusicRail';

export const PREVIEW_OPTIONS = [
    { value: 'free', label: 'Free today' },
    { value: 'paid', label: 'With VIP' },
];

export function photoSrc(photo) {
    if (!photo) return '';
    return typeof photo === 'string' ? photo : photo.preview || photo.url || '';
}

/** True when the card has anything that only VIP switches on. */
export function hasVipPicks({ theme, music, photos }) {
    return isVipTheme(theme) || isVipTrack(music) || (photos?.length || 0) > FREE_PHOTO_LIMIT;
}

function joinList(items) {
    if (items.length <= 1) return items[0] || '';
    return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * The honest one-liner under every preview: what goes live free today and
 * what switches on with VIP. Never claims more than the card will do.
 */
export function HonestSummary({ data, variant, className }) {
    const { theme, music, photos = [], recipientName } = data;
    const name = (recipientName || '').trim() || 'they';
    const count = photos.length;
    const locked = Math.max(0, count - FREE_PHOTO_LIMIT);
    const vipLook = isVipTheme(theme);
    const vipSong = isVipTrack(music);
    const vipBits = [
        vipLook ? themeName(theme) : null,
        vipSong ? getTrackName(music) : null,
        locked > 0 ? `${locked} more photo${locked === 1 ? '' : 's'}` : null,
    ].filter(Boolean);

    let body;
    if (variant === 'paid') {
        body = vipBits.length ? (
            <>
                With VIP: {joinList([vipLook ? themeName(theme) : null, vipSong ? getTrackName(music) : null, count > 0 ? `all ${count} photo${count === 1 ? '' : 's'}` : null].filter(Boolean))}.
                {' '}Unlock right after you create, <Price tier="card_vip" /> one-time.
            </>
        ) : (
            <>VIP adds {COUNTS.vipLooks} more looks, {COUNTS.extraSongs} more songs and up to {COUNTS.maxPhotos} photos. <Price tier="card_vip" /> one-time, after you create.</>
        );
    } else if (vipBits.length) {
        const freeBits = [themeName(freeThemeFor(theme))];
        if (vipSong) freeBits.push('Classic');
        if (count > 0) freeBits.push(`${Math.min(count, FREE_PHOTO_LIMIT)} photo${Math.min(count, FREE_PHOTO_LIMIT) === 1 ? '' : 's'}`);
        body = (
            <>
                Free today: {joinList(freeBits)}. {joinList(vipBits)} switch{vipBits.length === 1 && !/photos$/.test(vipBits[0]) ? 'es' : ''} on with VIP (<Price tier="card_vip" />).
            </>
        );
    } else {
        body = <>This is exactly what {name} will see. Free, no signup.</>;
    }

    return <p className={cn('text-sm leading-relaxed text-muted [text-wrap:pretty]', className)}>{body}</p>;
}

/**
 * PreviewPanel({ data, variant, onVariantChange, size = 'phone', className })
 * Shared by DesktopPreview (lg+) and PreviewSheet (phones): the version
 * toggle, a real CardPreview of their card and the honest summary line.
 */
export function PreviewPanel({ data, variant, onVariantChange, size = 'phone', className, previewClassName }) {
    const photos = (data.photos || []).map(photoSrc).filter(Boolean);
    const paid = variant === 'paid';
    const showRibbon = paid && hasVipPicks(data);
    return (
        <div className={cn('flex w-full flex-col items-center gap-4', className)}>
            <Segmented
                options={PREVIEW_OPTIONS}
                value={variant}
                onChange={onVariantChange}
                ariaLabel="Preview version"
                className="w-full max-w-[300px]"
            />
            <div className={previewClassName}>
                <CardPreview
                    theme={data.theme}
                    name={(data.recipientName || '').trim() || 'Their name'}
                    sender={(data.senderName || '').trim()}
                    message={(data.message || '').trim() || 'Your words will appear here.'}
                    age={data.age || null}
                    photos={photos}
                    variant={paid ? 'paid' : 'free'}
                    mode="full"
                    size={size}
                    ribbon={showRibbon ? 'vip' : null}
                    crown={paid}
                    lockedCount={paid ? 0 : Math.max(0, photos.length - FREE_PHOTO_LIMIT)}
                />
            </div>
            <HonestSummary data={data} variant={variant} className="max-w-[320px] text-center" />
        </div>
    );
}

/**
 * DesktopPreview({ data, variant, onVariantChange }) — lg and up: a sticky
 * phone-size live preview of their card beside the form. Replaces the old
 * LivePreview and its Instant Cinema tab.
 */
export default function DesktopPreview({ data, variant, onVariantChange }) {
    return (
        <aside aria-label="Live preview of your card" className="sticky top-24">
            <PreviewPanel
                data={data}
                variant={variant}
                onVariantChange={onVariantChange}
                size="phone"
                previewClassName="[@media(max-height:880px)]:[zoom:0.84] [@media(max-height:760px)]:[zoom:0.72]"
            />
        </aside>
    );
}

export { DesktopPreview };
