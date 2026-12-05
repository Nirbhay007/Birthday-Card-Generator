'use client';

import { useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, Check, Copy, LifeBuoy, Plus } from 'lucide-react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import VelvetHero from '@/components/site/VelvetHero';
import Breadcrumbs from '@/components/site/Breadcrumbs';
import { passUrl } from '@/lib/passClient';
import { buildBirthdayCalendar, formatLongDate, REMINDER_DAYS, upcomingBirthdays } from '@/lib/passCalendar';
import { supportWhatsAppUrl } from '@/lib/supportContact';
import { usePrice } from '@/hooks/usePrice';
import { BuyBox } from './PassBuyer';
import UseOnCard from './UseOnCard';

const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'Your Birthday Pass', url: '/pass' },
];

function Meter({ used, limit, expiresAt, expired }) {
    const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    return (
        <div className="mt-6 max-w-md">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-velvet-muted">
                <span className="tabular-nums">{used} of {limit} cards used</span>
                <span>{expired ? 'Ended' : 'Valid until'} {formatLongDate(expiresAt)}</span>
            </div>
            <div
                role="progressbar"
                aria-label="Cards used on your Birthday Pass"
                aria-valuemin={0}
                aria-valuemax={limit}
                aria-valuenow={used}
                className="mt-2 h-2.5 overflow-hidden rounded-full bg-velvet-ink/15"
            >
                <div className="h-full rounded-full bg-gold-400" style={{ width: `${pct}%` }} />
            </div>
        </div>
    );
}

function LinkBox({ passKey, fresh, testMode }) {
    const id = useId();
    const [copied, setCopied] = useState(false);
    const url = typeof window !== 'undefined' ? `${window.location.origin}${passUrl(passKey)}` : passUrl(passKey);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2200);
        } catch {
            toast({ title: 'Could not copy the link', description: 'Press and hold the link above to copy it.', tone: 'neutral', durationMs: 6000 });
        }
    };

    return (
        <section aria-labelledby={id} className="rounded-card border border-line bg-surface p-5 shadow-soft sm:p-6">
            <h2 id={id} className="font-display text-xl font-bold text-ink">Your private pass link</h2>
            <p className="mt-1 text-[15px] leading-relaxed text-muted text-pretty">
                {fresh && !testMode ? 'A copy is on its way to your email. Save this link too: it is how you get back to your pass on any phone. ' : 'This link is how you get back to your pass on any phone. '}
                Keep it to yourself: anyone who has it can use the cards left on your pass.
            </p>
            <p className="mt-3 select-all break-all rounded-xl border border-line bg-paper-2 px-3.5 py-2.5 font-mono text-[13px] text-muted">{url}</p>
            <Button
                variant="secondary"
                className="mt-3"
                onClick={copy}
                leading={copied ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={16} strokeWidth={1.75} aria-hidden="true" />}
            >
                {copied ? 'Link copied' : 'Copy link'}
            </Button>
        </section>
    );
}

function Birthdays({ cards }) {
    const id = useId();
    // Lazy state: "today" is read once per page view, not on every render.
    const [now] = useState(() => new Date());
    const { dated, undated } = useMemo(() => upcomingBirthdays(cards, now), [cards, now]);

    const download = () => {
        const ics = buildBirthdayCalendar(cards, { origin: window.location.origin, now });
        if (!ics) return;
        const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'birthdays.ics';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    };

    return (
        <section aria-labelledby={id} className="rounded-card border border-line bg-surface p-5 shadow-soft sm:p-6">
            <h2 id={id} className="font-display text-xl font-bold text-ink">Birthdays on your pass</h2>

            {!cards.length ? (
                <>
                    <p className="mt-2 text-[15px] leading-relaxed text-muted text-pretty">
                        No cards yet. Make a card, open its upgrade step and tap Use my Birthday Pass. It shows up here with its birthday.
                    </p>
                    <Button as="link" href="/#create" variant="secondary" className="mt-3" leading={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}>
                        Make a card
                    </Button>
                </>
            ) : (
                <>
                    <ul className="mt-3 divide-y divide-line">
                        {dated.map((item) => (
                            <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                                <div className="min-w-0">
                                    <p className="truncate text-[15px] font-semibold text-ink">{item.name}</p>
                                    <p className="text-sm text-muted">{item.dayMonth} · <span className="tabular-nums">{item.away}</span></p>
                                </div>
                                <Link
                                    href={`/b/${encodeURIComponent(item.id)}`}
                                    className="press inline-flex min-h-[44px] shrink-0 items-center px-2 text-sm font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
                                >
                                    Open card
                                </Link>
                            </li>
                        ))}
                        {undated.map((item) => (
                            <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                                <div className="min-w-0">
                                    <p className="truncate text-[15px] font-semibold text-ink">{item.name}</p>
                                    <p className="text-sm text-muted">No birthday date on this card</p>
                                </div>
                                <Link
                                    href={`/b/${encodeURIComponent(item.id)}`}
                                    className="press inline-flex min-h-[44px] shrink-0 items-center px-2 text-sm font-semibold text-ink underline decoration-ink/30 underline-offset-4 hover:decoration-ink"
                                >
                                    Open card
                                </Link>
                            </li>
                        ))}
                    </ul>
                    {dated.length ? (
                        <>
                            <Button variant="secondary" className="mt-3" onClick={download} leading={<CalendarPlus size={16} strokeWidth={1.75} aria-hidden="true" />}>
                                Add to my calendar (.ics)
                            </Button>
                            <p className="mt-2 text-sm leading-snug text-muted text-pretty">
                                A calendar file with every dated birthday above, repeating each year, with a reminder {REMINDER_DAYS} days before at 9:00 AM. The reminder comes from your own calendar app. Open the file on your phone to add it; add it again later to pick up new cards.
                            </p>
                        </>
                    ) : null}
                </>
            )}
        </section>
    );
}

