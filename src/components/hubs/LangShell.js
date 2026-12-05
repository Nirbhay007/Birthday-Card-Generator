import { cn } from '@/lib/utils';
import { LOCALES } from '@/lib/i18n/locales';
import HtmlLang from './HtmlLang';

// Latin headings keep Bricolage; Devanagari falls through to Mukta (loaded by
// hi/layout.js, see --font-mukta) instead of a system face.
const HINDI_HEADINGS = '.hub-hi :is(h1,h2,h3){font-family:var(--font-bricolage),var(--font-mukta,system-ui),var(--font-geist),system-ui,sans-serif}';

/**
 * LangShell({ lang: 'hi' | 'hinglish', className, children })
 *
 * What the /hi and /hinglish layouts wrap their pages in: it sets <html lang>
 * ('hi' or 'hi-Latn') with a tiny inline script before first paint and an
 * effect for client-side navigation. The page templates mark their own <main>
 * with the same lang and the (English) nav and footer with lang="en", so a
 * screen reader switches voice in the right places.
 */
export default function LangShell({ lang, className, children }) {
    const htmlLang = LOCALES[lang].htmlLang;
    return (
        <div className={cn(lang === 'hi' && 'hub-hi', className)}>
            <script dangerouslySetInnerHTML={{ __html: `document.documentElement.lang=${JSON.stringify(htmlLang)}` }} />
            <HtmlLang lang={htmlLang} />
            {lang === 'hi' ? <style href="hub-hi-headings" precedence="default">{HINDI_HEADINGS}</style> : null}
            {children}
        </div>
    );
}
