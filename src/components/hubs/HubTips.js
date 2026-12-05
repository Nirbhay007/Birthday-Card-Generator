import { ui } from '@/lib/i18n/ui';

/** HubTips({ lang, tips }): the numbered "tips for the perfect message" block of every hub. */
export default function HubTips({ lang, tips }) {
    if (!Array.isArray(tips) || tips.length === 0) return null;
    return (
        <section aria-labelledby="tips-title" className="border-t border-line py-12 sm:py-16">
            <div className="grid gap-8 lg:grid-cols-12">
                <h2 id="tips-title" className="font-display text-display-m text-ink text-balance lg:col-span-4">
                    {ui(lang).tipsTitle}
                </h2>
                <ol className="grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:col-span-8">
                    {tips.map((tip, idx) => (
                        <li key={tip} className="flex gap-4 border-t border-line-strong pt-4">
                            <span className="font-display text-sm font-bold tabular-nums text-brand-600">
                                {String(idx + 1).padStart(2, '0')}
                            </span>
                            <p className="text-[15px] leading-relaxed text-ink-2 text-pretty">{tip}</p>
                        </li>
                    ))}
                </ol>
            </div>
        </section>
    );
}
