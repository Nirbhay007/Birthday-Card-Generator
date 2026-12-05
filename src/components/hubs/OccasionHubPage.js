import Link from 'next/link';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { fillEntry, isLive, wishCount } from '@/content/schema';
import { OCCASION_CARDS_ENABLED } from '@/lib/features';
import { hubCrumbs, hubSchemas } from '@/lib/hubMeta';
import { LOCALES } from '@/lib/i18n/locales';
import { t, ui } from '@/lib/i18n/ui';
import { OCCASIONS, nextOccurrence } from '@/lib/occasions';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import { Ribbon } from '@/components/site/HubCta';
import PageTransition from '@/components/ui/PageTransition';
import CardPreview from '@/components/card-preview/CardPreview';
import { PrefillLink } from '@/app/wishes/[slug]/WishCard';
import Countdown from './Countdown';
import HubCtaPanel from './HubCtaPanel';
import { HubFooter, HubNav } from './HubChrome';
import HubFaq from './HubFaq';
import HubSections from './HubSections';
import HubTips from './HubTips';
import JsonLd from './JsonLd';
import LangSwitcher from './LangSwitcher';
import RelatedLinks from './RelatedLinks';
import { fillName, formatHubDate, hubCopy } from './hubCopy';
import { PREVIEW_HEADINGS, cardSource, ctaLabel, ctaPrefill } from './hubKit';

const ctaButton = 'press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-base font-semibold text-white hover:bg-brand-700 fine:hover:shadow-glow-flame';
const ghostButton = 'press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-7 text-base font-semibold text-ink hover:bg-paper-2';

/**
 * OccasionHubPage({ lang, entry, path })
 *
 * The page of one occasion hub (/occasions/diwali, /hi/occasions/diwali, ...):
 * the date and a countdown, wishes in tone sections with Copy, a short guide,
 * FAQ and related links. While OCCASION_CARDS_ENABLED is false that is all it
 * is: no card preview, no card CTA, no "Use in card" (the card variant does not
 * exist yet); a quiet link to the birthday card keeps the way into the product.
 * With the flag on it adds the free-card CTA with a live preview in the
 * festival's look. `entry` is a renderable entry; a draft renders too, without
 * JSON-LD (its metadata is noindex). Server component.
 */
