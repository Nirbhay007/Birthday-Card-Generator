'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Share2, Copy, Check, MessageCircle, Send } from 'lucide-react';
import { trackShare } from '@/lib/shareTracking';

/**
 * Card footer share row. Themed with the card variables (no white slabs on
 * dark looks). Accessible names are part of the e2e contract:
 * 'Share on WhatsApp', 'Share on Telegram', 'Share this birthday page',
 * 'Copy page link to clipboard' → 'Link copied to clipboard'.
 * WhatsApp and Telegram still open through window.open (tests stub it).
 */
export default function ShareButtons({ title, text, pageId, source = 'card_footer' }) {
    const [copied, setCopied] = useState(false);
    const copiedTimer = useRef(0);

    useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

    // Share the canonical URL (/b/<id>, no query): session flags such as
    // ?created, ?resume&rt, ?preview, ?viewer or ?vip&fresh must never travel
    // to the recipient (?preview would pause their views, ?resume would open
    // the checkout sheet). Localhost maps to the public URL.
    const getUrl = () => {
        if (typeof window === 'undefined') return '';
        try {
            const u = new URL(window.location.href);
            if (pageId) {
                u.pathname = `/b/${pageId}`;
                u.search = '';
                u.hash = '';
            } else {
                u.searchParams.delete('preview');
            }
            // When testing locally, use the public domain so WhatsApp scraper can fetch previews & friends can open it
            if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
                const prodBase = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';
                return new URL(u.pathname + u.search + u.hash, prodBase).toString();
            }
            return u.toString();
        } catch {
            return window.location.href;
        }
    };

    // One share event per channel per browsing session. Preview mode and
    // duplicate clicks are filtered inside trackShare (client + server).
    const recordShare = (channel) => {
        trackShare({ pageId, channel, source });
    };

    const handleCopy = async () => {
        if (typeof window === 'undefined') return;
        const shareUrl = getUrl();
        let copiedOk = false;
        try {
            if (navigator?.clipboard?.writeText) {
                // Some WebViews never settle this promise: give up after 1.5s
                // and fall back to execCommand below.
                await Promise.race([
                    navigator.clipboard.writeText(shareUrl),
                    new Promise((_, reject) => setTimeout(() => reject(new Error('clipboard timeout')), 1500)),
                ]);
                copiedOk = true;
            }
        } catch { }
        if (!copiedOk) {
            try {
                const ta = document.createElement('textarea');
                ta.value = shareUrl;
                ta.setAttribute('readonly', '');
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                copiedOk = document.execCommand('copy');
                document.body.removeChild(ta);
            } catch { }
        }
        // Only count a copy that actually landed on the clipboard.
        if (copiedOk) recordShare('copy');
        setCopied(true);
        window.clearTimeout(copiedTimer.current);
        copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
    };

    const cleanShareText = (text || 'Open this on your phone and blow out the candles! ✨').replace(/—/g, '-');

    const handleShare = async () => {
        const url = getUrl();
        if (typeof window !== 'undefined' && navigator?.share) {
            try {
                await navigator.share({ title: title || 'Happy Birthday! 🎂', text: cleanShareText, url });
                recordShare('native');
            } catch { }
        } else {
            handleCopy();
        }
    };

    const openPopup = (channel) => {
        const url = getUrl();
        const target = channel === 'whatsapp'
            ? `https://api.whatsapp.com/send?text=${encodeURIComponent(`${title ? `${title}\n\n` : ''}${cleanShareText}\n\n${url}`)}`
            : `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(`${title ? `${title} ` : ''}${cleanShareText}`)}`;
        recordShare(channel);
        if (typeof window !== 'undefined') window.open(target, '_blank', 'noopener,noreferrer,width=600,height=540');
    };

    const pill = 'bgc-btn h-12 w-full px-4 text-[15px]';

    return (
        <div className="mx-auto grid w-full max-w-sm grid-cols-2 gap-2.5">
            <button type="button" onClick={() => openPopup('whatsapp')} className={`${pill} bgc-btn-whatsapp`} aria-label="Share on WhatsApp">
                <MessageCircle size={18} strokeWidth={1.75} aria-hidden="true" /> WhatsApp
            </button>
            <button type="button" onClick={() => openPopup('telegram')} className={`${pill} bgc-btn-ghost`} aria-label="Share on Telegram">
                <Send size={18} strokeWidth={1.75} aria-hidden="true" /> Telegram
            </button>
            <button type="button" onClick={handleShare} className={`${pill} bgc-btn-ghost`} aria-label="Share this birthday page">
                <Share2 size={18} strokeWidth={1.75} aria-hidden="true" /> More
            </button>
            <button
                type="button"
                onClick={handleCopy}
                className={`${pill} bgc-btn-ghost`}
                aria-label={copied ? 'Link copied to clipboard' : 'Copy page link to clipboard'}
            >
                {copied ? <Check size={18} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={18} strokeWidth={1.75} aria-hidden="true" />}
                {copied ? 'Copied' : 'Copy link'}
            </button>
        </div>
    );
}
