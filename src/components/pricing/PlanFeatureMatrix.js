import { Check, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { FEATURE_MATRIX, PLANS, PREMIERE_ENABLED, SONGS_LIVE } from '@/lib/pricing';
import SongAddonNote from './SongAddonNote';

const TONES = {
    velvet: {
        text: 'text-velvet-ink',
        sub: 'text-velvet-muted',
        rule: 'border-velvet-line',
        head: 'text-velvet-ink',
        hi: 'bg-gold-400/[0.07]',
        hiHead: 'text-gold-300',
        check: 'text-gold-300',
        card: 'card-velvet',
        newTag: 'bg-gold-400/15 text-gold-300',
    },
    paper: {
        text: 'text-ink',
        sub: 'text-muted',
        rule: 'border-line',
        head: 'text-ink',
        hi: 'bg-gold-soft/60',
        hiHead: 'text-gold-800',
        check: 'text-brand-600',
        card: 'rounded-card border border-line bg-surface',
        newTag: 'bg-gold-soft text-gold-800',
    },
};

function Cell({ value, t }) {
    if (value === true) {
        return (
            <>
                <Check size={18} strokeWidth={1.75} aria-hidden="true" className={cn('mx-auto', t.check)} />
                <span className="sr-only">Included</span>
            </>
        );
    }
    if (value === false || value == null) {
        return (
            <>
                <Minus size={16} strokeWidth={1.75} aria-hidden="true" className={cn('mx-auto opacity-50', t.sub)} />
                <span className="sr-only">Not included</span>
            </>
        );
    }
    return <span className="tabular-nums">{value}</span>;
}

function NewTag({ t }) {
    return <span className={cn('ml-2 inline-flex rounded-full px-1.5 py-0.5 align-middle text-xs font-semibold uppercase tracking-wide', t.newTag)}>New</span>;
}

/**
 * PlanFeatureMatrix({ tone = 'velvet'|'paper', plans = ['free','vip','premiere','group'], highlight = 'premiere' })
 *
 * Hook-free. A <table> from md; below md (wide tables become stacked cards
 * on phones) one card per plan that lists only what it adds: the first plan
 * lists what it includes, every later one starts with "Everything in
 * {previous}, plus:" and then the rows whose value differs from the previous
 * plan. So each feature (and its NEW tag) appears once, in the plan that
 * introduces it, the way the plan cards already read.
 * Driven by FEATURE_MATRIX in pricing.js. Premiere is dropped automatically
 * when PREMIERE_ENABLED is false. Below it, once Their song is on sale
 * (SONGS_LIVE), the "Add-on: Their song" note from songAddonNote(): an add-on
 * for any plan, so a note and not a row.
 */
export default function PlanFeatureMatrix({ tone = 'velvet', plans = ['free', 'vip', 'premiere', 'group'], highlight = 'premiere', className }) {
    const t = TONES[tone] || TONES.velvet;
    const cols = plans.filter((id) => PLANS[id] && id !== 'universe' && (PREMIERE_ENABLED || id !== 'premiere'));

    return (
        <div className={cn(t.text, className)}>
            <table className="hidden w-full border-collapse text-left text-[15px] md:table">
                <caption className="sr-only">Compare what each plan includes</caption>
                <thead>
                    <tr className={cn('border-b', t.rule)}>
                        <th scope="col" className={cn('py-3 pr-4 text-sm font-semibold', t.sub)}>Feature</th>
                        {cols.map((id) => (
                            <th
                                key={id}
                                scope="col"
                                className={cn('px-3 py-3 text-center font-display text-base font-bold', id === highlight ? cn(t.hi, t.hiHead, 'rounded-t-xl') : t.head)}
                            >
                                {PLANS[id].name}
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {FEATURE_MATRIX.map((row) => (
                        <tr key={row.id} className={cn('border-b last:border-b-0', t.rule)}>
                            <th scope="row" className="py-3 pr-4 font-normal leading-snug">
                                {row.label}
                                {row.isNew ? <NewTag t={t} /> : null}
                            </th>
                            {cols.map((id) => (
                                <td key={id} className={cn('px-3 py-3 text-center text-sm', id === highlight && t.hi)}>
                                    <Cell value={row[id]} t={t} />
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>

            <div className="flex flex-col gap-4 md:hidden">
                {cols.map((id, i) => {
                    const prev = i > 0 ? cols[i - 1] : null;
                    const rows = FEATURE_MATRIX.filter((row) => row[id] && (!prev || row[id] !== row[prev]));
                    return (
                        <section key={id} aria-label={`${PLANS[id].name} includes`} className={cn('p-5', t.card, id === highlight && 'shadow-glow-gold')}>
                            <p className={cn('font-display text-lg font-bold', id === highlight && t.hiHead)}>{PLANS[id].name}</p>
                            {prev ? (
                                <p className={cn('mt-1 text-sm font-semibold', t.sub)}>Everything in {PLANS[prev].name}, plus:</p>
                            ) : null}
                            <ul className="mt-3 flex flex-col gap-2">
                                {rows.map((row) => (
                                    <li key={row.id} className="flex items-start gap-2.5 text-[15px] leading-snug">
                                        <Check size={18} strokeWidth={1.75} aria-hidden="true" className={cn('mt-px shrink-0', t.check)} />
                                        <span>
                                            {row.label}
                                            {typeof row[id] === 'string' ? <span className={t.sub}>: {row[id]}</span> : null}
                                            {row.isNew ? <NewTag t={t} /> : null}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    );
                })}
            </div>

            {SONGS_LIVE ? <SongAddonNote className={cn('mt-6 border-t pt-4', t.rule, t.sub)} /> : null}
        </div>
    );
}

export { PlanFeatureMatrix };
