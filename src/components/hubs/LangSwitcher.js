import { alternatesFor } from '@/lib/seoRoutes';
import { LANGS, LOCALES } from '@/lib/i18n/locales';
import { ui } from '@/lib/i18n/ui';
import TrackedLink from '@/components/site/TrackedLink';
import { CHIP } from './wishStyles';

const CURRENT = 'inline-flex min-h-[44px] items-center rounded-full border border-ink bg-ink px-4 text-sm font-medium text-white';

/**
 * LangSwitcher({ lang, path, className })
 *
 * "English · हिन्दी · Hinglish" for a hub that exists in more than one
 * approved language: the same set as the page's hreflang (alternatesFor), so
 * a draft or a hub with no live sibling shows nothing, and a draft is never
 * linked. The current language is plain text; the others are links that fire
 * lang_switch (label en | hi | hinglish, never anything personal).
 */
export default function LangSwitcher({ lang, path, className }) {
    const { languages } = alternatesFor(path);
    if (!languages) return null;
    const items = LANGS
        .filter((l) => languages[LOCALES[l].hreflang])
        .map((l) => ({ id: l, href: languages[LOCALES[l].hreflang], label: LOCALES[l].nativeName, htmlLang: LOCALES[l].htmlLang }));
    if (items.length < 2) return null;
    return (
        <nav aria-label={ui(lang).switchLang} className={className}>
            <ul className="flex flex-wrap items-center gap-2">
                {items.map((item) => (
                    <li key={item.id}>
                        {item.id === lang ? (
                            <span aria-current="true" lang={item.htmlLang} className={CURRENT}>
                                {item.label}
                            </span>
                        ) : (
                            <TrackedLink
                                href={item.href}
                                lang={item.htmlLang}
                                hrefLang={LOCALES[item.id].hreflang}
                                event="lang_switch"
                                eventData={{ label: item.id }}
                                prefetch={false}
                                className={CHIP}
                            >
                                {item.label}
                            </TrackedLink>
                        )}
                    </li>
                ))}
            </ul>
        </nav>
    );
}
