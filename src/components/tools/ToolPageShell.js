import Link from 'next/link';
import { ArrowRight, ChevronDown } from 'lucide-react';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import PageTransition from '@/components/ui/PageTransition';
import { serializeJsonLd } from '@/lib/seo';
import ToolCta from './ToolCta';

const LAZY = '[content-visibility:auto] [contain-intrinsic-size:auto_600px]';
const anchor = (title) => `s-${title.replace(/\W+/g, '-').toLowerCase()}`;

/**
 * ToolPageShell: the page around one free tool (server component).
 *
 *   crumbs     [{ name, url }]            the visible trail and its BreadcrumbList
 *   schemas    JSON-LD objects            rendered with serializeJsonLd
 *   h1, intro  the headline and one short line (the island follows)
 *   island     the client tool
 *   sections   [{ title, paras: [string], items?: [string] }]  the 400-600 words
 *   faqs       [{ q, a }]                 visible here and in the FAQPage schema
 *   related    [{ name, href }]           only links to pages that exist
 *   cta        { title, sub }             the closing panel (create a free card)
 */
export default function ToolPageShell({ crumbs, schemas, h1, intro, island, sections, faqs, related, cta }) {
    return (
        <>
            {schemas.map((schema, i) => (
                <script key={i} type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(schema) }} />
            ))}

            <div className="min-h-screen text-ink">
                <SiteNav current="tools" />

                <PageTransition>
                    <main id="main" className="mx-auto max-w-6xl px-4 sm:px-6">
                        <Breadcrumbs items={crumbs} className="pt-2 sm:pt-4" />

                        <header className="max-w-3xl pb-6 pt-4 sm:pb-10 sm:pt-8">
                            <p className="eyebrow">Free tool</p>
                            <h1 className="mt-4 font-display text-display-l text-ink text-balance">{h1}</h1>
                            <span aria-hidden="true" className="mt-6 block h-[2px] w-16 rounded-full bg-brand-600" />
                            <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted text-pretty sm:text-body-l">{intro}</p>
                        </header>

                        <section aria-label={h1} className="pb-12 sm:pb-16">{island}</section>

                        {sections.map((section) => (
                            <section key={section.title} aria-labelledby={anchor(section.title)} className={`border-t border-line py-10 sm:py-14 ${LAZY}`}>
                                <div className="grid gap-5 lg:grid-cols-12 lg:gap-8">
                                    <h2 id={anchor(section.title)} className="font-display text-display-m text-ink text-balance lg:col-span-4">
                                        {section.title}
                                    </h2>
                                    <div className="max-w-2xl lg:col-span-8">
                                        {section.paras.map((p) => (
                                            <p key={p} className="mb-4 text-[15px] leading-relaxed text-ink-2 text-pretty last:mb-0 sm:text-base">{p}</p>
                                        ))}
                                        {section.items ? (
                                            <ul className="mt-4 flex flex-col gap-2.5">
                                                {section.items.map((item) => (
                                                    <li key={item} className="flex gap-3 text-[15px] leading-relaxed text-ink-2 sm:text-base">
                                                        <span aria-hidden="true" className="mt-[0.7em] h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" />
                                                        <span className="text-pretty">{item}</span>
                                                    </li>
                                                ))}
                                            </ul>
                                        ) : null}
                                    </div>
                                </div>
                            </section>
                        ))}

                        <section aria-labelledby="tool-faq-title" className={`border-t border-line py-10 sm:py-14 ${LAZY}`}>
                            <div className="grid gap-5 lg:grid-cols-12 lg:gap-8">
                                <h2 id="tool-faq-title" className="font-display text-display-m text-ink text-balance lg:col-span-4">Questions people ask</h2>
                                <div className="divide-y divide-line rounded-card border border-line bg-surface lg:col-span-8">
                                    {faqs.map((faq, i) => (
                                        <details key={faq.q} open={i === 0} className="group/faq [&_summary::-webkit-details-marker]:hidden">
                                            <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left text-base font-semibold text-ink sm:px-6">
                                                <span className="text-pretty">{faq.q}</span>
                                                <ChevronDown size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-muted transition-transform duration-240 ease-expo group-open/faq:rotate-180" />
                                            </summary>
                                            <p className="px-5 pb-5 text-[15px] leading-relaxed text-muted text-pretty sm:px-6">{faq.a}</p>
                                        </details>
                                    ))}
                                </div>
                            </div>
                        </section>

                        <div className="pb-6 pt-2 sm:pb-10">
                            <section aria-labelledby="tool-cta-title" className="room-velvet relative isolate overflow-hidden rounded-[28px] px-6 py-10 text-velvet-ink sm:rounded-sheet sm:px-10 sm:py-14 lg:px-14">
                                <h2 id="tool-cta-title" className="max-w-xl font-display text-display-m text-balance">{cta.title}</h2>
                                <p className="mt-4 max-w-md text-base text-velvet-muted text-pretty sm:text-body-l">{cta.sub}</p>
                                <div className="mt-7">
                                    <ToolCta tone="velvet">Create a free card</ToolCta>
                                </div>
                                <p className="mt-4 text-sm text-velvet-muted">No signup · A WhatsApp-ready link · Upgrade only if you want to</p>
                            </section>
                        </div>

                        {related.length ? (
                            <section aria-labelledby="tool-related-title" className="py-10 sm:py-14">
                                <h2 id="tool-related-title" className="font-display text-xl font-bold tracking-[-0.02em] text-ink">More to explore</h2>
                                <ul className="mt-5 flex flex-wrap gap-2">
                                    {related.map((r) => (
                                        <li key={r.href}>
                                            <Link
                                                href={r.href}
                                                className="press inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:border-brand-200 hover:bg-brand-50"
                                            >
                                                {r.name}
                                                <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" className="text-subtle" />
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        ) : null}
                    </main>
                </PageTransition>

                <SiteFooter />
            </div>
        </>
    );
}

export { ToolPageShell };
