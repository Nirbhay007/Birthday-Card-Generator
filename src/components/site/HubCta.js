import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import CardPreview from '@/components/card-preview/CardPreview';
import { PrefillLink } from '@/app/wishes/[slug]/WishCard';
import TrackedLink from './TrackedLink';

/*
 * Hub chrome shared by /wishes*, /ages* and /anniversary:
 *   - Ribbon   the 2px vermilion line motif (DESIGN.md §1) that draws once under a hub headline
 *   - HubCta   (default) the velvet "turn these words into a surprise" panel
 *
 * Both are server components. The only client pieces are PrefillLink (writes
 * { relationship, source: 'hub' } for the generator before navigating) and
 * TrackedLink; both fire `cta_click` with a label.
 */

const RIBBON_CSS = `
.bg-hub-ribbon{transform-origin:left center}
@keyframes bg-hub-ribbon-draw{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@media (prefers-reduced-motion:no-preference){.bg-hub-ribbon[data-draw]{animation:bg-hub-ribbon-draw 900ms var(--ease-out) 180ms both}}
`;

/** Ribbon({ className, draw = true, tone = 'brand'|'gold' }): decorative, aria-hidden. */
export function Ribbon({ className, draw = true, tone = 'brand' }) {
    return (
        <>
            <style href="bg-hub-ribbon" precedence="default">{RIBBON_CSS}</style>
            <span
                aria-hidden="true"
                data-draw={draw ? '' : undefined}
                className={cn(
                    'bg-hub-ribbon block h-[2px] rounded-full',
                    tone === 'gold' ? 'bg-gold-400' : 'bg-brand-600',
                    className,
                )}
            />
        </>
    );
}

const BTN = 'press inline-flex min-h-[56px] items-center justify-center gap-2 whitespace-nowrap rounded-full px-7 text-base font-semibold leading-none';

/**
 * HubCta({ relationship, previewName, theme = 'fun', title, sub, id = 'hub-cta', className })
 *
 * Velvet panel that replaces the old purple CTA panels.
 * Primary 'Create a free card' → /#create (writePrefill({ relationship, source: 'hub' })).
 * Secondary 'See plans' → /#pricing.
 * The preview is a real CardPreview of a FREE card (what actually goes live).
 */
export default function HubCta({
    relationship,
    previewName,
    theme = 'fun',
    title = 'Turn these words into a birthday surprise',
    sub = 'A gift box they tap open, your words inside, and candles they blow out for real. Free, in about a minute.',
    id = 'hub-cta',
    className,
}) {
    const prefill = { source: 'hub' };
    if (relationship) prefill.relationship = relationship;
    const name = previewName || 'Ananya';

    return (
        <section
            aria-labelledby={`${id}-title`}
            className={cn('room-velvet relative isolate overflow-hidden rounded-[28px] text-velvet-ink sm:rounded-sheet', className)}
        >
            <div className="grid items-center gap-8 px-6 py-10 sm:px-10 sm:py-14 md:grid-cols-12 lg:px-14">
                <div className="md:col-span-7">
                    <h2 id={`${id}-title`} className="font-display text-[clamp(1.875rem,1.3rem+2.2vw,2.875rem)] font-extrabold leading-[1.04] tracking-[-0.03em] text-balance">
                        {title}
                    </h2>
                    <Ribbon className="mt-5 w-14" draw={false} />
                    <p className="mt-5 max-w-md text-body-l text-velvet-muted text-pretty">{sub}</p>
                    <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                        <PrefillLink
                            href="/#create"
                            prefill={prefill}
                            trackEvent="cta_click"
                            trackLabel="hub_create"
                            className={cn(BTN, 'bg-velvet-ink text-ink hover:bg-white')}
                        >
                            Create a free card
                            <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                        </PrefillLink>
                        <TrackedLink
                            href="/#pricing"
                            event="cta_click"
                            eventData={{ label: 'hub_plans' }}
                            className={cn(BTN, 'border border-velvet-ink/40 text-velvet-ink hover:bg-velvet-ink/10')}
                        >
                            See plans
                        </TrackedLink>
                    </div>
                    <p className="mt-5 text-sm text-velvet-muted">No signup · A WhatsApp-ready link · Upgrade only if you want to</p>
                </div>

                <div aria-hidden="true" className="relative order-first flex justify-center py-2 md:order-last md:col-span-5 md:py-6">
                    <span
                        className="pointer-events-none absolute left-1/2 top-1/2 h-[120%] w-[120%] -translate-x-1/2 -translate-y-1/2"
                        style={{ background: 'radial-gradient(closest-side, rgba(255,178,62,0.16), transparent 72%)' }}
                    />
                    <div className="relative flex items-end">
                        <CardPreview
                            theme={theme}
                            variant="free"
                            mode="gift"
                            size="tile"
                            name={name}
                            className="relative z-0 -mr-8 translate-y-3 rotate-[-7deg] opacity-90 shadow-lift md:-mr-10"
                        />
                        <div className="relative z-10 rotate-[4deg] shadow-lift">
                            <div className="md:hidden">
                                <CardPreview theme={theme} variant="free" mode="cake" size="tile" name={name} />
                            </div>
                            <div className="hidden md:block">
                                <CardPreview theme={theme} variant="free" mode="cake" size="sm" name={name} />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

export { HubCta };
