import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { LIMITS, TOOL_SLUGS, isLive } from '@/content/schema';
import { getOccasionEntry } from '@/content/occasions/index';
import { getWishEntry } from '@/content/wishes/index';
import { LOCALES, OCCASIONS_INDEX_PATH, landingPath, occasionPath, wishPath } from '@/lib/i18n/locales';
import { ui } from '@/lib/i18n/ui';
import { TOOL_LABELS } from './hubCopy';
import { CHIP } from './wishStyles';

/**
 * Resolve an entry's `related` lists to links that exist: approved hubs of the
 * same language, and the free tools. A draft or placeholder target is dropped
 * (drafts stay unlinked). Capped at LIMITS.related links in all.
 * → { wishes: [{ name, href }], occasions: [...], tools: [...] }
 */
export function resolveRelated(lang, related = {}) {
    let budget = LIMITS.related;
    const take = (items) => {
        const out = items.slice(0, budget);
        budget -= out.length;
        return out;
    };
    const wishes = take((related.wishes || [])
        .map((slug) => ({ entry: getWishEntry(lang, slug), slug }))
        .filter(({ entry }) => isLive(entry))
        .map(({ entry, slug }) => ({ name: entry.nav, href: wishPath(lang, slug) })));
    const occasions = take((related.occasions || [])
        .map((slug) => ({ entry: getOccasionEntry(lang, slug), slug }))
        .filter(({ entry }) => isLive(entry))
        .map(({ entry, slug }) => ({ name: entry.nav, href: occasionPath(lang, slug) })));
    const tools = take((related.tools || [])
        .filter((slug) => TOOL_SLUGS.includes(slug))
        .map((slug) => ({ name: TOOL_LABELS[slug] || slug, href: `/tools/${slug}` })));
    return { wishes, occasions, tools };
}

function Group({ label, items, langAttr }) {
    if (!items.length) return null;
    return (
        <div className="mt-5">
            <p className="text-sm font-medium text-muted">{label}</p>
            <ul className="mt-3 flex flex-wrap gap-2">
                {items.map((item) => (
                    <li key={item.href}>
                        <Link href={item.href} lang={langAttr} className={CHIP}>{item.name}</Link>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * RelatedLinks({ lang, related, heading, extra })
 *
 * "More to explore": the entry's related wishes, occasions and tools, then the
 * way back to the language's full list. `extra` is a node rendered at the end
 * (the English wish hubs add their group siblings there). Renders nothing when
 * there is nothing live to link to.
 */
export default function RelatedLinks({ lang, related, heading, extra }) {
    const s = ui(lang);
    const { wishes, occasions, tools } = resolveRelated(lang, related);
    // Tool pages are English whatever the page language.
    const hubLang = LOCALES[lang].htmlLang;
    const all = lang === 'en'
        ? { wishes: landingPath('en'), occasions: OCCASIONS_INDEX_PATH }
        : { wishes: landingPath(lang), occasions: landingPath(lang) };
    return (
        <section aria-labelledby="related-title" className="py-12 sm:py-16">
            <h2 id="related-title" className="font-display text-xl font-bold tracking-[-0.02em] text-ink">
                {heading || s.relatedTitle}
            </h2>
            <Group label={s.relatedWishes} items={wishes} langAttr={hubLang} />
            <Group label={s.relatedOccasions} items={occasions} langAttr={hubLang} />
            <Group label={s.relatedTools} items={tools} langAttr="en" />
            {extra}
            <div className="mt-6 flex flex-wrap gap-x-6">
                <Link href={all.wishes} className="group/all inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline">
                    {s.allWishes}
                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/all:translate-x-0.5" />
                </Link>
                <Link href={all.occasions} className="group/all inline-flex min-h-[44px] items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline-offset-4 hover:underline">
                    {s.allOccasions}
                    <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-160 ease-expo fine:group-hover/all:translate-x-0.5" />
                </Link>
            </div>
        </section>
    );
}
