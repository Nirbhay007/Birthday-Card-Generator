import { cn } from '@/lib/utils';

/*
 * VelvetHero: a candlelit "room" that sits at the top of a porcelain page
 * (DESIGN.md §3: velvet rooms are components with their own background, never
 * a theme flip). The glow is a static radial: rose-tinted candlelight over the
 * velvet base and the 4% grain from .room-velvet. Nothing here animates.
 */

const GLOWS = {
    // Rose candle glow for love / anniversary rooms.
    rose: 'radial-gradient(70% 55% at 50% -5%, rgba(244, 114, 133, 0.20), transparent 70%), radial-gradient(38% 32% at 82% 18%, rgba(255, 178, 62, 0.10), transparent 72%)',
    // Plain candle glow (same as the default .room-velvet radial, a touch wider).
    candle: 'radial-gradient(70% 55% at 50% -5%, rgba(255, 178, 62, 0.13), transparent 70%)',
};

/**
 * VelvetHero({ eyebrow, title, lede, actions, footnote, aside, glow = 'rose',
 *              breadcrumbs, headingId, className, children })
 *
 * Server component. `title` is rendered inside the page's single <h1>.
 * `aside` is an optional illustration column (decorative: mark it aria-hidden).
 * `breadcrumbs` is a slot (e.g. <Breadcrumbs tone="velvet" />).
 */
export default function VelvetHero({
    eyebrow,
    title,
    lede,
    actions,
    footnote,
    aside,
    glow = 'rose',
    breadcrumbs,
    headingId,
    className,
    children,
}) {
    return (
        <div className={cn('px-2 pt-2 sm:px-4 sm:pt-4', className)}>
            <section
                aria-labelledby={headingId}
                className="room-velvet relative isolate mx-auto max-w-[1240px] overflow-hidden rounded-[28px] text-velvet-ink sm:rounded-sheet"
            >
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 -z-10"
                    style={{ backgroundImage: GLOWS[glow] || GLOWS.rose }}
                />
                <div className="mx-auto max-w-6xl px-5 pb-12 pt-3 sm:px-8 sm:pb-16 lg:px-12 lg:pb-20">
                    {breadcrumbs ? <div className="mb-4 sm:mb-8">{breadcrumbs}</div> : <div className="h-6 sm:h-10" />}
                    <div className={cn('grid items-center gap-10', aside && 'lg:grid-cols-12 lg:gap-12')}>
                        <div className={cn(aside && 'lg:col-span-7')}>
                            {eyebrow ? <p className="eyebrow-velvet mb-4">{eyebrow}</p> : null}
                            <h1
                                id={headingId}
                                className="font-display text-display-l text-velvet-ink text-balance lg:text-[clamp(2.5rem,1.4rem+3vw,4rem)] lg:leading-[1]"
                            >
                                {title}
                            </h1>
                            {lede ? (
                                <p className="mt-5 max-w-xl text-body-l text-velvet-muted text-pretty">{lede}</p>
                            ) : null}
                            {actions ? <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">{actions}</div> : null}
                            {footnote ? <div className="mt-4 text-sm text-velvet-muted">{footnote}</div> : null}
                            {children}
                        </div>
                        {aside ? <div className="lg:col-span-5">{aside}</div> : null}
                    </div>
                </div>
            </section>
        </div>
    );
}

export { VelvetHero };
