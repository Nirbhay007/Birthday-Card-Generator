import { ArrowRight, Building2, Link2, Users } from 'lucide-react';
import { getBreadcrumbSchema, serializeJsonLd } from '@/lib/seo';
import SiteNav from '@/components/site/SiteNav';
import SiteFooter from '@/components/site/SiteFooter';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import VelvetHero from '@/components/site/VelvetHero';
import TrackedLink from '@/components/site/TrackedLink';
import TrustRow from '@/components/pricing/TrustRow';
import PageTransition from '@/components/ui/PageTransition';
import { Price } from '@/components/ui/Price';
import TeamsLeadForm from './TeamsLeadForm';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

const TITLE = 'Team Birthday Cards: One Card Everyone Signs | BirthdayGen for Teams';
const DESCRIPTION = 'A birthday card the whole team signs from one link. Colleagues add their wishes on their own phones, the birthday person opens one card. For HR, office managers and team leads.';

export const metadata = {
    title: { absolute: TITLE },
    description: DESCRIPTION,
    alternates: { canonical: '/teams' },
    robots: { index: true, follow: true },
    openGraph: {
        title: TITLE,
        description: DESCRIPTION,
        url: `${baseUrl}/teams`,
        siteName: 'BirthdayGen',
        type: 'website',
        images: [{ url: '/api/og?name=The+Team&theme=elegant', width: 1200, height: 630, alt: 'BirthdayGen for Teams' }],
    },
    twitter: {
        card: 'summary_large_image',
        title: TITLE,
        description: DESCRIPTION,
        images: ['/api/og?name=The+Team&theme=elegant'],
    },
};

const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'BirthdayGen for Teams', url: '/teams' },
];

const STEPS = [
    {
        icon: Building2,
        title: 'Make the card',
        body: 'Add your colleague’s name and birthday, pick a look, and make it a Group card.',
    },
    {
        icon: Link2,
        title: 'Share one link in the team chat',
        body: 'Everyone adds a wish from their own phone. No app, and nobody makes an account.',
    },
    {
        icon: Users,
        title: 'They open one card',
        body: 'Every wish sits on a wall inside the card. You can hide any wish with one tap before it goes out.',
    },
];

const AUDIENCES = [
    { title: 'HR and office managers', body: 'Birthdays without chasing people across six chats and a shared sheet.' },
    { title: 'Team leads', body: 'A card that looks like effort, for a colleague who will notice.' },
    { title: 'Remote and hybrid teams', body: 'It is a link, so it works in WhatsApp, Slack or email, wherever your team already talks.' },
];

