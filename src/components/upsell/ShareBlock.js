'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, ArrowUpRight, Check, Copy, Eye, MessageCircle, Share2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { toast } from '@/components/ui/toast';
import { TRUST } from '@/lib/pricing';
import { EASE, DUR, STAGGER, haptic } from '@/lib/motion';
import { trackShare } from '@/lib/shareTracking';

const noopSubscribe = () => () => { };
const canNativeShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function';

/** "{sender} made you a birthday surprise. Open it with sound on: {url}" (emoji allowed in the message body). */
export function whatsappShareText({ senderName, url }) {
    const sender = String(senderName || '').trim();
    const lead = sender ? `${sender} made you a birthday surprise.` : 'I made you a birthday surprise.';
    return `🎂 ${lead} Open it with sound on 🔊: ${url}`;
}

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const el = document.createElement('textarea');
            el.value = text;
            el.setAttribute('readonly', '');
            el.style.position = 'fixed';
            el.style.opacity = '0';
            document.body.appendChild(el);
            el.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(el);
            return ok;
        } catch {
            return false;
        }
    }
}

/**
 * ShareBlock({ card, url, uploadWarning = 0, stagger = 0 })
 *
 * WhatsApp first (a real 56px anchor named "Share to WhatsApp"), then Copy
 * (exact name, flips to "Copied") and More (navigator.share, hidden when the
 * browser has no share sheet), the link in a mono box, "Preview as {name}"
 * and the creator notice. Every share is recorded with source 'post_creation'.
 */
export default function ShareBlock({ card, url, uploadWarning = 0, stagger = 0 }) {
    const reduce = useReducedMotion();
    const nativeShare = useSyncExternalStore(noopSubscribe, canNativeShare, () => false);
    const [copied, setCopied] = useState(false);
    const timer = useRef(null);
    const linkRef = useRef(null);
    const name = card.recipientName || 'them';

    useEffect(() => () => clearTimeout(timer.current), []);

    const waHref = `https://api.whatsapp.com/send?text=${encodeURIComponent(whatsappShareText({ senderName: card.senderName, url }))}`;

    const onCopy = async () => {
        const ok = await copyText(url);
        if (!ok) {
            // Never claim "Copied" when nothing reached the clipboard (some
            // in-app browsers block it): select the link so a long-press works.
            try {
                const range = document.createRange();
                range.selectNodeContents(linkRef.current);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            } catch { }
            toast({ title: 'Could not copy', description: 'The link is selected below. Long-press it to copy.', tone: 'error' });
            return;
        }
        haptic('tap');
        trackShare({ pageId: card.id, channel: 'copy', source: 'post_creation' });
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2400);
    };

    const onNative = async () => {
        try {
            await navigator.share({
                title: `A birthday surprise for ${name}`,
                text: whatsappShareText({ senderName: card.senderName, url }).replace(/:\s*https?:\/\/\S+$/, '.'),
                url,
            });
            trackShare({ pageId: card.id, channel: 'native', source: 'post_creation' });
        } catch (err) {
            if (err?.name !== 'AbortError') onCopy();
        }
    };

    const enter = (i) => (reduce
        ? { initial: false }
        : {
            initial: { opacity: 0, y: 16 },
            animate: { opacity: 1, y: 0, transition: { duration: DUR.reveal, ease: EASE.out, delay: (stagger + i) * STAGGER } },
        });

    return (
        <section aria-labelledby="share-block-title" className="flex flex-col gap-3">
            <motion.h3 {...enter(0)} id="share-block-title" className="text-[15px] font-semibold text-velvet-ink">
                Send it to {name}
            </motion.h3>

            {uploadWarning > 0 ? (
                <p className="flex items-start gap-2 rounded-2xl border border-velvet-line bg-velvet-2 px-3.5 py-3 text-sm leading-snug text-velvet-muted">
                    <AlertTriangle size={16} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0 text-flame" />
                    <span>
                        <span className="font-semibold text-velvet-ink">{uploadWarning} photo{uploadWarning === 1 ? '' : 's'} couldn&apos;t upload.</span>{' '}
                        Your card is ready with the rest. You can add the missing ones later from Customize.
                    </span>
                </p>
            ) : null}

            <motion.div {...enter(1)}>
                <Button
                    as="a"
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    variant="whatsapp"
                    size="lg"
                    fullWidth
                    onClick={() => {
                        haptic('tap');
                        trackShare({ pageId: card.id, channel: 'whatsapp', source: 'post_creation' });
                    }}
                    leading={<MessageCircle size={20} strokeWidth={1.75} aria-hidden="true" />}
                >
                    Share to WhatsApp
                </Button>
            </motion.div>

            <motion.div {...enter(2)} className="flex gap-2">
                <Button
                    variant="velvet"
                    className="flex-1"
                    onClick={onCopy}
                    aria-live="polite"
                    leading={copied
                        ? <Check size={18} strokeWidth={1.75} aria-hidden="true" className="text-gold-300" />
                        : <Copy size={18} strokeWidth={1.75} aria-hidden="true" />}
                >
                    {copied ? 'Copied' : 'Copy'}
                </Button>
                {nativeShare ? (
                    <Button
                        variant="velvet"
                        className="flex-1"
                        onClick={onNative}
                        leading={<Share2 size={18} strokeWidth={1.75} aria-hidden="true" />}
                    >
                        More
                    </Button>
                ) : null}
            </motion.div>

            <motion.p
                {...enter(3)}
                ref={linkRef}
                className="select-all truncate rounded-xl border border-velvet-line bg-velvet-2 px-3.5 py-2.5 font-mono text-[13px] leading-5 text-velvet-muted"
                title={url}
            >
                {url}
            </motion.p>

            <motion.div {...enter(4)} className="rounded-2xl border border-velvet-line bg-velvet-2 px-4 py-3.5">
                <p className="flex items-start gap-2.5 text-sm leading-relaxed text-velvet-muted text-pretty">
                    <Eye size={16} strokeWidth={1.75} aria-hidden="true" className="mt-[3px] shrink-0 text-velvet-ink" />
                    <span>
                        <span className="font-semibold text-velvet-ink">Creator notice: </span>
                        Editing and customize controls are visible only to you on this device. When {name} opens this link, they see only the clean birthday card.
                    </span>
                </p>
                <a
                    href={`${url}?viewer=1`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="press -mb-1 ml-[26px] mt-1 inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-velvet-ink underline decoration-velvet-muted/60 underline-offset-4 hover:decoration-velvet-ink"
                >
                    Preview as {name}
                    <ArrowUpRight size={16} strokeWidth={1.75} aria-hidden="true" />
                </a>
            </motion.div>

            <motion.p {...enter(5)} className="px-1 text-sm leading-snug text-velvet-muted text-pretty">
                {TRUST.sameLink}
            </motion.p>
        </section>
    );
}

export { ShareBlock };
