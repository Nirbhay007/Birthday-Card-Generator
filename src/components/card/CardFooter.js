'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import ShareButtons from '@/components/ShareButtons';
import MonetizationSlot from '@/components/MonetizationSlot';
import TrackedLink from '@/components/site/TrackedLink';
import { track } from '@/lib/track';
import { getCardCopy } from '@/lib/occasionCopy';

const FOOTER_CTA_HREF = '/?utm_source=recipient&utm_medium=card&utm_campaign=post_card_cta#create';

/**
 * CardFooter({ page, ent })
 * Free cards: credit line, share row, the "Loved this surprise? Make one free"
 * box and the (optional) ad slot. Paid cards (ent.noPromo): a tiny credit and
 * the share row only. The breadcrumb lives here as small text.
 */
export default function CardFooter({ page, ent }) {
    const noPromo = !!(ent?.noPromo ?? page?.ent?.noPromo);
    const name = page?.recipientName || 'you';
    const sender = typeof page?.senderName === 'string' ? page.senderName.trim() : '';
    const copy = getCardCopy(page?.occasion, page?.cardLang);
    const birthday = copy.id === 'birthday';

    return (
        <footer className="mx-auto w-full max-w-xl pb-8 pt-4 text-center">
            {noPromo ? (
                <p className="bgc-muted m-0 mb-4 text-sm">
                    Made with{' '}
                    <Link href="/" className="font-semibold underline decoration-1 underline-offset-4" title="BirthdayGen - Free Birthday Website Maker">
                        BirthdayGen
                    </Link>
                </p>
            ) : (
                <p className="bgc-muted m-0 mb-4 text-sm">
                    Made with love using{' '}
                    <Link href="/" className="font-semibold underline decoration-1 underline-offset-4" title="BirthdayGen - Free Birthday Website Maker">
                        BirthdayGen
                    </Link>
                    {sender ? ` by ${sender}` : ''}
                </p>
            )}

            <ShareButtons
                pageId={page?.id}
                title={copy.shareTitle(page?.recipientName)}
                text={copy.shareText}
            />

            {!noPromo ? (
                <>
                    <div className="bgc-panel mt-8 rounded-3xl p-5 sm:p-6">
                        <p className="bgc-heading m-0 text-xl font-bold leading-snug">Loved this surprise? Make one free</p>
                        <p className="bgc-muted m-0 mx-auto mt-1.5 max-w-xs text-[15px]">
                            {copy.moment === 'candles' ? 'Photos, music and candles they can blow out. No signup.' : 'Photos, music and a moment to celebrate. No signup.'}
                        </p>
                        <TrackedLink
                            href={FOOTER_CTA_HREF}
                            event="recipient_create_click"
                            eventData={{ path: '/b/[id]' }}
                            onClick={() => track('recipient_footer_click', { path: '/b/[id]' })}
                            className="bgc-btn bgc-btn-accent mt-4 h-12 px-6 text-[15px]"
                        >
                            {birthday ? 'Create a free birthday card' : 'Create a free card'}
                            <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                        </TrackedLink>
                    </div>
                    <MonetizationSlot slotId={`card-footer-${page?.id}`} />
                </>
            ) : null}

            <nav aria-label="Breadcrumb" className="mt-5">
                <ol className="bgc-muted m-0 flex list-none items-center justify-center gap-1.5 p-0 text-xs">
                    <li><Link href="/" className="bgc-focus inline-flex min-h-[44px] items-center rounded px-2 underline-offset-4 hover:underline">Home</Link></li>
                    <li aria-hidden="true">/</li>
                    <li aria-current="page">Wish for {name}</li>
                </ol>
            </nav>
        </footer>
    );
}