export default function TeamsPage() {
    const breadcrumbs = getBreadcrumbSchema(baseUrl, CRUMBS);

    return (
        <>
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbs) }} />

            <div className="min-h-screen text-ink">
                <SiteNav current="teams" />

                <PageTransition>
                    <main id="main">
                        <VelvetHero
                            headingId="teams-title"
                            glow="candle"
                            breadcrumbs={<Breadcrumbs items={CRUMBS} tone="velvet" />}
                            eyebrow="BirthdayGen for Teams"
                            title="One birthday card the whole team signs"
                            lede="Colleagues add their wishes to the same link. The birthday person opens one card with every message on a wall, instead of scrolling through a dozen chats."
                            actions={
                                <>
                                    <TrackedLink
                                        href="/?plan=group#create"
                                        event="cta_click"
                                        eventData={{ label: 'teams_make_group' }}
                                        className="press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full bg-gold-400 px-7 text-base font-semibold text-ink hover:bg-gold-300"
                                    >
                                        Make a group card
                                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                                    </TrackedLink>
                                    <TrackedLink
                                        href="#team-lead"
                                        plain
                                        event="cta_click"
                                        eventData={{ label: 'teams_talk_to_us' }}
                                        className="press inline-flex min-h-[56px] items-center justify-center gap-2 rounded-full border border-velvet-ink/40 px-7 text-base font-semibold text-velvet-ink hover:bg-velvet-ink/10"
                                    >
                                        Tell us your team size
                                    </TrackedLink>
                                </>
                            }
                            footnote={
                                <p>
                                    Group card: <Price tier="group_card" className="font-semibold text-velvet-ink" /> per card, paid once. Make it free first, upgrade when it looks right.
                                </p>
                            }
                        />

                        <div className="mx-auto max-w-6xl px-4 sm:px-6">
                            <section aria-labelledby="teams-how" className="py-12 sm:py-20">
                                <div className="max-w-2xl">
                                    <h2 id="teams-how" className="font-display text-[clamp(1.75rem,1.25rem+2vw,2.5rem)] font-extrabold leading-[1.05] tracking-[-0.03em] text-ink text-balance">
                                        How a team card works
                                    </h2>
                                    <p className="mt-3 text-body-l text-muted text-pretty">
                                        Three steps, and none of them needs an account.
                                    </p>
                                </div>
                                <ol className="mt-8 grid gap-4 sm:gap-5 md:grid-cols-3">
                                    {STEPS.map((step, i) => {
                                        const Icon = step.icon;
                                        return (
                                            <li key={step.title} className="flex h-full flex-col gap-4 rounded-card border border-line bg-surface p-6 shadow-soft">
                                                <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                                                    <Icon size={22} strokeWidth={1.75} aria-hidden="true" />
                                                </span>
                                                <div>
                                                    <p className="text-sm font-semibold text-subtle">Step {i + 1}</p>
                                                    <h3 className="mt-1 font-display text-display-m text-ink">{step.title}</h3>
                                                    <p className="mt-2 text-[15px] leading-relaxed text-muted text-pretty">{step.body}</p>
                                                </div>
                                            </li>
                                        );
                                    })}
                                </ol>
                            </section>

                            <section aria-labelledby="teams-who" className="border-t border-line py-12 sm:py-16">
                                <h2 id="teams-who" className="font-display text-display-m text-ink text-balance">Who it is for</h2>
                                <ul className="mt-8 grid gap-4 md:grid-cols-3">
                                    {AUDIENCES.map((a) => (
                                        <li key={a.title} className="rounded-card border border-line bg-paper-2 p-6">
                                            <h3 className="font-display text-lg font-bold text-ink">{a.title}</h3>
                                            <p className="mt-2 text-[15px] leading-relaxed text-muted text-pretty">{a.body}</p>
                                        </li>
                                    ))}
                                </ul>
                            </section>

                            <section aria-labelledby="teams-price" className="border-t border-line py-12 sm:py-16">
                                <div className="grid items-start gap-8 lg:grid-cols-12">
                                    <div className="lg:col-span-6">
                                        <h2 id="teams-price" className="font-display text-display-m text-ink text-balance">
                                            What it costs
                                        </h2>
                                        <p className="mt-4 text-body-l text-ink text-pretty">
                                            A Group card is <Price tier="group_card" className="font-semibold" /> per birthday, paid once. Already on VIP or Premiere? You pay only the difference.
                                        </p>
                                        <p className="mt-4 max-w-prose text-[15px] leading-relaxed text-muted text-pretty">
                                            Many birthdays a year? Bulk and annual plans for teams are not on the price list yet. Tell us your team size and we will come back with something that fits.
                                        </p>
                                    </div>
                                    <div className="lg:col-span-6">
                                        <TrustRow tone="paper" />
                                    </div>
                                </div>
                            </section>

                            <section id="team-lead" aria-labelledby="teams-lead-title" className="scroll-mt-24 border-t border-line py-12 sm:py-16">
                                <div className="grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
                                    <div className="lg:col-span-5">
                                        <h2 id="teams-lead-title" className="font-display text-display-m text-ink text-balance">
                                            Tell us about your team
                                        </h2>
                                        <p className="mt-3 text-[15px] leading-relaxed text-muted text-pretty">
                                            A few lines is plenty. A person at BirthdayGen reads it and replies, usually within a day.
                                        </p>
                                    </div>
                                    <div className="lg:col-span-7">
                                        <TeamsLeadForm />
                                    </div>
                                </div>
                            </section>
                        </div>
                    </main>
                </PageTransition>

                <SiteFooter />
            </div>
        </>
    );
}
