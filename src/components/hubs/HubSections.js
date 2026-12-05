import { ui } from '@/lib/i18n/ui';
import { hubCopy, wishLabels } from './hubCopy';
import WishActions from './WishActions';
import WishArticle from './WishArticle';
import { CHIP } from './wishStyles';

const LAZY = '[content-visibility:auto] [contain-intrinsic-size:auto_1400px]';

/**
 * HubSections({ lang, sections, source, showUse = true, hrefFor, trackEvent, trackLabel, help, labelOverrides, className })
 *
 * The wishes of a hub, one block per tone section (title, optional register
 * for Hindi and Hinglish, the wishes in two columns), behind a jump list. One
 * client island (WishActions) wires every Copy and Use-in-card button.
 *   source      the card source of this hub ('wishes/sister', 'hi/wishes/sister', 'occasions/diwali')
 *   showUse     false hides Use in card (occasion hubs while occasion cards are off)
 *   hrefFor     (wish) => href replacing the card-maker link (the anniversary letter)
 *   help        the line above the list (defaults to the language's standard one)
 *   labelOverrides  { use, turnIntoCard } replacing the button and toast-action text
 *   className   replaces the wrapper's spacing and top border
 * Sections after the first use content-visibility so a 60-wish hub paints fast.
 */
export default function HubSections({ lang, sections, source, showUse = true, hrefFor, trackEvent, trackLabel, help, labelOverrides, className }) {
    const s = ui(lang);
    const copy = hubCopy(lang);
    const labels = { ...wishLabels(lang), ...labelOverrides };
    const jump = sections.length > 1;
    // Index of each section's first wish in the whole list: only the first few get the reveal.
    const starts = sections.reduce((acc, section, i) => [...acc, i === 0 ? 0 : acc[i - 1] + sections[i - 1].wishes.length], []);

    return (
        <div id="wishes" className={className || 'scroll-mt-24 border-t border-line pb-4 pt-10 sm:pt-14'}>
            <p className="max-w-2xl text-[15px] text-muted text-pretty">
                {help || (showUse ? copy.wishesHelp : copy.wishesHelpCopyOnly)}
            </p>
            {jump ? (
                <nav aria-label={copy.jumpTo} className="mt-5">
                    <ul className="flex flex-wrap gap-2">
                        {sections.map((section) => (
                            <li key={section.id}>
                                <a href={`#s-${section.id}`} className={CHIP}>{section.title}</a>
                            </li>
                        ))}
                    </ul>
                </nav>
            ) : null}
            <WishActions labels={labels}>
                {sections.map((section, i) => (
                    <section
                        key={section.id}
                        id={`s-${section.id}`}
                        aria-labelledby={`s-${section.id}-title`}
                        className={`scroll-mt-24 pt-10 sm:pt-12 ${i > 0 ? LAZY : ''}`}
                    >
                        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                            <h2 id={`s-${section.id}-title`} className="font-display text-display-m text-ink text-balance">
                                {section.title}
                            </h2>
                            {section.register ? (
                                <span className="rounded-full bg-paper-2 px-2.5 py-1 text-xs font-medium leading-none text-muted">
                                    {s.registers[section.register]}
                                </span>
                            ) : null}
                        </div>
                        <div className="mt-6 md:columns-2 md:gap-5">
                            {section.wishes.map((wish, j) => {
                                const index = starts[i] + j;
                                return (
                                    <WishArticle
                                        key={wish.id}
                                        wish={wish}
                                        source={source}
                                        labels={labels}
                                        showUse={showUse}
                                        useHref={hrefFor ? hrefFor(wish) : undefined}
                                        trackEvent={trackEvent}
                                        trackLabel={trackLabel}
                                        revealIndex={index < 8 ? (index < 4 ? 0 : 1) : undefined}
                                    />
                                );
                            })}
                        </div>
                    </section>
                ))}
            </WishActions>
        </div>
    );
}
