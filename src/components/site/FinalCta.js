import { ArrowRight } from 'lucide-react';
import TrackedCta from './TrackedCta';
import TrackedLink from './TrackedLink';
import { cn } from '@/lib/utils';
import InViewMark from './InViewMark';
import styles from '@/app/page.module.css';

// The Ribbon (DESIGN.md §1) ties into a bow: two lines run in, two loops,
// two tails. Each path is normalised (pathLength=1) so one dash draws it.
const BOW = [
    'M4 46 H104',
    'M236 46 H136',
    'M120 46 C 104 18, 66 20, 74 42 C 80 58, 106 54, 120 46',
    'M120 46 C 136 18, 174 20, 166 42 C 160 58, 134 54, 120 46',
    'M117 49 C 110 60, 102 70, 92 82',
    'M123 49 C 130 60, 138 70, 148 82',
];

/**
 * Final CTA (velvet room). Server-rendered; the bow stroke-draws once over
 * 900ms when it comes into view (static under reduced motion).
 */
export default function FinalCta() {
    return (
        <section aria-labelledby="final-cta-title" data-sticky-zone="hide" className="room-velvet text-velvet-ink">
            <InViewMark threshold={0.35} className="mx-auto flex max-w-3xl flex-col items-center px-4 py-20 text-center sm:px-6 lg:py-28">
                <svg
                    className={cn(styles.bow, 'h-auto w-[200px] sm:w-[240px]')}
                    viewBox="0 0 240 88"
                    aria-hidden="true"
                    focusable="false"
                >
                    {BOW.map((d, i) => (
                        <path key={d} d={d} pathLength="1" style={{ '--i': i < 2 ? 0 : i - 1 }} />
                    ))}
                </svg>
                <h2 id="final-cta-title" className="mt-8 font-display text-display-l text-balance">
                    Their birthday is coming. Make it unforgettable.
                </h2>
                <p className="mt-4 max-w-md text-body-l text-velvet-muted text-pretty">
                    Free to make, ready in thirty seconds, made to be opened on WhatsApp.
                </p>
                <div className="mt-9 flex w-full flex-col items-center gap-3 sm:w-auto sm:flex-row sm:gap-4">
                    <TrackedCta label="final_create" href="#create" variant="velvet" size="lg" className="w-full sm:w-auto" trailing={<ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />}>
                        Create a free card
                    </TrackedCta>
                    <TrackedLink
                        plain
                        href="#pricing"
                        event="cta_click"
                        eventData={{ label: 'final_plans' }}
                        className="inline-flex min-h-[48px] items-center px-4 text-[15px] font-semibold text-velvet-ink underline decoration-velvet-muted/60 decoration-1 underline-offset-4 transition-colors hover:decoration-velvet-ink"
                    >
                        See plans
                    </TrackedLink>
                </div>
            </InViewMark>
        </section>
    );
}

export { FinalCta };
