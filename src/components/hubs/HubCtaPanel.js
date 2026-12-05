import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import CardPreview from '@/components/card-preview/CardPreview';
import { Ribbon } from '@/components/site/HubCta';
import { PrefillLink } from '@/app/wishes/[slug]/WishCard';

const BTN = 'press inline-flex min-h-[56px] items-center justify-center gap-2 whitespace-nowrap rounded-full px-7 text-base font-semibold leading-none';

/**
 * HubCtaPanel({ title, sub, foot, cta: { label, prefill, trackLabel }, preview, note, id, className })
 *
 * The velvet "turn these words into a card" panel with its text and button in
 * the page's language (HubCta, used by the English wish hubs, is English only).
 * preview: { name, theme, occasion, heading } for the two real card previews
 * (a free look: CardPreview falls back to 'fun' where the look is paid).
 * note: an optional line under the button (Hindi and Hinglish: the card maker
 * is in English). No prices here: hubs sell nothing but the free card.
 */
export default function HubCtaPanel({ title, sub, foot, cta, preview, note, id = 'hub-cta', className }) {
    const name = preview?.name || 'Ananya';
    const theme = preview?.theme || 'fun';
    const extra = { occasion: preview?.occasion, heading: preview?.heading };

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
                    <div className="mt-8">
                        <PrefillLink
                            href="/#create"
                            prefill={cta.prefill}
                            trackEvent="cta_click"
                            trackLabel={cta.trackLabel}
                            className={cn(BTN, 'bg-velvet-ink text-ink hover:bg-white')}
                        >
                            {cta.label}
                            <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                        </PrefillLink>
                    </div>
                    {note ? <p className="mt-4 max-w-md text-sm text-velvet-muted text-pretty">{note}</p> : null}
                    {foot ? <p className="mt-5 text-sm text-velvet-muted">{foot}</p> : null}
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
                            {...extra}
                            className="relative z-0 -mr-8 translate-y-3 rotate-[-7deg] opacity-90 shadow-lift md:-mr-10"
                        />
                        <div className="relative z-10 rotate-[4deg] shadow-lift">
                            <div className="md:hidden">
                                <CardPreview theme={theme} variant="free" mode="cake" size="tile" name={name} {...extra} />
                            </div>
                            <div className="hidden md:block">
                                <CardPreview theme={theme} variant="free" mode="cake" size="sm" name={name} {...extra} />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}
