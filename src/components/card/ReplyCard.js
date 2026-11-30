'use client';

import { useEffect } from 'react';
import { ArrowRight, MessageCircleHeart } from 'lucide-react';
import { track } from '@/lib/track';
import { writePrefill } from '@/lib/prefill';

export const REPLY_TEXT = 'I just blew out the candles on my birthday surprise. Thank you!';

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
 * ReplyCard({ page, quiet })
 * The recipient's loop, right after the candles: thank the sender on WhatsApp,
 * or pass the feeling on ("Whose birthday is next? Make theirs free"), which
 * pre-fills the generator with the recipient as the new sender.
 * `quiet` (creator previews: ?preview, ?viewer=1) keeps the card identical
 * but records no recipient analytics. `noPromo` (paid cards) drops the
 * "make one" link: no BirthdayGen promos on a paid card.
 */
export default function ReplyCard({ page, quiet = false, noPromo = false }) {
    const sender = typeof page?.senderName === 'string' ? page.senderName.trim() : '';
    const theme = page?.originalTheme || page?.theme || 'fun';
    const remixHref = `/?remix=1&theme=${encodeURIComponent(theme)}&utm_source=recipient&utm_medium=remix&utm_campaign=post_candle#create`;
    const replyHref = `https://wa.me/?text=${encodeURIComponent(REPLY_TEXT)}`;

    useEffect(() => {
        if (!quiet && !noPromo) trackOnce('recipient_remix_shown', { path: '/b/[id]' });
    }, [quiet, noPromo]);

    const onRemix = () => {
        writePrefill({ senderName: page?.recipientName || '', theme, source: 'remix' });
        if (quiet) return;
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
                {/* Paid cards carry no BirthdayGen promos (a VIP benefit): the
                    reply stays, the "make one" link goes. */}
                {!noPromo ? (
                    <a href={remixHref} onClick={onRemix} className="bgc-btn bgc-btn-ghost min-h-14 px-5 py-3 text-[15px] leading-snug">
                        Whose birthday is next? Make theirs free
                        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
                    </a>
                ) : null}
            </div>
            {!noPromo ? <p className="bgc-muted m-0 mt-3 text-sm">Free, no signup. Same look, ready for their name.</p> : null}
        </section>
    );
}