export default function OccasionHubPage({ lang, entry: raw, path }) {
    const entry = fillEntry(raw);
    const live = isLive(raw);
    const s = ui(lang);
    const copy = hubCopy(lang);
    const n = wishCount(raw);
    const htmlLang = LOCALES[lang].htmlLang;
    const english = lang === 'en';
    const cards = OCCASION_CARDS_ENABLED;
    const occasion = OCCASIONS[entry.slug];
    const next = occasion ? nextOccurrence(entry.slug) : null;
    const generator = entry.generator || {};
    const preview = entry.preview || {};
    const source = cardSource(lang, 'occasions', entry.slug);
    const crumbs = hubCrumbs({ type: 'occasions', lang, entry });
    const prefill = ctaPrefill({ lang, generator, occasion: entry.slug, date: next?.date || null });
    const label = ctaLabel({ lang, occasion: entry.slug });
    const heading = PREVIEW_HEADINGS[entry.slug];
    const ctaText = t(lang, 'ctaCardFor', { name: entry.nav });
    const wide = !cards;

    return (
        <>
            {live ? <JsonLd schemas={hubSchemas({ type: 'occasions', lang, entry: raw, path })} /> : null}

            <div className="min-h-screen text-ink">
                <HubNav lang={lang} current="occasions" />

                <PageTransition>
                    <main id="main" lang={english ? undefined : htmlLang} className="mx-auto max-w-6xl px-4 sm:px-6">
                        <Breadcrumbs items={crumbs} className="pt-2 sm:pt-4" />
                        <LangSwitcher lang={lang} path={path} className="pt-1" />

                        <header className="grid items-center gap-10 pb-10 pt-4 sm:pb-14 sm:pt-8 lg:grid-cols-12">
                            <div className={wide ? 'lg:col-span-9' : 'lg:col-span-7'}>
                                <p className="eyebrow">
                                    {occasion ? <span aria-hidden="true">{occasion.emoji} </span> : null}
                                    {t(lang, 'wishCount', { n })}
                                </p>
                                <h1 className="mt-4 font-display text-display-l text-ink text-balance">{entry.h1}</h1>
                                <Ribbon className="mt-6 w-16" />
                                <div className="mt-6 max-w-2xl space-y-4 text-base leading-relaxed text-muted text-pretty sm:text-body-l">
                                    {entry.intro.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}
                                </div>

                                {next ? (
                                    <Countdown
                                        date={next.date}
                                        dateText={formatHubDate(next.date, lang)}
                                        lang={lang}
                                        approx={next.approx}
                                        label={entry.nav}
                                        strings={{
                                            days: s.countdownDays,
                                            today: s.countdownToday,
                                            tomorrow: s.countdownTomorrow,
                                            expected: s.dateExpected,
                                        }}
                                        className="mt-6"
                                    />
                                ) : null}

                                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                                    {cards ? (
                                        <PrefillLink href="/#create" trackEvent="cta_click" trackLabel={label} prefill={prefill} className={ctaButton}>
                                            {ctaText}
                                            <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                                        </PrefillLink>
                                    ) : null}
                                    <a href="#wishes" className={cards ? ghostButton : ctaButton}>
                                        {t(lang, 'readWishes', { n })}
                                        <ArrowDown size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </a>
                                </div>
                                {cards && !english ? <p className="mt-4 max-w-xl text-sm text-muted text-pretty">{s.cardMakerNote}</p> : null}
                            </div>

                            {cards ? (
                                <div aria-hidden="true" className="relative hidden h-[340px] lg:col-span-5 lg:block">
                                    <span
                                        className="pointer-events-none absolute inset-0"
                                        style={{ background: 'radial-gradient(closest-side, rgba(255,178,62,0.14), transparent 75%)' }}
                                    />
                                    <div className="absolute left-6 top-14 -rotate-6">
                                        <CardPreview theme={preview.theme} mode="gift" size="tile" name={preview.name} occasion={entry.slug} heading={heading} className="shadow-lift" />
                                    </div>
                                    <div className="absolute right-6 top-2 z-10 rotate-[3deg]">
                                        <CardPreview theme={preview.theme} mode="reveal" size="sm" name={preview.name} occasion={entry.slug} heading={heading} className="shadow-lift" />
                                    </div>
                                </div>
                            ) : null}
                        </header>

                        <HubSections lang={lang} sections={entry.sections} source={source} showUse={cards} />

                        {entry.guide ? (
                            <section aria-labelledby="guide-title" className="border-t border-line py-12 sm:py-16">
                                <div className="grid gap-8 lg:grid-cols-12">
                                    <h2 id="guide-title" className="font-display text-display-m text-ink text-balance lg:col-span-4">
                                        {entry.guide.title}
                                    </h2>
                                    <div className="space-y-4 text-base leading-relaxed text-ink-2 text-pretty lg:col-span-8">
                                        {entry.guide.paras.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}
                                    </div>
                                </div>
                            </section>
                        ) : null}

                        <HubTips lang={lang} tips={entry.tips} />

                        <HubFaq lang={lang} faqs={entry.faqs} />

                        {cards ? (
                            <div className="py-4 sm:py-8">
                                <HubCtaPanel
                                    title={fillName(copy.occasionTitle, entry.nav)}
                                    sub={copy.occasionSub}
                                    foot={copy.panelFoot}
                                    note={english ? null : s.cardMakerNote}
                                    cta={{ label: ctaText, prefill, trackLabel: label }}
                                    preview={{ name: preview.name, theme: preview.theme, occasion: entry.slug, heading }}
                                />
                            </div>
                        ) : (
                            <p className="border-t border-line py-8 text-[15px] text-muted">
                                {copy.birthdayNudge}{' '}
                                <Link href="/#create" prefetch={false} className="inline-flex min-h-[44px] items-center font-semibold text-brand-700 underline underline-offset-4">
                                    {copy.birthdayNudgeCta}
                                </Link>
                            </p>
                        )}

                        <RelatedLinks lang={lang} related={entry.related} />
                    </main>
                </PageTransition>

                <HubFooter lang={lang} />
            </div>
        </>
    );
}
