import Link from 'next/link';
import { ArrowDown, ArrowRight } from 'lucide-react';
import { fillEntry, isLive, wishCount } from '@/content/schema';
import { hubCrumbs, hubSchemas } from '@/lib/hubMeta';
import { LOCALES } from '@/lib/i18n/locales';
import { t, ui } from '@/lib/i18n/ui';
import { getAllCategories, getGroupForSlug } from '@/lib/wishesData';
import PremiumComparisonBanner from '@/components/PremiumComparisonBanner';
import MonetizationSlot from '@/components/MonetizationSlot';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import HubCta, { Ribbon } from '@/components/site/HubCta';
import PageTransition from '@/components/ui/PageTransition';
import CardPreview from '@/components/card-preview/CardPreview';
import { PrefillLink } from '@/app/wishes/[slug]/WishCard';
import HubCtaPanel from './HubCtaPanel';
import { HubFooter, HubNav } from './HubChrome';
import HubFaq from './HubFaq';
import HubSections from './HubSections';
import HubTips from './HubTips';
import JsonLd from './JsonLd';
import LangSwitcher from './LangSwitcher';
import RelatedLinks from './RelatedLinks';
import { hubCopy } from './hubCopy';
import { cardSource, ctaLabel, ctaPrefill } from './hubKit';
import { CHIP } from './wishStyles';

const ctaButton = 'press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-brand-600 px-7 text-base font-semibold text-white hover:bg-brand-700 fine:hover:shadow-glow-flame';
const ghostButton = 'press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-7 text-base font-semibold text-ink hover:bg-paper-2';

// Sibling-collection labels per WISH_GROUPS id ("More in in your language" read badly).
const MORE_LABELS = {
    love: 'More love and romance',
    friends: 'More for friends',
    family: 'More for family',
    languages: 'More languages',
    work: 'More for work and school',
    moments: 'More captions and quotes',
};

/** Collections beside this one for the crawl: the group's siblings, then a few others. English hubs only. */
function exploreMore(slug) {
    const all = getAllCategories();
    const group = getGroupForSlug(slug);
    const siblings = (group?.categories || []).filter((c) => c.slug !== slug);
    const exclude = new Set([slug, ...siblings.map((c) => c.slug)]);
    const start = Math.max(0, all.findIndex((c) => c.slug === slug));
    const others = [];
    for (let k = 1; k < all.length && others.length < 6; k += 1) {
        const c = all[(start + k) % all.length];
        if (!exclude.has(c.slug)) others.push(c);
    }
    return { group, siblings, others };
}

