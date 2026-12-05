import { ChevronDown } from 'lucide-react';
import { ui } from '@/lib/i18n/ui';

const LAZY = '[content-visibility:auto] [contain-intrinsic-size:auto_700px]';

/**
 * HubFaq({ lang, faqs: [{ q, a }], id = 'faq', lazy = true })
 *
 * The visible FAQ. The page's FAQPage JSON-LD is built from the same array
 * (hubSchemas), so what Google reads is what the visitor sees. The first
 * answer is open.
 */
export default function HubFaq({ lang, faqs, id = 'faq', lazy = true }) {
    if (!Array.isArray(faqs) || faqs.length === 0) return null;
    const s = ui(lang);
    return (
        <section aria-labelledby={`${id}-title`} className={`border-t border-line py-12 sm:py-16 ${lazy ? LAZY : ''}`}>
            <div className="grid gap-8 lg:grid-cols-12">
                <h2 id={`${id}-title`} className="font-display text-display-m text-ink text-balance lg:col-span-4">
                    {s.faqTitle}
                </h2>
                <div className="divide-y divide-line rounded-card border border-line bg-surface lg:col-span-8">
                    {faqs.map((faq, idx) => (
                        <details key={faq.q} open={idx === 0} className="group/faq [&_summary::-webkit-details-marker]:hidden">
                            <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left text-base font-semibold text-ink sm:px-6">
                                <span className="text-pretty">{faq.q}</span>
                                <ChevronDown
                                    size={20}
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                    className="shrink-0 text-muted transition-transform duration-240 ease-expo group-open/faq:rotate-180"
                                />
                            </summary>
                            <p className="px-5 pb-5 text-[15px] leading-relaxed text-muted text-pretty sm:px-6">{faq.a}</p>
                        </details>
                    ))}
                </div>
            </div>
        </section>
    );
}
