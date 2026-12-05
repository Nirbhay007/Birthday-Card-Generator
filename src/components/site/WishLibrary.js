import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Flower2, Gem, Glasses, Heart, Languages, Laugh, Sparkles, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { WISH_CATEGORIES } from '@/lib/wishesData';
import { AGE_PAGES } from '@/lib/ageWishesData';
import { LANDING_ENTRIES } from '@/content/landing/index.js';
import { listWishEntries } from '@/content/wishes/index.js';
import { entryWishes, isLive } from '@/content/schema.js';
import styles from '@/app/page.module.css';

const FEATURED = [
    { slug: 'best-friend', icon: Users },
    { slug: 'mom', icon: Flower2 },
    { slug: 'dad', icon: Glasses },
    { slug: 'husband', icon: Heart },
    { slug: 'wife', icon: Gem },
    { slug: 'sister', icon: Sparkles },
    { slug: 'funny', icon: Laugh },
];
// The eighth card is the Hindi page once /hi is approved; until then another English collection.
const FALLBACK = { slug: 'girlfriend', icon: Heart };

function sampleLine(text) {
    return text.length > 120 ? `${text.slice(0, 117).trimEnd()}…` : text;
}

/** The /hi card (all live Hindi wishes), or null while the page is a draft. */
function hindiCard() {
    if (!isLive(LANDING_ENTRIES.hi)) return null;
    const wishes = listWishEntries('hi', { live: true }).flatMap((entry) => entryWishes(entry));
    if (!wishes.length) return null;
    return { key: 'hi', href: '/hi', icon: Languages, lang: 'hi', title: 'हिंदी शुभकामनाएं', count: wishes.length, sample: wishes[0].text };
}

function englishCard({ slug, icon }, cat) {
    return { key: slug, href: `/wishes/${slug}`, icon, title: `${cat.navTitle} wishes`, count: cat.wishes.length, sample: cat.wishes?.[0]?.text || cat.shortDescription || '' };
}

/**
 * Wish library (SEO hub links, server-rendered and crawlable): 8 featured
 * collections as rich cards, a chip row with every other collection, and the
 * milestone-age chips. Counts and the age range are derived from the data.
 */
/**
 * Split the chips into three consecutive rows of near-equal width (the
 * split that minimises the widest row, by an estimate of each chip's width:
 * 14px text, 16px side padding, 8px gap), so on phones each row packs
 * tightly instead of sharing grid columns sized by the widest chip.
 */
function chipRows(list) {
    const widths = list.map((c) => Array.from(c.navTitle || '').length * 7.25 + 42);
    const sum = (a, b) => widths.slice(a, b).reduce((t, w) => t + w, 0);
    const n = list.length;
    if (n < 3) return [list];
    let best = null;
    for (let i = 1; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
            const widest = Math.max(sum(0, i), sum(i, j), sum(j, n));
            if (!best || widest < best.widest) best = { i, j, widest };
        }
    }
    return [list.slice(0, best.i), list.slice(best.i, best.j), list.slice(best.j)];
}

