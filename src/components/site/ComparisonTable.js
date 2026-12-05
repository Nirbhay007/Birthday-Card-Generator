import { Check, Minus } from 'lucide-react';
import Price from '@/components/ui/Price';
import { cn } from '@/lib/utils';
import { COUNTS, PREMIERE_ENABLED } from '@/lib/pricing';
import styles from '@/app/page.module.css';

const COLS = ['BirthdayGen website', 'Standard e-card', 'Paper card'];

// Truth per pricing.js / entitlements.js. Competitor cells stay modest.
function rows() {
    const list = [
        {
            feature: 'Candles they blow out',
            ours: 'Yes, with the mic (or a tap)',
            ecard: 'No',
            paper: 'No',
        },
        {
            feature: 'Photo memories',
            ours: `${COUNTS.freePhotos} free, up to ${COUNTS.maxPhotos} with VIP`,
            ecard: 'Usually one image',
            paper: 'One printed photo',
        },
        {
            feature: 'Music',
            ours: `Classic background song free, ${COUNTS.songs} with VIP`,
            ecard: 'Sometimes',
            paper: 'No',
        },
    ];
    if (PREMIERE_ENABLED) {
        list.push({
            feature: 'Opens at midnight',
            ours: <>With Premiere (<Price tier="card_premiere" />)</>,
            ecard: 'Some schedule an email',
            paper: 'Depends on the post',
        });
    }
    list.push({
        feature: 'Cost and delivery',
        ours: <>Free and instant; upgrades from <Price tier="card_vip" /></>,
        ecard: 'Free, or a subscription',
        paper: 'Paid per card, plus delivery time',
    });
    return list;
}

function Ours({ children }) {
    return (
        <span className="inline-flex items-start gap-2 font-semibold text-ink">
            <Check size={18} strokeWidth={1.75} aria-hidden="true" className="mt-px shrink-0 text-brand-600" />
            <span>{children}</span>
        </span>
    );
}

function Theirs({ children }) {
    const none = children === 'No';
    return (
        <span className="inline-flex items-start gap-2 text-muted">
            {none ? <Minus size={16} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 opacity-60" /> : null}
            <span>{children}</span>
        </span>
    );
}

/**
 * "Birthday cards compared": a <table> from md, stacked cards below md.
 * Server-rendered and crawlable; content-visibility:auto while off-screen.
 */
export default function ComparisonTable() {
    const data = rows();
    return (
        <section aria-labelledby="compare-title" className={cn('pb-16 lg:pb-24', styles.deferred, styles.deferCompare)}>
            <div className="mx-auto max-w-4xl px-4 sm:px-6">
                <h2 id="compare-title" className="text-center font-display text-display-l text-balance text-ink">
                    Birthday cards compared
                </h2>

                <div className="mt-10 hidden overflow-hidden rounded-card border border-line bg-surface shadow-soft md:block">
                    <table className="w-full border-collapse text-left text-[15px]">
                        <caption className="sr-only">A BirthdayGen website compared with a standard e-card and a paper card</caption>
                        <thead>
                            <tr className="border-b border-line bg-paper-2/60">
                                <th scope="col" className="p-4 text-sm font-semibold text-muted">Feature</th>
                                {COLS.map((c, i) => (
                                    <th key={c} scope="col" className={cn('p-4 text-sm font-semibold', i === 0 ? 'text-brand-700' : 'text-muted')}>{c}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                            {data.map((r) => (
                                <tr key={r.feature}>
                                    <th scope="row" className="p-4 font-semibold text-ink">{r.feature}</th>
                                    <td className="p-4"><Ours>{r.ours}</Ours></td>
                                    <td className="p-4"><Theirs>{r.ecard}</Theirs></td>
                                    <td className="p-4"><Theirs>{r.paper}</Theirs></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <ul className="mt-8 flex flex-col gap-3 md:hidden">
                    {data.map((r) => (
                        <li key={r.feature} className="rounded-[20px] border border-line bg-surface p-5">
                            <p className="font-display text-lg font-bold text-ink">{r.feature}</p>
                            <dl className="mt-3 grid gap-2.5 text-[15px]">
                                <div>
                                    <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">{COLS[0]}</dt>
                                    <dd className="mt-1"><Ours>{r.ours}</Ours></dd>
                                </div>
                                <div className="grid grid-cols-2 gap-3 border-t border-line pt-2.5">
                                    <div>
                                        <dt className="text-xs font-semibold text-subtle">{COLS[1]}</dt>
                                        <dd className="mt-1"><Theirs>{r.ecard}</Theirs></dd>
                                    </div>
                                    <div>
                                        <dt className="text-xs font-semibold text-subtle">{COLS[2]}</dt>
                                        <dd className="mt-1"><Theirs>{r.paper}</Theirs></dd>
                                    </div>
                                </div>
                            </dl>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}

export { ComparisonTable };
