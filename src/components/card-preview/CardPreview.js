/* eslint-disable @next/next/no-img-element -- previews must render blob: and R2 URLs as-is */
import { Crown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FREE_PHOTO_LIMIT, isFreeLook } from '@/lib/entitlements';
import styles from './CardPreview.module.css';

const SIZE_CLASS = { tile: styles.tile, sm: styles.sm, md: styles.md, phone: styles.phone, lg: styles.lg };
const RIBBON_LABEL = { vip: 'VIP preview', premiere: 'Premiere preview' };
const TILTS = ['-6deg', '3deg', '-2deg', '5deg'];
const ANIMATED_FLAME_SIZES = ['md', 'phone', 'lg'];

function photoUrl(photo) {
    if (!photo) return '';
    if (typeof photo === 'string') return photo;
    return photo.url || photo.src || '';
}

function Gift({ withHint, name, namePart }) {
    return (
        <>
            <div className={styles.head}>
                <p className={styles.kicker}>A surprise for</p>
                <p className={styles.name} data-part={namePart}>{name}</p>
            </div>
            <div className={styles.gift} data-part="gift">
                <span className={styles.giftBody} />
                <span className={styles.lid} data-part="lid" />
                <span className={styles.ribbon} data-part="ribbon">
                    <span className={cn(styles.ribbonHalf, styles.ribbonLeft)} data-ribbon="left" />
                    <span className={cn(styles.ribbonHalf, styles.ribbonRight)} data-ribbon="right" />
                </span>
            </div>
            {withHint ? <p className={styles.hint} data-part="hint">Tap to open</p> : null}
        </>
    );
}

function Letters({ text }) {
    return Array.from(text).map((ch, i) => (
        <span key={`${i}-${ch}`} data-letter="" style={{ '--i': i }}>
            {ch === ' ' ? ' ' : ch}
        </span>
    ));
}

function Cake({ animated }) {
    return (
        <div className={styles.cake} data-part="cake">
            <span className={styles.plate} />
            <span className={cn(styles.tier, styles.tierBottom)}>
                <span className={styles.frost} />
                <span className={styles.drip} />
            </span>
            <span className={cn(styles.tier, styles.tierTop)}>
                <span className={styles.frost} />
                <span className={styles.drip} />
            </span>
            <span className={styles.candles} data-part="candles">
                {[0, 1, 2].map((i) => (
                    <span key={i} className={styles.candle}>
                        <span
                            className={cn(styles.flame, animated && 'animate-flame motion-reduce:animate-none')}
                            style={animated ? { animationDelay: `${i * -0.45}s` } : undefined}
                            data-part="flame"
                        />
                        <span className={styles.smoke} data-part="smoke" />
                    </span>
                ))}
            </span>
        </div>
    );
}

function Photos({ photos, variant, lockedCount }) {
    const list = photos.map(photoUrl).filter(Boolean);
    const free = variant !== 'paid';
    // Paid: up to 4 photos; with more, 3 plus a gold '+N' tile (no lock, no
    // plan label: they are all included).
    const paidMore = !free && list.length > 4;
    const shown = free ? list.slice(0, FREE_PHOTO_LIMIT) : list.slice(0, paidMore ? 3 : 4);
    const extra = free ? Math.max(Number(lockedCount) || 0, list.length - FREE_PHOTO_LIMIT, 0) : 0;
    const more = paidMore ? list.length - 3 : 0;
    if (!shown.length && !extra) return null;
    return (
        <div className={styles.photos} data-part="photos">
            {shown.map((src, i) => (
                <div key={`${i}-${src}`} className={styles.polaroid} style={{ '--tilt': TILTS[i % TILTS.length] }} data-part="polaroid">
                    <img src={src} alt="" loading="lazy" decoding="async" draggable={false} />
                </div>
            ))}
            {extra > 0 ? (
                <div className={styles.polaroid} style={{ '--tilt': TILTS[shown.length % TILTS.length] }} data-part="polaroid" data-locked="">
                    <span className={styles.lockTile}>
                        <span className={styles.lockCount}>+{extra}</span>
                        <span className={styles.lockLabel}>VIP</span>
                    </span>
                </div>
            ) : null}
            {more > 0 ? (
                <div className={styles.polaroid} style={{ '--tilt': TILTS[shown.length % TILTS.length] }} data-part="polaroid" data-more="">
                    <span className={styles.lockTile}>
                        <span className={styles.lockCount}>+{more}</span>
                    </span>
                </div>
            ) : null}
        </div>
    );
}

