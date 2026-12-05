import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';

/*
 * The site nav and footer on a Hindi or Hinglish page. They stay English, so
 * they are marked lang="en" (display: contents keeps the nav's sticky
 * positioning: the wrapper makes no box). English pages render them bare.
 */

export function HubNav({ lang, current }) {
    const nav = <SiteNav current={current} />;
    return lang === 'en' ? nav : <div lang="en" className="contents">{nav}</div>;
}

export function HubFooter({ lang }) {
    const footer = <SiteFooter />;
    return lang === 'en' ? footer : <div lang="en" className="contents">{footer}</div>;
}
