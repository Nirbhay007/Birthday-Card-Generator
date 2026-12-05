import { Check, Heart, Ticket, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PLANS } from '@/lib/pricing';

const TONES = {
    velvet: {
        shell: 'card-velvet text-velvet-ink',
        pad: 'p-6 md:p-7',
        padCompact: 'p-5',
        sub: 'text-velvet-muted',
        rule: 'border-velvet-line',
        check: 'text-gold-300',
        badge: 'border border-gold-400/50 bg-gold-400/10 text-gold-300',
        glyph: 'text-flame',
        icon: 'text-gold-300',
    },
    sheet: {
        shell: 'rounded-2xl border border-velvet-line bg-velvet-3 text-velvet-ink',
        pad: 'p-5',
        padCompact: 'p-4',
        sub: 'text-velvet-muted',
        rule: 'border-velvet-line',
        check: 'text-gold-300',
        badge: 'border border-gold-400/50 bg-gold-400/10 text-gold-300',
        glyph: 'text-flame',
        icon: 'text-gold-300',
    },
    paper: {
        shell: 'rounded-card border border-line bg-surface text-ink shadow-soft',
        pad: 'p-6 md:p-7',
        padCompact: 'p-5',
        sub: 'text-muted',
        rule: 'border-line',
        check: 'text-brand-600',
        badge: 'border border-gold-600/40 bg-gold-soft text-gold-800',
        glyph: 'text-flame',
        icon: 'text-brand-600',
    },
};

/** The plan glyph: Free = 1 flame, VIP = 3, Premiere = 5; Group = Users; Universe = Heart; Birthday Pass = Ticket. */
export function PlanGlyph({ plan, className }) {
    const p = PLANS[plan] || PLANS.free;
    if (p.icon === 'users') return <Users size={20} strokeWidth={1.75} aria-hidden="true" className={className} />;
    if (p.icon === 'heart') return <Heart size={20} strokeWidth={1.75} aria-hidden="true" className={className} />;
    if (p.icon === 'ticket') return <Ticket size={20} strokeWidth={1.75} aria-hidden="true" className={className} />;
    return (
        <span className={cn('inline-flex items-end gap-[3px]', className)} aria-hidden="true">
            {Array.from({ length: Math.max(1, p.flames) }, (_, i) => (
                <svg key={i} width="10" height="14" viewBox="0 0 10 14" fill="currentColor" focusable="false">
                    <path d="M5 0.6c1.7 2 3.6 3.9 3.6 6.6A3.6 3.6 0 0 1 1.4 7.2c0-1.8 1-3.1 2.1-4.2.2 1.1.7 1.8 1.4 2.1C5 3.5 5 2 5 .6z" />
                </svg>
            ))}
        </span>
    );
}

/**
 * PlanCard({ plan: 'free'|'vip'|'premiere'|'group'|'universe'|'pass', tone = 'velvet'|'paper'|'sheet',
 *            emphasis = false, badge, priceSlot, cta, preview, compact = false,
 *            headingLevel = 3, footnote, className, outcomes, tagline })
 *
 * Hook-free, driven by PLANS in pricing.js. Renders the name (heading level
 * configurable), tagline, flames glyph, priceSlot (e.g. <Price tier=…/>), the
 * "Everything in X, plus:" line and five outcome bullets. `emphasis` adds the
 * one-time .gold-ignite ring and shadow-glow-gold. `compact` shows three
 * bullets with tighter spacing. `outcomes` (optional) overrides the bullets,
 * e.g. a region-aware group split line; `tagline` overrides the subtitle
 * (Premiere on a card whose birthday midnight has passed).
 */
export default function PlanCard({
    plan = 'vip',
    tone = 'velvet',
    emphasis = false,
    badge,
    priceSlot,
    cta,
    preview,
    compact = false,
    headingLevel = 3,
    footnote,
    className,
    outcomes,
    tagline,
}) {
    const p = PLANS[plan] || PLANS.vip;
    const t = TONES[tone] || TONES.velvet;
    const level = Math.min(6, Math.max(2, Number(headingLevel) || 3));
    const Heading = `h${level}`;
    const bullets = (Array.isArray(outcomes) && outcomes.length ? outcomes : p.outcomes).slice(0, compact ? 3 : 5);

    return (
        <article
            data-plan={p.id}
            className={cn(
                'relative flex h-full flex-col',
                t.shell,
                compact ? t.padCompact : t.pad,
                emphasis && 'gold-ignite shadow-glow-gold',
                className,
            )}
        >
            {badge ? (
                <p className={cn('mb-4 inline-flex w-fit items-center rounded-full px-3 py-1 text-xs font-semibold tracking-wide', t.badge)}>
                    {badge}
                </p>
            ) : null}

            {preview ? <div className="mb-5 flex justify-center">{preview}</div> : null}

            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <Heading className={cn('font-display font-bold tracking-[-0.02em] text-balance', compact ? 'text-xl leading-tight' : 'text-display-m')}>
                        {p.name}
                    </Heading>
                    <p className={cn('mt-1 text-[15px] leading-snug text-pretty', t.sub)}>{tagline || p.tagline}</p>
                </div>
                <PlanGlyph plan={p.id} className={cn('mt-1.5 shrink-0', p.icon === 'flame' ? t.glyph : t.icon)} />
            </div>

            {priceSlot ? (
                <div className={cn('mt-4 font-display font-extrabold tabular-nums leading-none', compact ? 'text-[1.75rem]' : 'text-price')}>
                    {priceSlot}
                </div>
            ) : null}

            {p.includesPrevious ? (
                <p className={cn('mt-5 border-t pt-4 text-sm font-semibold', t.rule)}>Everything in {p.includesPrevious}, plus:</p>
            ) : (
                <div className={cn('mt-5 border-t', t.rule)} aria-hidden="true" />
            )}

            <ul className={cn('flex flex-col', compact ? 'mt-3 gap-2' : 'mt-3 gap-2.5', !p.includesPrevious && 'mt-4')}>
                {bullets.map((line) => (
                    <li key={line} className="flex items-start gap-2.5 text-[15px] leading-snug">
                        <Check size={18} strokeWidth={1.75} aria-hidden="true" className={cn('mt-px shrink-0', t.check)} />
                        <span className="text-pretty">{line}</span>
                    </li>
                ))}
            </ul>

            {cta ? <div className={cn('mt-auto', compact ? 'pt-5' : 'pt-6')}>{cta}</div> : null}
            {footnote ? <p className={cn('mt-3 text-sm leading-snug', t.sub)}>{footnote}</p> : null}
        </article>
    );
}

export { PlanCard };
