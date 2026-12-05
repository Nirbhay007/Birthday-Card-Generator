/**
 * Class names and the "Use in card" URL shared by the two wish-card
 * implementations: WishCard (a client island, used on /ages and the /wishes
 * index) and WishArticle (server markup for the hubs, wired by WishActions).
 * Plain module, so both server and client files can import it.
 */

export const WISH_WRAP = 'hover-lift mb-4 break-inside-avoid rounded-card sm:mb-5';
export const WISH_ARTICLE = 'relative flex flex-col rounded-card border border-line bg-surface px-5 pb-4 pt-5 shadow-soft transition-[scale] duration-90 ease-expo active:[scale:0.99] motion-reduce:active:[scale:1] sm:px-6 sm:pt-6';
export const WISH_QUOTE_MARK = '-ml-0.5 select-none font-display text-[3.25rem] font-extrabold leading-[0.7] text-brand-600';
export const WISH_TAG = 'rounded-full bg-paper-2 px-2.5 py-1 text-xs font-medium leading-none text-muted';
export const WISH_TEXT = 'mt-3 whitespace-pre-line text-[1.0625rem] leading-[1.6] text-ink text-pretty';
export const WISH_FOOTER = 'mt-5 flex items-center justify-between gap-2 border-t border-line pt-4';
export const COPY_BASE = 'press inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-sm font-semibold';
export const COPY_IDLE = 'border-line-strong bg-surface text-ink hover:bg-paper-2';
export const COPY_DONE = 'border-success/30 bg-success/[0.06] text-success';
export const USE_LINK = 'press group/use inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-brand-50 px-4 text-sm font-semibold text-brand-700 hover:bg-brand-100';
export const USE_ARROW = 'transition-transform duration-160 ease-expo fine:group-hover/use:translate-x-0.5';

/** Pill link used for related hubs, switchers and jump lists. */
export const CHIP = 'press inline-flex min-h-[44px] items-center rounded-full border border-line-strong bg-surface px-4 text-sm font-medium text-ink hover:border-brand-200 hover:bg-brand-50';

/**
 * The create-flow URL of a wish: the wish text and the hub it came from.
 * `source` is a card source ('wishes/sister', 'hi/wishes/sister',
 * 'occasions/diwali'); the form reads both parameters (e2e/wishes.spec.js
 * depends on this shape).
 */
export function wishCardUrl(source, text) {
    return `/?wish=${encodeURIComponent(text)}${source ? `&from=${encodeURIComponent(source)}` : ''}#create`;
}
