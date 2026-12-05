import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { fillEntry, isLive, wishCount } from '@/content/schema';
import { listOccasionEntries } from '@/content/occasions/index';
import { listWishEntries } from '@/content/wishes/index';
import { hubCrumbs, hubSchemas } from '@/lib/hubMeta';
import { LOCALES, occasionPath, wishPath } from '@/lib/i18n/locales';
import { t, ui } from '@/lib/i18n/ui';
import { OCCASIONS } from '@/lib/occasions';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import { Ribbon } from '@/components/site/HubCta';
import PageTransition from '@/components/ui/PageTransition';
import { PrefillLink } from '@/app/wishes/[slug]/WishCard';
import HubCtaPanel from './HubCtaPanel';
import { HubFooter, HubNav } from './HubChrome';
import HubFaq from './HubFaq';
import HubTips from './HubTips';
import JsonLd from './JsonLd';
import LangSwitcher from './LangSwitcher';
import RelatedLinks from './RelatedLinks';
import { hubCopy } from './hubCopy';
import { ctaLabel, ctaPrefill } from './hubKit';

const ctaButton = 'press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-base font-semibold text-white hover:bg-brand-700 fine:hover:shadow-glow-flame';

/** The approved hubs of a language, for the landing's grids: [{ href, nav, short, n, emoji? }]. */
export function landingHubs(lang) {
    const wishes = listWishEntries(lang, { live: true }).map((e) => ({
        key: `w-${e.slug}`, href: wishPath(lang, e.slug), nav: e.nav, short: e.short || e.description, n: wishCount(e),
    }));
    const occasions = listOccasionEntries(lang, { live: true }).map((e) => ({
        key: `o-${e.slug}`, href: occasionPath(lang, e.slug), nav: e.nav, short: e.short || e.description, n: wishCount(e), emoji: OCCASIONS[e.slug]?.emoji,
    }));
    return { wishes, occasions };
}

function HubGrid({ id, title, items }) {
    if (!items.length) return null;
    return (
        <section aria-labelledby={`${id}-title`} className="border-t border-line py-12 sm:py-16">
            <h2 id={`${id}-title`} className="font-display text-display-m text-ink text-balance">{title}</h2>
            <ul className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                {items.map((item) => (
                    <li key={item.key} className="min-w-0">
                        <Link
                            href={item.href}
                            className="hover-lift group/tile flex h-full min-h-[120px] flex-col rounded-2xl border border-line bg-surface p-5"
                        >
                            <span className="flex items-start justify-between gap-2">
                                <span className="text-lg font-semibold leading-snug text-ink text-balance">
                                    {item.emoji ? <span aria-hidden="true">{item.emoji} </span> : null}
                                    {item.nav}
                                </span>
                                <ArrowRight
                                    size={16}
                                    strokeWidth={1.75}
                                    aria-hidden="true"
                                    className="mt-1.5 shrink-0 text-subtle transition-transform duration-160 ease-expo fine:group-hover/tile:translate-x-0.5 fine:group-hover/tile:text-brand-700"
                                />
                            </span>
                            <span className="mt-2 line-clamp-3 text-sm leading-snug text-muted">{item.short}</span>
                            <span className="mt-auto pt-3 text-sm tabular-nums text-subtle">{item.count}</span>
                        </Link>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/**
 * LangIndexPage({ lang: 'hi' | 'hinglish', entry, path })
 *
 * The landing of a language section (/hi, /hinglish): intro, a grid of its
 * approved wish hubs and occasion hubs, tips, FAQ and related links. `entry`
 * is the landing entry from src/content/landing. Drafts and placeholders of
 * the hubs are not listed. Server component.
 */
export default function LangIndexPage({ lang, entry: raw, path }) {
    const hubs = landingHubs(lang);
    const total = hubs.wishes.reduce((sum, h) => sum + h.n, 0);
    const entry = fillEntry(raw, { n: total });
    const live = isLive(raw);
    const s = ui(lang);
    const copy = hubCopy(lang);
    const htmlLang = LOCALES[lang].htmlLang;
    const withCount = (items) => items.map((h) => ({ ...h, count: t(lang, 'wishCount', { n: h.n }) }));
    const prefill = ctaPrefill({ lang });
    const crumbs = hubCrumbs({ type: 'landing', lang, entry });

    return (
        <>
            {live ? <JsonLd schemas={hubSchemas({ type: 'landing', lang, entry: raw, path, n: total })} /> : null}

            <div className="min-h-screen text-ink">
                <HubNav lang={lang} current="wishes" />

                <PageTransition>
                    <main id="main" lang={htmlLang} className="mx-auto max-w-6xl px-4 sm:px-6">
                        <Breadcrumbs items={crumbs} className="pt-2 sm:pt-4" />
                        <LangSwitcher lang={lang} path={path} className="pt-1" />

                        <header className="pb-10 pt-4 sm:pb-14 sm:pt-8">
                            <div className="max-w-3xl">
                                <p className="eyebrow">{t(lang, 'wishCount', { n: total })}</p>
                                <h1 className="mt-4 font-display text-display-l text-ink text-balance">{entry.h1}</h1>
                                <Ribbon className="mt-6 w-16" />
                                <div className="mt-6 space-y-4 text-base leading-relaxed text-muted text-pretty sm:text-body-l">
                                    {entry.intro.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}
                                </div>
                                <div className="mt-8">
                                    <PrefillLink href="/#create" trackEvent="cta_click" trackLabel={ctaLabel({ lang })} prefill={prefill} className={ctaButton}>
                                        {s.ctaCard}
                                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </PrefillLink>
                                </div>
                                <p className="mt-4 max-w-xl text-sm text-muted text-pretty">{s.cardMakerNote}</p>
                            </div>
                        </header>

                        <HubGrid id="wishes" title={s.landingWishes} items={withCount(hubs.wishes)} />
                        <HubGrid id="occasions" title={s.landingOccasions} items={withCount(hubs.occasions)} />

                        <HubTips lang={lang} tips={entry.tips} />

                        <HubFaq lang={lang} faqs={entry.faqs} />

                        <div className="py-4 sm:py-8">
                            <HubCtaPanel
                                title={copy.birthdayTitle}
                                sub={copy.birthdaySub}
                                foot={copy.panelFoot}
                                note={s.cardMakerNote}
                                cta={{ label: s.ctaCard, prefill, trackLabel: ctaLabel({ lang }) }}
                                preview={{ name: lang === 'hi' ? 'दीदी' : 'Didi', theme: 'fun' }}
                            />
                        </div>

                        <RelatedLinks lang={lang} related={entry.related} />
                    </main>
                </PageTransition>

                <HubFooter lang={lang} />
            </div>
        </>
    );
}