export default function WishLibrary() {
    const bySlug = new Map(WISH_CATEGORIES.map((c) => [c.slug, c]));
    const hindi = hindiCard();
    const picks = [...FEATURED, ...(hindi ? [] : [FALLBACK])].filter((f) => bySlug.has(f.slug));
    const featured = [...picks.map((f) => englishCard(f, bySlug.get(f.slug))), ...(hindi ? [hindi] : [])];
    const featuredSlugs = new Set(picks.map((f) => f.slug));
    const rest = WISH_CATEGORIES.filter((c) => !featuredSlugs.has(c.slug));
    const wishCount = WISH_CATEGORIES.reduce((n, c) => n + c.wishes.length, 0);
    const ages = [...AGE_PAGES].sort((a, b) => Number(a.age) - Number(b.age));
    const ageRange = ages.length ? `${ages[0].navTitle} to ${ages[ages.length - 1].navTitle}` : '';

    return (
        <section aria-labelledby="wishes-title" className={cn('py-16 lg:py-24', styles.deferred, styles.deferWishes)}>
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div className="max-w-2xl">
                        <h2 id="wishes-title" className="font-display text-display-l text-balance text-ink">
                            Never stare at a blank message box again
                        </h2>
                        <p className="mt-4 text-body-l text-muted text-pretty">
                            {wishCount} wishes, written for the exact person. Copy one, or use it in your card in one tap.
                        </p>
                    </div>
                    <Link href="/wishes" className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 text-[15px] font-semibold text-brand-700 underline decoration-brand-200 decoration-1 underline-offset-4 hover:decoration-brand-600">
                        All birthday wishes <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
                    </Link>
                </div>

                <ul className="mt-8 grid grid-cols-2 gap-3 lg:mt-10 lg:grid-cols-4 lg:gap-4">
                    {featured.map(({ key, href, icon: Icon, lang, title, count, sample }) => (
                        <li key={key}>
                            <Link
                                href={href}
                                className="hover-lift group flex h-full flex-col rounded-[20px] border border-line bg-surface p-4 sm:p-5"
                            >
                                <span className="flex items-center justify-between">
                                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-50 text-brand-600 sm:h-10 sm:w-10">
                                        <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
                                    </span>
                                    <ArrowUpRight size={18} strokeWidth={1.75} aria-hidden="true" className="text-subtle transition-colors duration-160 group-hover:text-brand-600" />
                                </span>
                                <h3 lang={lang} className="mt-3 font-display text-lg font-bold leading-tight tracking-[-0.01em] text-ink sm:mt-4 sm:text-xl">{title}</h3>
                                <p className="mt-0.5 text-sm text-subtle">{count} wishes</p>
                                <p lang={lang} className="mt-2 line-clamp-2 text-sm leading-relaxed text-muted sm:mt-3 sm:line-clamp-3">“{sampleLine(sample)}”</p>
                            </Link>
                        </li>
                    ))}
                </ul>

                <div className="mt-10 lg:mt-12">
                    <div className="flex items-baseline justify-between gap-4">
                        <h3 className="font-display text-xl font-bold tracking-[-0.01em] text-ink">All {WISH_CATEGORIES.length} collections</h3>
                        <p className="text-sm text-subtle sm:hidden">Swipe for more</p>
                    </div>
                    {/* Phones: three tightly packed rows that scroll together
                        (the end padding is wider than the 40px edge fade, so
                        the last chip is crisp at the end). From sm the rows
                        dissolve (display: contents) into one wrapping list. */}
                    <div className="no-scrollbar -mx-4 mt-4 overflow-x-auto [mask-image:linear-gradient(to_right,#000_calc(100%-40px),transparent)] sm:mx-0 sm:overflow-visible sm:[mask-image:none]">
                        <div className="flex w-max flex-col gap-2 pl-4 pr-12 sm:w-auto sm:flex-row sm:flex-wrap sm:px-0">
                            {chipRows(rest).map((row) => (
                                <ul key={row[0].slug} className="flex gap-2 sm:contents">
                                    {row.map((c) => (
                                        <li key={c.slug}>
                                            <Link
                                                href={`/wishes/${c.slug}`}
                                                className="press inline-flex h-11 items-center whitespace-nowrap rounded-full border border-line bg-surface px-4 text-sm font-medium text-ink transition-colors duration-160 hover:border-brand-300 hover:text-brand-700"
                                            >
                                                {c.navTitle}
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="mt-12">
                    <h3 className="font-display text-xl font-bold tracking-[-0.01em] text-ink">Milestone birthdays</h3>
                    <p className="mt-1.5 text-[15px] text-muted">{ageRange}. Words written for the exact moment.</p>
                    <ul className="mt-4 flex flex-wrap gap-2">
                        {ages.map((a) => (
                            <li key={a.age}>
                                <Link
                                    href={`/ages/${a.age}`}
                                    aria-label={`${a.navTitle} birthday wishes`}
                                    className="press inline-flex h-11 min-w-[56px] items-center justify-center rounded-full border border-line bg-surface px-4 text-sm font-semibold tabular-nums text-ink transition-colors duration-160 hover:border-brand-300 hover:text-brand-700"
                                >
                                    {a.navTitle}
                                </Link>
                            </li>
                        ))}
                        <li>
                            <Link
                                href="/ages"
                                className="press inline-flex h-11 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-semibold text-paper transition-colors duration-160 hover:bg-ink-2"
                            >
                                All ages <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
                            </Link>
                        </li>
                    </ul>
                </div>
            </div>
        </section>
    );
}

export { WishLibrary };
