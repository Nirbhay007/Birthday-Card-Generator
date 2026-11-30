import Link from 'next/link';
import { cn } from '@/lib/utils';
import FlameSpinner from './FlameSpinner';

const VARIANTS = {
    // The only action colour on paper.
    primary: 'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-700 fine:hover:shadow-glow-flame',
    secondary: 'bg-surface text-ink border border-line-strong hover:bg-paper-2',
    ghost: 'bg-transparent text-ink hover:bg-ink/5',
    // Gold = paid meaning only: buy / unlock actions.
    vip: 'bg-gold-400 text-ink hover:bg-gold-300',
    // Every non-purchase action on velvet.
    velvet: 'bg-transparent text-velvet-ink border border-velvet-ink/50 hover:bg-velvet-ink/10',
    // WhatsApp share / reply only, always with ink text.
    whatsapp: 'bg-whatsapp text-ink hover:bg-[#1FBF5B]',
};

const SIZES = {
    md: 'min-h-[44px] h-11 px-5 text-[15px]',
    lg: 'min-h-[56px] h-14 px-7 text-base',
};

const SPINNER_TONE = {
    primary: 'velvet',
    secondary: 'brand',
    ghost: 'brand',
    vip: 'ink',
    velvet: 'gold',
    whatsapp: 'ink',
};

/**
 * Button({ as = 'button'|'a'|'link', href, variant = 'primary', size = 'md',
 *          loading = false, fullWidth = false, leading, trailing, className, children, ...rest })
 *
 * Hook-free and server-compatible. `as="link"` renders next/link.
 * Sizes: md 44px, lg 56px. Includes `.press` feedback.
 * While `loading` it keeps its width (the label stays in the layout and in
 * the accessible name, only visually hidden), shows FlameSpinner and sets
 * aria-busy; a <button> is also disabled so a payment can't be fired twice.
 */
export default function Button({
    as = 'button',
    href,
    variant = 'primary',
    size = 'md',
    loading = false,
    fullWidth = false,
    leading,
    trailing,
    className,
    children,
    ...rest
}) {
    const classes = cn(
        'press relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold leading-none tracking-[-0.005em]',
        // A loading button is disabled for clicks but must not look disabled.
        !loading && 'disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
        VARIANTS[variant] || VARIANTS.primary,
        SIZES[size] || SIZES.md,
        fullWidth && 'w-full',
        loading && 'cursor-progress',
        className,
    );

    const content = (
        <>
            <span className={cn('inline-flex items-center justify-center gap-2', loading && 'opacity-0')}>
                {leading}
                {children != null && children !== false ? <span>{children}</span> : null}
                {trailing}
            </span>
            {loading ? (
                <span className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
                    <FlameSpinner size={size === 'lg' ? 24 : 20} tone={SPINNER_TONE[variant] || 'brand'} />
                </span>
            ) : null}
        </>
    );

    const busy = loading ? { 'aria-busy': true } : {};

    if (as === 'link' || as === 'a') {
        const { disabled, ...linkRest } = rest;
        const inert = loading || disabled;
        const linkProps = {
            ...linkRest,
            ...busy,
            className: cn(classes, inert && 'pointer-events-none'),
            ...(inert ? { 'aria-disabled': true, tabIndex: -1 } : {}),
        };
        if (as === 'link') {
            return (
                <Link href={href || '#'} {...linkProps}>
                    {content}
                </Link>
            );
        }
        return (
            <a href={href} {...linkProps}>
                {content}
            </a>
        );
    }

    const { type = 'button', disabled, ...buttonRest } = rest;
    return (
        <button type={type} disabled={disabled || loading} {...buttonRest} {...busy} className={classes}>
            {content}
        </button>
    );
}

export { Button };