/**
 * CardPreview({ theme = 'fun', name = 'Ananya', sender = '', message = '', age = null, photos = [],
 *               heading = 'Happy Birthday', occasion = null,
 *               variant = 'free'|'paid', mode = 'full'|'gift'|'reveal'|'cake',
 *               size = 'thumb'|'tile'|'sm'|'md'|'phone'|'lg', ribbon = null|'vip'|'premiere',
 *               crown = false, lockedCount = 0, scene, overlay, ariaHidden = true, className })
 *
 * Hook-free and server-compatible: every preview on the site is this
 * component, never a screenshot. The free variant shows what really goes
 * live (VIP looks fall back to 'fun', 3 photos plus a gold "+N VIP" tile).
 * `heading` replaces "Happy Birthday" ("Merry Christmas", "Happy Diwali");
 * `occasion` (an occasion id, null for a birthday) keeps a festival's own look
 * free in the free variant (isFreeLook), the same rule the real card follows.
 *
 * Choreography hooks: the wrapper carries data-theme/variant/mode/scene/size,
 * and parts carry data-part (frame, gift, lid, ribbon, hint, title, name,
 * message, cake, candles, flame, smoke, photos, polaroid, sender, vip-ribbon,
 * overlay). When `scene` is set, every layer renders (the gift layer
 * data-layer="gift" sits above data-layer="content") and the name is split
 * into [data-letter] spans with --i, so a stage can animate between scenes.
 * No headings, plain lazy <img>, aria-hidden by default.
 */
export default function CardPreview({
    theme = 'fun',
    name = 'Ananya',
    sender = '',
    message = '',
    age = null,
    photos = [],
    heading = 'Happy Birthday',
    occasion = null,
    variant = 'free',
    mode = 'full',
    size = 'md',
    ribbon = null,
    crown = false,
    lockedCount = 0,
    scene,
    overlay,
    ariaHidden = true,
    className,
}) {
    const displayTheme = variant === 'free' && !isFreeLook(theme, occasion) ? 'fun' : (theme || 'fun');
    const displayName = (typeof name === 'string' ? name.trim() : '') || 'Ananya';
    const staged = scene !== undefined && scene !== null;
    const rootData = {
        'data-theme': displayTheme,
        'data-variant': variant === 'paid' ? 'paid' : 'free',
        'data-mode': mode,
        'data-size': size,
        'data-scene': staged ? scene : undefined,
        'data-occasion': occasion || undefined,
        'aria-hidden': ariaHidden ? true : undefined,
    };

    if (size === 'thumb') {
        return (
            <span {...rootData} className={cn(styles.thumb, className)}>
                {Array.from(displayName)[0]?.toUpperCase() || 'A'}
            </span>
        );
    }

    const big = size === 'md' || size === 'phone' || size === 'lg';
    const showMessage = !!message && (big || size === 'sm');
    const showPhotos = big && Array.isArray(photos) && (photos.length > 0 || (variant !== 'paid' && lockedCount > 0));
    const showSender = !!sender && big;
    const animatedFlames = ANIMATED_FLAME_SIZES.includes(size);
    const contentMode = staged ? 'full' : mode;
    const showGiftLayer = staged || mode === 'gift';
    const showContent = staged || mode !== 'gift';

    const header = (
        <div className={styles.head}>
            {crown ? <Crown className={styles.crown} strokeWidth={1.75} aria-hidden="true" /> : null}
            <p className={styles.title} data-part="title">{heading || 'Happy Birthday'}</p>
            <p className={styles.name} data-part="name">{staged ? <Letters text={displayName} /> : displayName}</p>
            {age && (size === 'phone' || size === 'lg') ? <p className={styles.age}>Turning {age}</p> : null}
        </div>
    );

    return (
        <div {...rootData} className={cn(styles.root, SIZE_CLASS[size] || styles.md, overlay && styles.withOverlay, className)}>
            <div className={styles.frame} data-part="frame">
                {showContent ? (
                    <div className={cn(styles.layer, contentMode === 'full' && styles.layerFull)} data-layer="content">
                        {header}
                        {contentMode === 'reveal' || contentMode === 'full'
                            ? showMessage ? <p className={styles.message} data-part="message">{message}</p> : null
                            : null}
                        {contentMode === 'cake' || contentMode === 'full' ? <Cake animated={animatedFlames} /> : null}
                        {contentMode === 'full' && showPhotos ? (
                            <Photos photos={photos} variant={variant} lockedCount={lockedCount} />
                        ) : null}
                        {(contentMode === 'reveal' || contentMode === 'full') && showSender ? (
                            <p className={styles.sender} data-part="sender">With love, {sender}</p>
                        ) : null}
                    </div>
                ) : null}

                {showGiftLayer ? (
                    <div className={cn(styles.layer, styles.giftLayer)} data-layer="gift">
                        <Gift withHint={size !== 'tile'} name={displayName} namePart={staged ? 'gift-name' : 'name'} />
                    </div>
                ) : null}

                {ribbon && RIBBON_LABEL[ribbon] ? (
                    <p className={styles.vipRibbon} data-part="vip-ribbon">{RIBBON_LABEL[ribbon]}</p>
                ) : null}

                {overlay ? <div className={styles.overlay} data-part="overlay">{overlay}</div> : null}
            </div>
        </div>
    );
}

export { CardPreview };
