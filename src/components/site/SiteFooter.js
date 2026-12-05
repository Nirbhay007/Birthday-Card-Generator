import Link from 'next/link';
import { Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import SupportButton from '@/components/SupportButton';
import { WISH_CATEGORIES } from '@/lib/wishesData';
import { PLANS, PREMIERE_ENABLED, TRUST } from '@/lib/pricing';
import { OCCASION_CARDS_ENABLED, PARTY_LIVE } from '@/lib/features';
import { OCCASIONS, occasionHubPath, upcoming } from '@/lib/occasions';
import { LANDING_ENTRIES } from '@/content/landing/index.js';
import { getOccasionEntry } from '@/content/occasions/index.js';
import { isLive } from '@/content/schema.js';
import { LOCALES, landingPath } from '@/lib/i18n/locales';

// 44px tap targets on touch; a tighter 32px rhythm only for fine pointers.
const link = 'inline-flex min-h-[44px] items-center text-[15px] text-velvet-muted transition-colors duration-160 hover:text-velvet-ink fine:md:min-h-[32px]';

function Column({ title, label, children }) {
    return (
        <nav aria-label={label}>
            <h2 className="text-sm font-semibold text-velvet-ink">{title}</h2>
            <ul className="mt-3 flex flex-col">{children}</ul>
        </nav>
    );
}

const liveOccasion = (id) => isLive(getOccasionEntry('en', id));

/** The next three dated occasions that have a live hub (never a draft or a placeholder). */
function nextOccasions(now) {
    return upcoming(now, 40).filter(({ id }) => liveOccasion(id)).slice(0, 3);
}

/**
 * SiteFooter({ afterVelvet = false }): the velvet footer used on every
 * marketing page. Server component (the support button is its own small
 * client island). All links are route-safe (/#create, /#pricing…). Five
 * columns: Make (incl. Birthday Pass), See it first (demos, Teams), Wishes
 * and tools (with the Hindi and Hinglish pages once approved), Occasions (the
 * next three, all, Anniversary), Help (with the FAQ).
 *
 * afterVelvet: the page ends in a velvet room (the homepage's final CTA).
 * The footer then drops its own top candle glow, which would otherwise start
 * abruptly at the boundary as a light stripe, and keeps a hairline instead.
 */
export default function SiteFooter({ afterVelvet = false } = {}) {
    const now = new Date();
    const year = now.getFullYear();
    const coming = nextOccasions(now);
    const langs = [
        { id: 'hi', label: 'हिंदी शुभकामनाएं' },
        { id: 'hinglish', label: 'Hinglish wishes' },
    ].filter(({ id }) => isLive(LANDING_ENTRIES[id]));
    return (
        <footer
            data-site-footer=""
            className={cn('room-velvet text-velvet-ink', afterVelvet && 'room-velvet-flat border-t border-velvet-line')}
        >
            <div className="mx-auto max-w-6xl px-4 pb-10 pt-14 sm:px-6 lg:pt-16">
                <div className="grid gap-10 md:grid-cols-12">
                    <div className="md:col-span-4 lg:col-span-3">
                        <Link href="/" className="inline-flex min-h-[44px] items-center gap-2" aria-label="BirthdayGen home">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src="/icon.svg" alt="" width={28} height={28} className="h-7 w-7" loading="lazy" decoding="async" />
                            <span className="font-display text-lg font-extrabold tracking-[-0.02em]">BirthdayGen</span>
                        </Link>
                        <p className="mt-3 max-w-xs text-[15px] leading-relaxed text-velvet-muted text-pretty">
                            {OCCASION_CARDS_ENABLED
                                ? 'Surprise pages they open like a gift. Made for birthdays, ready for every celebration.'
                                : 'The free birthday website they open like a gift: their name, your words, photos, music and real candles. Made in India, shared on WhatsApp.'}
                        </p>
                        <div className="mt-4 text-sm text-velvet-muted empty:hidden">
                            <SupportButton variant="link" />
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 md:col-span-8 lg:col-span-9 lg:grid-cols-5">
                        <Column title="Make" label="Make a card">
                            <li><Link className={link} href="/#create">Create a card</Link></li>
                            <li><Link className={link} href="/#themes">Looks</Link></li>
                            <li><Link className={link} href="/#pricing">Pricing</Link></li>
                            {PREMIERE_ENABLED ? (
                                <li><Link className={link} href="/?plan=premiere#create">{PLANS.premiere.name}</Link></li>
                            ) : null}
                            <li><Link className={link} href="/pass" prefetch={false}>Birthday Pass</Link></li>
                            <li><Link className={link} href="/premium" prefetch={false}>{PLANS.universe.name}</Link></li>
                        </Column>

                        <Column title="See it first" label="See a demo or Teams">
                            {/* Sample cards with made-up names (noindex). Premiere is the headline plan. */}
                            {PREMIERE_ENABLED ? (
                                <li><Link className={link} href="/demo/premiere" prefetch={false}>Premiere demo</Link></li>
                            ) : null}
                            <li><Link className={link} href="/demo/vip" prefetch={false}>VIP demo</Link></li>
                            <li><Link className={link} href="/demo/popup" prefetch={false}>Pop-up card demo</Link></li>
                            {PREMIERE_ENABLED ? (
                                <li><Link className={link} href="/demo/plane" prefetch={false}>Paper plane demo</Link></li>
                            ) : null}
                            {PARTY_LIVE ? (
                                <li><Link className={link} href="/demo/group" prefetch={false}>Live party demo</Link></li>
                            ) : null}
                            <li><Link className={link} href="/teams">For teams</Link></li>
                        </Column>

                        <Column title="Wishes and tools" label="Birthday wishes and free tools">
                            {WISH_CATEGORIES.slice(0, 3).map((c) => (
                                <li key={c.slug}><Link className={link} href={`/wishes/${c.slug}`}>{c.navTitle} wishes</Link></li>
                            ))}
                            <li><Link className={link} href="/wishes">All wishes</Link></li>
                            <li><Link className={link} href="/ages">Milestone ages</Link></li>
                            {langs.map(({ id, label }) => (
                                <li key={id}><Link className={link} href={landingPath(id)} lang={LOCALES[id].htmlLang}>{label}</Link></li>
                            ))}
                            <li><Link className={link} href="/tools/age-calculator">Age calculator</Link></li>
                            <li><Link className={link} href="/tools/birthday-countdown">Birthday countdown</Link></li>
                        </Column>

                        <Column title="Occasions" label="Festivals and occasions">
                            {coming.map(({ id }) => (
                                <li key={id}><Link className={link} href={occasionHubPath(id)}>{OCCASIONS[id].name}</Link></li>
                            ))}
                            <li><Link className={link} href="/occasions">All occasions</Link></li>
                            {liveOccasion('anniversary') ? (
                                <li><Link className={link} href={occasionHubPath('anniversary')}>Anniversary</Link></li>
                            ) : null}
                        </Column>

                        <Column title="Help" label="Help and policies">
                            <li><Link className={link} href="/#faqs">FAQ</Link></li>
                            <li><Link className={link} href="/contact">Contact</Link></li>
                            <li><Link className={link} href="/refund-policy">Refund policy</Link></li>
                            <li><Link className={link} href="/terms">Terms</Link></li>
                            <li><Link className={link} href="/privacy">Privacy</Link></li>
                        </Column>
                    </div>
                </div>

                <div className="mt-12 flex flex-col gap-3 border-t border-velvet-line pt-6 text-sm text-velvet-muted sm:flex-row sm:items-center sm:justify-between">
                    <p className="inline-flex items-center gap-1.5">
                        <Lock size={14} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" />
                        UPI · Cards · Netbanking · {TRUST.secured}
                    </p>
                    <p>© {year} BirthdayGen. Made for the people you love.</p>
                </div>
            </div>
        </footer>
    );
}

export { SiteFooter };
