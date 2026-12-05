import Link from 'next/link';
import { ChevronDown, Sparkles } from 'lucide-react';
import { getOccasionEntry } from '@/content/occasions/index.js';
import { isLive } from '@/content/schema.js';
import { MONTH_NAMES } from '@/lib/dateMaths';
import { OCCASIONS, OCCASION_IDS, inPromoWindow, nextOccurrence, occasionHubPath, upcoming } from '@/lib/occasions';
import OccasionSwitcherTracker from './OccasionSwitcherTracker';

const chip = 'press inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink transition-colors duration-160 hover:border-brand-300 hover:text-brand-700';

const isLiveHub = (id) => isLive(getOccasionEntry('en', id));

/** '25 Dec', or 'about 10 Mar' when the moon decides. */
function dateLabel(id, now) {
    const next = nextOccurrence(id, now);
    if (!next) return '';
    const [, m, d] = next.date.split('-').map(Number);
    return `${next.approx ? 'about ' : ''}${d} ${MONTH_NAMES[m - 1].slice(0, 3)}`;
}

function Group({ title, ids, now, dated = false }) {
    if (!ids.length) return null;
    return (
        <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-subtle">{title}</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
                {ids.map((id) => (
                    <li key={id}>
                        <Link href={occasionHubPath(id)} data-occasion={id} className={chip}>
                            {OCCASIONS[id].name}
                            {dated ? <span className="font-normal text-muted">{dateLabel(id, now)}</span> : null}
                        </Link>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/**
 * OccasionSwitcher({ now }): "Celebrating something else?", under the
 * homepage's trust list. A server <details>, so every link is in the HTML for
 * crawlers; only a hidden tracker is client code. Birthday stays the hero:
 * this is a quiet disclosure, with at most one chip ("Christmas cards are
 * here") while an occasion is inside its promo window.
 *
 * Only occasions with a live (approved) hub are linked; with none it renders
 * nothing. The page renders it only while OCCASION_CARDS_ENABLED is on (the
 * hubs themselves exist either way, but the claim is about cards).
 * Groups: Coming up (next three dated) / Festivals and days / Life moments.
 */
export default function OccasionSwitcher({ now = new Date() }) {
    const live = OCCASION_IDS.filter(isLiveHub);
    if (!live.length) return null;

    const comingUp = upcoming(now, 40).map((o) => o.id).filter((id) => live.includes(id)).slice(0, 3);
    const festivals = live
        .filter((id) => OCCASIONS[id].when && !comingUp.includes(id))
        .sort((a, b) => (nextOccurrence(a, now)?.date || '').localeCompare(nextOccurrence(b, now)?.date || ''));
    const life = live.filter((id) => !OCCASIONS[id].when);
    const here = inPromoWindow(now).find((o) => live.includes(o.id));

    return (
        <div data-occasion-switcher="" className="mt-4">
            <OccasionSwitcherTracker />
            {here ? (
                <Link href={occasionHubPath(here.id)} data-occasion={here.id} className={`${chip} mb-2 border-brand-200 bg-brand-50 text-brand-700`}>
                    <Sparkles size={14} strokeWidth={1.75} aria-hidden="true" />
                    {OCCASIONS[here.id].name} cards are here
                </Link>
            ) : null}
            <details className="group">
                <summary className="inline-flex min-h-[44px] cursor-pointer list-none items-center gap-1.5 text-[15px] font-semibold text-ink underline decoration-ink/25 decoration-1 underline-offset-4 hover:decoration-ink [&::-webkit-details-marker]:hidden">
                    Celebrating something else?
                    <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" className="transition-transform duration-240 ease-expo group-open:rotate-180" />
                </summary>
                <div className="mt-2 flex flex-col gap-4 rounded-card border border-line bg-surface p-4 sm:p-5">
                    <Group title="Coming up" ids={comingUp} now={now} dated />
                    <Group title="Festivals and days" ids={festivals} now={now} />
                    <Group title="Life moments" ids={life} now={now} />
                </div>
            </details>
        </div>
    );
}

export { OccasionSwitcher };