/**
 * PassHolder({ passKey, status, cardId, fresh, testMode, onUsed, onBought })
 *
 * The /pass page for someone with a pass: how many cards are left and until
 * when, the one-tap "use it on this card" when they came from a card, their
 * birthdays with a calendar file, and their private link.
 *
 * A pass that has ended or is fully used still shows everything it did (the
 * cards keep Premiere) and offers a new one below.
 */
export default function PassHolder({ passKey, status, cardId = '', fresh = false, testMode = false, onUsed, onBought }) {
    const { upgrade } = usePrice();
    const quote = upgrade('pass', 'free');
    const help = supportWhatsAppUrl('Hi! I have a question about my Birthday Pass.');
    const over = !status.valid || status.remaining <= 0;

    let title = 'Your Birthday Pass';
    let lede = `${status.remaining} of ${status.limit} cards left. Valid until ${formatLongDate(status.expiresAt)}.`;
    if (status.expired) {
        lede = `Your pass ended on ${formatLongDate(status.expiresAt)}. Cards you used it on keep Premiere. New cards will not get it.`;
    } else if (status.remaining <= 0) {
        lede = `All ${status.limit} cards are used. Those cards keep Premiere.`;
    }
    if (fresh) {
        title = 'Your Birthday Pass is ready';
        lede = `Premiere is yours for ${status.limit} cards, until ${formatLongDate(status.expiresAt)}.${testMode ? ' Test mode: no money moved.' : ''}`;
    }

    return (
        <>
            <VelvetHero
                headingId="pass-title"
                glow="candle"
                breadcrumbs={<Breadcrumbs items={CRUMBS} tone="velvet" />}
                eyebrow="Birthday Pass"
                title={title}
                lede={lede}
            >
                <Meter used={status.used} limit={status.limit} expiresAt={status.expiresAt} expired={status.expired} />
            </VelvetHero>

            <div className="mx-auto flex max-w-3xl flex-col gap-5 px-4 py-10 sm:px-6 sm:py-14">
                {cardId ? <UseOnCard cardId={cardId} passKey={passKey} status={status} onUsed={onUsed} /> : null}

                {!cardId && !over ? (
                    <section aria-labelledby="pass-next" className="rounded-card border border-line bg-paper-2 p-5 sm:p-6">
                        <h2 id="pass-next" className="font-display text-xl font-bold text-ink">Use it on a card</h2>
                        <p className="mt-1 text-[15px] leading-relaxed text-muted text-pretty">
                            Open the upgrade step of any card you made, on the phone that made it, and tap Use my Birthday Pass. Premiere switches on in a moment, on the same link.
                        </p>
                        <Button as="link" href="/#create" variant="secondary" className="mt-3" leading={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}>
                            Make a new card
                        </Button>
                    </section>
                ) : null}

                <Birthdays cards={status.cards || []} />
                <LinkBox passKey={passKey} fresh={fresh} testMode={testMode} />

                {over ? (
                    <section aria-labelledby="pass-again" className="flex flex-col gap-4">
                        <h2 id="pass-again" className="font-display text-xl font-bold text-ink">
                            {status.expired ? 'Get a new Birthday Pass' : 'Need more cards?'}
                        </h2>
                        <p className="text-[15px] leading-relaxed text-muted text-pretty">
                            {`A new pass is ${quote?.label || ''} and starts the day you pay. Cards on your old pass are not affected.`}
                        </p>
                        <BuyBox onSuccess={onBought} headingLevel={3} emphasis={false} />
                    </section>
                ) : null}

                <p className="text-sm leading-snug text-muted">
                    <LifeBuoy size={16} strokeWidth={1.75} aria-hidden="true" className="mr-1.5 inline align-text-bottom" />
                    Something not right?{' '}
                    {help ? (
                        <a href={help} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline underline-offset-4">Message us on WhatsApp</a>
                    ) : (
                        <Link href="/contact" className="font-semibold text-ink underline underline-offset-4">Contact us</Link>
                    )}
                    .
                </p>
            </div>
        </>
    );
}

export { PassHolder };
