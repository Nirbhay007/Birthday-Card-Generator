import Link from 'next/link';
import { cn } from '@/lib/utils';
import { supportWhatsAppNumber } from '@/lib/supportContact';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import PageTransition from '@/components/ui/PageTransition';

export const LEGAL_UPDATED = '1 December 2026';

/**
 * Support channels come from env only (never invented here):
 *   NEXT_PUBLIC_SUPPORT_WHATSAPP  digits; a bare 10-digit Indian mobile gets the 91 country code
 *   NEXT_PUBLIC_SUPPORT_EMAIL     optional
 * Shared by /contact and /refund-policy so the copy only names channels that exist.
 */
export function supportWhatsApp() {
    return supportWhatsAppNumber();
}

export function supportEmail() {
    const email = String(process.env.NEXT_PUBLIC_SUPPORT_EMAIL || '').trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

/** 'on WhatsApp or by email' | 'on WhatsApp' | 'by email' | '' */
export function supportChannelsPhrase() {
    const wa = !!supportWhatsApp();
    const email = !!supportEmail();
    if (wa && email) return 'on WhatsApp or by email';
    if (wa) return 'on WhatsApp';
    if (email) return 'by email';
    return '';
}

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';
// The site's default share image (same as the root layout's).
const LEGAL_OG_IMAGE = '/api/og?name=Friend&theme=fun';

/**
 * legalMetadata({ title, description, shareDescription, path })
 *
 * Full metadata for a legal page: canonical, robots, and its own Open Graph
 * and Twitter cards with an image. Without `twitter` a page inherits the
 * homepage's title and description from the root layout, and an `openGraph`
 * object without `images` drops the root image, so a shared /refund-policy
 * link would unfurl as the homepage with no picture.
 */
export function legalMetadata({ title, description, shareDescription = description, path }) {
    const shareTitle = `${title} | BirthdayGen`;
    const image = { url: LEGAL_OG_IMAGE, width: 1200, height: 630, alt: `BirthdayGen: ${title}` };
    return {
        title,
        description,
        alternates: { canonical: path },
        robots: { index: true, follow: true },
        openGraph: {
            title: shareTitle,
            description: shareDescription,
            url: `${SITE_URL}${path}`,
            siteName: 'BirthdayGen',
            type: 'website',
            images: [image],
        },
        twitter: {
            card: 'summary_large_image',
            title: shareTitle,
            description: shareDescription,
            images: [LEGAL_OG_IMAGE],
        },
    };
}

export const LEGAL_PAGES = [
    { id: 'privacy', href: '/privacy', label: 'Privacy' },
    { id: 'terms', href: '/terms', label: 'Terms' },
    { id: 'refund-policy', href: '/refund-policy', label: 'Refunds' },
    { id: 'contact', href: '/contact', label: 'Contact' },
];

// Readable long-form text without a typography plugin. Rules target the
// direct children of the prose column (and links inside paragraphs and list
// items), so page bodies stay plain <h2>/<p>/<ul> while embedded components
// (contact cards, buttons) keep their own styles.
const PROSE = cn(
    'text-[1.0625rem] leading-[1.7] text-ink-2',
    '[&>h2]:mt-12 [&>h2]:scroll-mt-24 [&>h2]:font-display [&>h2]:text-[1.5rem] [&>h2]:font-bold [&>h2]:leading-tight [&>h2]:tracking-[-0.02em] [&>h2]:text-ink [&>h2]:text-balance',
    '[&>h3]:mt-8 [&>h3]:font-display [&>h3]:text-lg [&>h3]:font-bold [&>h3]:text-ink',
    '[&>p]:mt-4 [&>p]:text-pretty',
    '[&>ul]:mt-4 [&>ul]:list-disc [&>ul]:space-y-2.5 [&>ul]:pl-5 [&>ul>li::marker]:text-brand-600',
    '[&>ol]:mt-4 [&>ol]:list-decimal [&>ol]:space-y-2.5 [&>ol]:pl-5 [&>ol>li::marker]:font-semibold [&>ol>li::marker]:text-brand-600',
    '[&_li]:pl-1 [&_li]:text-pretty',
    '[&_strong]:font-semibold [&_strong]:text-ink',
    '[&_p_a]:font-medium [&_p_a]:text-brand-700 [&_p_a]:underline [&_p_a]:decoration-brand-200 [&_p_a]:underline-offset-4 [&_p_a:hover]:decoration-brand-700',
    '[&_li_a]:font-medium [&_li_a]:text-brand-700 [&_li_a]:underline [&_li_a]:decoration-brand-200 [&_li_a]:underline-offset-4 [&_li_a:hover]:decoration-brand-700',
);

/**
 * LegalLayout({ current, title, intro, children })
 *
 * Shared shell for /privacy, /terms, /refund-policy and /contact: SiteNav
 * (current = 'legal'), a quiet tab row between the four pages, the h1, the
 * "Last updated" line, a max-w-2xl prose column and SiteFooter. Server component.
 */
export default function LegalLayout({ current, title, intro, children }) {
    return (
        <div className="min-h-screen text-ink">
            <SiteNav current="legal" />
            <PageTransition>
                <main id="main" className="mx-auto max-w-6xl px-4 pb-20 sm:px-6 sm:pb-28">
                    <div className="mx-auto max-w-2xl">
                        <nav aria-label="Policies and help" className="pt-4 sm:pt-8">
                            <ul className="-mx-1 flex flex-wrap gap-1">
                                {LEGAL_PAGES.map((p) => {
                                    const active = p.id === current;
                                    return (
                                        <li key={p.id}>
                                            <Link
                                                href={p.href}
                                                aria-current={active ? 'page' : undefined}
                                                className={cn(
                                                    'press inline-flex min-h-[44px] items-center rounded-full px-4 text-sm font-medium',
                                                    active ? 'bg-ink text-white' : 'text-muted hover:bg-ink/5 hover:text-ink',
                                                )}
                                            >
                                                {p.label}
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                        </nav>

                        <header className="border-b border-line pb-8 pt-8 sm:pt-12">
                            <h1 className="font-display text-display-l text-ink text-balance">{title}</h1>
                            <p className="mt-4 text-sm text-subtle">
                                Last updated <time dateTime="2026-12-01">{LEGAL_UPDATED}</time>
                            </p>
                            {intro ? <p className="mt-6 text-body-l text-muted text-pretty">{intro}</p> : null}
                        </header>

                        <div className={cn('pt-2', PROSE)}>{children}</div>
                    </div>
                </main>
            </PageTransition>
            <SiteFooter />
        </div>
    );
}

export { LegalLayout };