function CollectionChips({ label, items }) {
    if (!items.length) return null;
    return (
        <div className="mt-6">
            <p className="text-sm font-medium text-muted">{label}</p>
            <ul className="mt-3 flex flex-wrap gap-2">
                {items.map((c) => (
                    <li key={c.slug}>
                        <Link href={`/wishes/${c.slug}`} className={CHIP}>{c.navTitle}</Link>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * WishHubPage({ lang, entry, path })
 *
 * The page of one wish hub in one language (/wishes/sister, /hi/wishes/sister,
 * /hinglish/wishes/sister): hero with the free-card CTA and a live preview,
 * the wishes in tone sections, FAQ, related links. `entry` is a renderable
 * entry from src/content/wishes (a draft renders too, without JSON-LD; its
 * metadata is noindex). Server component.
 */
export default function WishHubPage({ lang, entry: raw, path }) {
    const entry = fillEntry(raw);
    const live = isLive(raw);
    const s = ui(lang);
    const copy = hubCopy(lang);
    const n = wishCount(raw);
    const htmlLang = LOCALES[lang].htmlLang;
    const english = lang === 'en';
    const generator = entry.generator || {};
    const relationship = generator.relationship || null;
    const source = cardSource(lang, 'wishes', entry.slug);
    const preview = entry.preview || {};
    const firstWish = entry.sections[0]?.wishes?.[0]?.text;
    const crumbs = hubCrumbs({ type: 'wishes', lang, entry });
    const prefill = ctaPrefill({ lang, generator });
    const group = english ? exploreMore(entry.slug) : null;

    return (
        <>
            {live ? <JsonLd schemas={hubSchemas({ type: 'wishes', lang, entry: raw, path })} /> : null}

            <div className="min-h-screen text-ink">
                <HubNav lang={lang} current="wishes" />

                <PageTransition>
                    <main id="main" lang={english ? undefined : htmlLang} className="mx-auto max-w-6xl px-4 sm:px-6">
                        <Breadcrumbs items={crumbs} className="pt-2 sm:pt-4" />
                        <LangSwitcher lang={lang} path={path} className="pt-1" />

                        <header className="grid items-center gap-10 pb-10 pt-4 sm:pb-14 sm:pt-8 lg:grid-cols-12">
                            <div className="lg:col-span-7">
                                <p className="eyebrow">
                                    {t(lang, 'wishCount', { n })}{group?.group ? ` · ${group.group.title}` : ''}
                                </p>
                                <h1 className="mt-4 font-display text-display-l text-ink text-balance">{entry.h1}</h1>
                                <Ribbon className="mt-6 w-16" />
                                <div className="mt-6 max-w-2xl space-y-4 text-base leading-relaxed text-muted text-pretty sm:text-body-l">
                                    {entry.intro.map((p) => <p key={p.slice(0, 40)}>{p}</p>)}
                                </div>
                                <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                                    <PrefillLink
                                        href="/#create"
                                        trackEvent="cta_click"
                                        trackLabel={ctaLabel({ lang })}
                                        prefill={prefill}
                                        className={ctaButton}
                                    >
                                        {english ? 'Create a free card' : s.ctaCard}
                                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </PrefillLink>
                                    <a href="#wishes" className={ghostButton}>
                                        {t(lang, 'readWishes', { n })}
                                        <ArrowDown size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </a>
                                </div>
                                {english ? null : <p className="mt-4 max-w-xl text-sm text-muted text-pretty">{s.cardMakerNote}</p>}
                            </div>

                            <div aria-hidden="true" className="relative hidden h-[340px] lg:col-span-5 lg:block">
                                <span
                                    className="pointer-events-none absolute inset-0"
                                    style={{ background: 'radial-gradient(closest-side, rgba(255,178,62,0.14), transparent 75%)' }}
                                />
                                <div className="absolute left-6 top-14 -rotate-6">
                                    <CardPreview theme={preview.theme} mode="gift" size="tile" name={preview.name} className="shadow-lift" />
                                </div>
                                <div className="absolute right-6 top-2 z-10 rotate-[3deg]">
                                    <CardPreview theme={preview.theme} mode="reveal" size="sm" name={preview.name} message={firstWish} className="shadow-lift" />
                                </div>
                            </div>
                        </header>

                        {english ? <MonetizationSlot slotId="wishes-top" className="my-4" /> : null}

                        <HubSections lang={lang} sections={entry.sections} source={source} />

                        {english ? (
                            <div className="border-t border-line py-12 sm:py-16">
                                <PremiumComparisonBanner
                                    relationship={relationship}
                                    source={source}
                                    title={relationship ? `Going all out for your ${relationship.toLowerCase()}?` : undefined}
                                />
                            </div>
                        ) : null}

                        <HubTips lang={lang} tips={entry.tips} />

                        <HubFaq lang={lang} faqs={entry.faqs} />

                        <div className="py-4 sm:py-8">
                            {english ? (
                                <HubCta relationship={relationship} previewName={preview.name} theme={preview.theme} />
                            ) : (
                                <HubCtaPanel
                                    title={copy.birthdayTitle}
                                    sub={copy.birthdaySub}
                                    foot={copy.panelFoot}
                                    note={s.cardMakerNote}
                                    cta={{ label: s.ctaCard, prefill, trackLabel: ctaLabel({ lang }) }}
                                    preview={{ name: preview.name, theme: preview.theme }}
                                />
                            )}
                        </div>

                        <RelatedLinks
                            lang={lang}
                            related={entry.related}
                            extra={group ? (
                                <>
                                    <CollectionChips label={group.group ? MORE_LABELS[group.group.id] || `More in ${group.group.title.toLowerCase()}` : ''} items={group.siblings} />
                                    <CollectionChips label="Other collections" items={group.others} />
                                    <div className="mt-6">
                                        <Link
                                            href="/ages"
                                            className="group/age inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline"
                                        >
                                            Wishes by milestone age
                                            <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/age:translate-x-0.5" />
                                        </Link>
                                    </div>
                                </>
                            ) : null}
                        />
                    </main>
                </PageTransition>

                <HubFooter lang={lang} />
            </div>
        </>
    );
}
