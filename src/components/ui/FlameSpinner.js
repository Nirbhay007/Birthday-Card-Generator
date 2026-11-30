import { cn } from '@/lib/utils';

const TONES = {
    brand: 'text-brand-600',
    gold: 'text-gold-400',
    ink: 'text-ink',
    velvet: 'text-velvet-ink',
};

/**
 * FlameSpinner({ size = 16, tone = 'brand'|'gold'|'ink'|'velvet', label })
 *
 * The loading indicator: a small candle flame inside a turning hairline arc.
 * Hook-free and server-compatible. role="status" (with the label as its
 * accessible name) only when `label` is given; otherwise decorative.
 * Under reduced motion both the arc and the flame hold still.
 */
export default function FlameSpinner({ size = 16, tone = 'brand', label, className }) {
    const a11y = label
        ? { role: 'status', 'aria-label': label }
        : { 'aria-hidden': true };

    return (
        <span
            {...a11y}
            className={cn('inline-flex shrink-0 items-center justify-center align-middle', TONES[tone] || TONES.brand, className)}
            style={{ width: size, height: size }}
        >
            <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
                <circle cx="12" cy="12" r="10.25" stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.75" />
                <g className="animate-spin motion-reduce:animate-none" style={{ transformBox: 'view-box', transformOrigin: '50% 50%' }}>
                    <path d="M12 1.75A10.25 10.25 0 0 1 22.25 12" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
                </g>
                <path
                    className="animate-flame motion-reduce:animate-none"
                    style={{ transformBox: 'fill-box', transformOrigin: '50% 92%' }}
                    fill="currentColor"
                    d="M12 6.2c1.95 2.2 3.7 4.05 3.7 6.55a3.7 3.7 0 0 1-7.4 0c0-1.75.95-2.95 2-4.05.2 1 .7 1.65 1.35 1.95.15-1.55.25-2.95.35-4.45z"
                />
            </svg>
        </span>
    );
}

export { FlameSpinner };
