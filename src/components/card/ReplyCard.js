'use client';

import { useEffect } from 'react';
import { ArrowRight, MessageCircleHeart } from 'lucide-react';
import { track } from '@/lib/track';
import { writePrefill } from '@/lib/prefill';
import { getCardCopy } from '@/lib/occasionCopy';

export const REPLY_TEXT = 'I just blew out the candles on my birthday surprise. Thank you!';

// Where "make one back" lands: the generator, with the sender already typed in
// (the name travels in sessionStorage via writePrefill, never in the URL).
// `ref=reply` is first-touch attribution (card.source = "ref:reply").
const MAKE_BACK_HREF = '/?ref=reply#create';

// Relationships that read the same from both ends. The others (Mom, Boss,
// Son…) are not symmetric and gender is unknown, so they are left blank.
const SYMMETRIC_RELATIONSHIPS = ['Partner', 'Best Friend', 'Friend', 'Colleague'];

/** Session-guarded view event (bgen-viewonce:<event>). */
export function trackOnce(event, extra) {
    try {
        const key = `bgen-viewonce:${event}`;
        if (window.sessionStorage.getItem(key)) return;
        window.sessionStorage.setItem(key, '1');
    } catch { }
    track(event, extra);
}

/**
 * The thank-you the recipient sends back on WhatsApp. Free cards add a link
 * to BirthdayGen (?ref=reply) so the sender can make one too; paid cards
 * carry no BirthdayGen promo, so their reply is the thank-you alone. `text`
 * is the thank-you itself (an occasion card words it for its occasion).
 */
export function replyMessage({ withLink = false, text = REPLY_TEXT } = {}) {
    if (!withLink) return text;
    let origin = '';
    try {
        origin = window.location.origin;
    } catch { }
    return origin ? `${text} Make someone a surprise too: ${origin}/?ref=reply` : text;
}

/** A name short enough to sit inside a button label. */
function shortName(name, max = 28) {
    const chars = Array.from(name);
    return chars.length > max ? `${chars.slice(0, max).join('').trim()}…` : name;
}

/**
 * ReplyCard({ page, quiet, noPromo })
 * The recipient's loop, right after the candles:
 *   1. "Make {sender} a surprise back": the generator opens with the sender
 *      as the new recipient and the birthday person as the new sender
 *      ("Make your own surprise" when the sender is not known);
 *   2. thank the sender on WhatsApp (the message carries a BirthdayGen link
 *      on free cards).
 * `quiet` (creator previews: ?preview, ?viewer=1) keeps the card identical
 * but records no recipient analytics. `noPromo` (paid cards) drops the
 * "make one" button and the link in the reply: no BirthdayGen promos on a
 * paid card. Demo cards (page.isDemo) render nothing: the visitor is not the
 * birthday person.
 */
export default function ReplyCard({ page, quiet = false, noPromo = false }) {
    const isDemo = !!page?.isDemo;
    const sender = typeof page?.senderName === 'string' ? page.senderName.trim() : '';
    const makeBackLabel = sender ? `Make ${shortName(sender)} a surprise back` : 'Make your own surprise';
    const replyText = getCardCopy(page?.occasion, page?.cardLang).replyText;
    const replyHref = `https://wa.me/?text=${encodeURIComponent(replyMessage({ withLink: !noPromo, text: replyText }))}`;

    useEffect(() => {
        if (!quiet && !noPromo && !isDemo) trackOnce('recipient_remix_shown', { path: '/b/[id]' });
    }, [quiet, noPromo, isDemo]);

    if (isDemo) return null;

    const onMakeBack = () => {
        writePrefill({
            // The person who got the card is the next creator: they make a
            // card for whoever made theirs.
            recipientName: sender || null,
            senderName: page?.recipientName || '',
            relationship: SYMMETRIC_RELATIONSHIPS.includes(page?.relationship) ? page.relationship : null,
            source: 'reply',
        });
        if (quiet) return;
        track('remix_back_click', { path: '/b/[id]', cardId: page?.id, label: 'reply' });
        track('recipient_remix_click', { path: '/b/[id]' });
        track('recipient_create_click', { path: '/b/[id]' });
    };

    return (
        <section aria-labelledby="bgc-reply-title" className="bgc-panel rounded-3xl p-5 text-center sm:p-6">
            <h2 id="bgc-reply-title" className="bgc-heading m-0 text-[1.625rem] font-bold leading-tight">
                Send a little love back
            </h2>
            <p className="bgc-muted m-0 mt-2 text-[15px]">
                {sender ? `Let ${sender} know it landed.` : 'Let them know it landed.'}
            </p>
            <div className="mx-auto mt-5 flex max-w-sm flex-col gap-3">
                {/* Paid cards carry no BirthdayGen promos (a VIP benefit): the
                    reply stays, the "make one" button goes. */}
                {!noPromo ? (
                    <a href={MAKE_BACK_HREF} onClick={onMakeBack} className="bgc-btn bgc-btn-accent min-h-14 px-5 py-3 text-base leading-snug">
                        {makeBackLabel}
                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                    </a>
                ) : null}
                <a
                    href={replyHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => { if (!quiet) track('recipient_reply_click', { path: '/b/[id]' }); }}
                    className="bgc-btn bgc-btn-whatsapp min-h-14 px-5 py-3 text-base leading-snug"
                >
                    <MessageCircleHeart size={20} strokeWidth={1.75} aria-hidden="true" />
                    {sender ? `Reply to ${sender} on WhatsApp` : 'Send a thank-you on WhatsApp'}
                </a>
            </div>
            {!noPromo ? (
                <p className="bgc-muted m-0 mt-3 text-sm">
                    {sender ? `Free, no signup. ${shortName(sender)}'s name is already filled in.` : 'Free, no signup.'}
                </p>
            ) : null}
        </section>
    );
}
