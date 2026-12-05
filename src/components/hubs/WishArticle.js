import { ArrowRight, Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
    COPY_BASE, COPY_IDLE, USE_ARROW, USE_LINK, WISH_ARTICLE, WISH_FOOTER, WISH_QUOTE_MARK, WISH_TAG, WISH_TEXT, WISH_WRAP,
    wishCardUrl,
} from './wishStyles';

/**
 * WishArticle({ wish: { id, text, tags }, source, labels, useHref, trackEvent, trackLabel,
 *               showUse = true, revealIndex })
 *
 * Server markup of one wish; the data-* attributes are what WishActions (the
 * island around the whole list) listens for. `source` is a card source
 * ('wishes/sister', 'hi/wishes/sister', 'occasions/diwali'); useHref replaces
 * the card-maker link (the anniversary page sends wishes into a love letter).
 * showUse false leaves Copy alone (an occasion hub while occasion cards are off).
 */
export default function WishArticle({ wish, source, labels, useHref, trackEvent, trackLabel, showUse = true, revealIndex }) {
    const href = useHref || wishCardUrl(source, wish.text);
    const tags = Array.isArray(wish.tags) ? wish.tags.slice(0, 2) : [];
    const reveal = Number.isFinite(revealIndex);

    return (
        <div
            data-reveal={reveal ? '' : undefined}
            style={reveal ? { '--i': Math.min(revealIndex, 5) } : undefined}
            className={WISH_WRAP}
        >
            <article data-wish="" className={WISH_ARTICLE}>
                <div className="flex items-start justify-between gap-3">
                    <span aria-hidden="true" className={WISH_QUOTE_MARK}>
                        &ldquo;
                    </span>
                    {tags.length > 0 ? (
                        <ul className="flex flex-wrap justify-end gap-1.5" aria-label={labels.tags}>
                            {tags.map((tag) => (
                                <li key={tag} className={WISH_TAG}>{tag}</li>
                            ))}
                        </ul>
                    ) : null}
                </div>

                <blockquote data-wish-text="" className={WISH_TEXT}>{wish.text}</blockquote>

                <div className={cn(WISH_FOOTER, !showUse && 'justify-start')}>
                    <button type="button" data-wish-copy="" aria-label={labels.copyAria} className={cn(COPY_BASE, COPY_IDLE)}>
                        <Copy data-icon="copy" size={16} strokeWidth={1.75} aria-hidden="true" />
                        <Check data-icon="check" size={16} strokeWidth={1.75} aria-hidden="true" className="hidden" />
                        <span data-wish-copy-label="" aria-live="polite">{labels.copy}</span>
                    </button>
                    {showUse ? (
                        <a
                            href={href}
                            rel="nofollow"
                            data-wish-use=""
                            data-track-event={trackEvent || undefined}
                            data-track-label={trackLabel || undefined}
                            className={USE_LINK}
                        >
                            <span>{labels.use}</span>
                            <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" className={USE_ARROW} />
                        </a>
                    ) : null}
                </div>
            </article>
        </div>
    );
}
