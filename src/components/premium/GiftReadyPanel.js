'use client';

import { useEffect, useRef, useState } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import { Check, Download, Eye, Link2, MessageCircle } from 'lucide-react';
import Button from '@/components/ui/Button';
import FlameSpinner from '@/components/ui/FlameSpinner';
import { toast } from '@/components/ui/toast';
import { SPRING, EASE, celebrate, haptic, prefersReducedMotion } from '@/lib/motion';
import { track } from '@/lib/track';
import SupportCard from './SupportCard';
import { WaxSeal, initialsOf } from './SealGateStatic';

const I = { strokeWidth: 1.75, 'aria-hidden': true };

async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            return ok;
        } catch {
            return false;
        }
    }
}

/** The envelope closes over their name, then the wax seal stamps it. */
function SealingEnvelope({ to, animate }) {
    const initial = initialsOf(to, 1);
    return (
        <div className="prm-env mx-auto" aria-hidden="true">
            <div className="prm-env-body">
                <p className="prm-env-name">For {to}</p>
            </div>
            <motion.div
                className="prm-env-flap"
                initial={animate ? { rotateX: -178 } : false}
                animate={{ rotateX: 0 }}
                transition={{ duration: 0.7, ease: EASE.inOut, delay: 0.15 }}
            />
            <motion.div
                className="prm-env-seal"
                initial={animate ? { scale: 1.6, opacity: 0 } : false}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ ...SPRING.celebrate, delay: animate ? 0.8 : 0 }}
            >
                <WaxSeal initial={initial} className="h-full w-full drop-shadow-[0_8px_14px_rgba(0,0,0,0.45)]" />
            </motion.div>
        </div>
    );
}

/**
 * GiftReadyPanel: the post-purchase moment (#prm-magiclink).
 *
 * states
 * - 'paid'     a magic link exists (fresh: just paid, plays the sealing +
 *              gold celebration once; otherwise a calm "still yours" view)
 * - 'test'     test-mode unlock: no money moved, so no link was minted
 * - 'no-receipt' real money moved but the receipt did not persist: the
 *              honest notice plus a human to message (SupportCard)
 *
 * It sits where the paywall was. When `fresh` (just paid) it brings itself
 * into view and moves focus to its title once it has actually mounted (it
 * is loaded on demand, so the page cannot scroll to it any earlier), then
 * plays the gold once it is on screen.
 *
 * pending: the recipient was just renamed and the unlock is being re-checked
 *   for the new name: the link and its share buttons wait (a link pairing a
 *   new name with the old key would not open).
 * editLink: the buyer's way back into this studio from another device.
 */
export default function GiftReadyPanel({
    to = 'them',
    from = '',
    link = '',
    editLink = '',
    pending = false,
    state = 'paid',
    fresh = false,
    buyerEmail = '',
    keepsake = null,
    onPreview,
}) {
    const [copied, setCopied] = useState(false);
    const [editCopied, setEditCopied] = useState(false);
    const [saving, setSaving] = useState(false);
    const celebrated = useRef(false);
    const sectionRef = useRef(null);
    const headingRef = useRef(null);

    useEffect(() => {
        if (!fresh || celebrated.current) return undefined;
        celebrated.current = true;
        const reduced = prefersReducedMotion();
        try {
            sectionRef.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
            headingRef.current?.focus({ preventScroll: true });
        } catch { }
        haptic('success');
        // Let the scroll settle and the seal land, then the gold.
        const el = headingRef.current;
        const t = setTimeout(() => celebrate('paid', { el }), reduced ? 0 : 1100);
        return () => clearTimeout(t);
    }, [fresh]);

    // Button labels use the first name (Indian full names easily overflow a
    // 56px pill on a 360px phone); headings keep the full name.
    const first = String(to || '').trim().split(/\s+/)[0] || 'them';
    const who = first.length > 14 ? `${first.slice(0, 12)}…` : first;
    const wrapBtn = '!h-auto !whitespace-normal !leading-tight py-2.5 text-center';
    const waText = `${from ? `${from} made` : 'I made'} something just for you. Open it when you can smile freely: ${link}`;
    const waHref = `https://wa.me/?text=${encodeURIComponent(waText)}`;

    const onCopyEdit = async () => {
        if (!editLink) return;
        const ok = await copyText(editLink);
        if (ok) {
            setEditCopied(true);
            setTimeout(() => setEditCopied(false), 2400);
        } else {
            toast({ title: 'Could not copy', description: 'Try again in a moment.', tone: 'error' });
        }
    };

    const onCopy = async () => {
        if (!link) return;
        const ok = await copyText(link);
        track('magiclink_copy');
        if (ok) {
            setCopied(true);
            haptic('tap');
            setTimeout(() => setCopied(false), 2400);
        } else {
            toast({ title: 'Could not copy', description: 'Press and hold the link below to copy it.', tone: 'error' });
        }
    };

    const onDownload = async () => {
        if (saving) return;
        setSaving(true);
        try {
            const { renderKeepsake } = await import('./KeepsakeCard');
            const dateLabel = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
            const canvas = await renderKeepsake({ to, from, unlocked: true, dateLabel, ...(keepsake || {}) });
            const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.94));
            if (!blob) throw new Error('no image');
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `keepsake-${String(to || 'gift').replace(/[^\w-]+/g, '-').toLowerCase()}.png`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            toast({ title: 'Keepsake saved', description: 'Check your downloads or photos.', tone: 'success' });
        } catch {
            toast({ title: 'Could not save the keepsake', description: 'Try again, or use Save in the keepsake chapter below.', tone: 'error' });
        } finally {
            setSaving(false);
        }
    };

    if (state === 'no-receipt') {
        return (
            <section ref={sectionRef} id="prm-magiclink" className="mx-auto mt-6 max-w-2xl scroll-mt-20 px-4" aria-labelledby="prm-ready-title">
                <div className="rounded-card border border-gold-600/60 bg-velvet-2 p-5 sm:p-7">
                    <h2 ref={headingRef} id="prm-ready-title" tabIndex={-1} className="font-display text-display-m text-velvet-ink outline-none">
                        You are unlocked on this device. One honest note.
                    </h2>
                    <p className="mt-2 text-[15px] leading-relaxed text-velvet-muted">
                        Your payment went through, but our receipt book hiccuped, so we could not mint your permanent shareable link yet. Nothing is lost. Message us your payment ID on WhatsApp and we will send your link within a day.
                    </p>
                    <div className="mt-5">
                        <SupportCard />
                    </div>
                </div>
            </section>
        );
    }

    if (state === 'elsewhere') {
        return (
            <section ref={sectionRef} id="prm-magiclink" className="mx-auto mt-6 max-w-2xl scroll-mt-20 px-4" aria-labelledby="prm-ready-title">
                <div className="rounded-card border border-gold-600/60 bg-velvet-2 p-5 sm:p-7">
                    <h2 ref={headingRef} id="prm-ready-title" tabIndex={-1} className="font-display text-display-m text-velvet-ink outline-none">
                        Paid. Your private link is safe.
                    </h2>
                    <p className="mt-2 text-[15px] leading-relaxed text-velvet-muted">
                        {`This checkout was started for a different name than the one on this page, so your link stays exactly as you made it. ${buyerEmail ? `It is in your receipt email to ${buyerEmail}. Not there in a few minutes? Message us your payment ID and we will send it.` : 'Message us your payment ID and we will send it to you.'}`}
                    </p>
                    <div className="mt-5">
                        <SupportCard />
                    </div>
                </div>
            </section>
        );
    }

    const isTest = state === 'test' || (!link && !pending);

    return (
        <MotionConfig reducedMotion="user">
            <section ref={sectionRef} id="prm-magiclink" className="mx-auto mt-6 max-w-2xl scroll-mt-20 px-4" aria-labelledby="prm-ready-title">
                <div className="relative overflow-hidden rounded-[2rem] border border-velvet-line bg-velvet-2 px-5 pb-6 pt-8 sm:px-10 sm:pb-9 sm:pt-10">
                    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(255,178,62,0.12),transparent_70%)]" aria-hidden="true" />
                    <div className="relative">
                        <SealingEnvelope to={to} animate={fresh} />

                        <div className="mt-7 text-center">
                            <p className="eyebrow-velvet">{fresh ? 'Sealed and ready' : 'Your magic link'}</p>
                            <h2 ref={headingRef} id="prm-ready-title" tabIndex={-1} className="mt-2 font-display text-display-m text-velvet-ink outline-none">
                                {fresh ? `Your gift for ${to} is ready` : `Your link for ${to}`}
                            </h2>
                            <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-velvet-muted">
                                {isTest
                                    ? 'Test mode: no real payment, so no magic link was minted. Live links appear here once payments are connected.'
                                    : 'One private link opens everything on any phone. No app, no account, no expiry.'}
                            </p>
                        </div>

                        {pending ? (
                            <div className="mx-auto mt-6 max-w-md space-y-3" aria-busy="true">
                                <p className="flex min-h-[56px] items-center justify-center gap-2 rounded-full border border-velvet-line text-[15px] font-medium text-velvet-ink" role="status">
                                    <FlameSpinner size={16} tone="gold" /> {`Checking your unlock for ${who}…`}
                                </p>
                                <p className="min-h-[44px] rounded-xl border border-velvet-line bg-velvet-3 px-3 py-3 text-center text-sm text-velvet-muted">
                                    Your link appears here once it is ready for the new name.
                                </p>
                            </div>
                        ) : !isTest ? (
                            <div className="mx-auto mt-6 max-w-md space-y-3">
                                <Button
                                    as="a"
                                    href={waHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    variant="whatsapp"
                                    size="lg"
                                    fullWidth
                                    onClick={() => track('magiclink_whatsapp')}
                                    leading={<MessageCircle size={20} {...I} />}
                                    className={wrapBtn}
                                >
                                    {`Send to ${who} on WhatsApp`}
                                </Button>
                                <div className="flex items-stretch gap-2">
                                    <label className="sr-only" htmlFor="prm-magic-url">Magic link</label>
                                    <input
                                        id="prm-magic-url"
                                        readOnly
                                        value={link}
                                        onFocus={(e) => e.currentTarget.select()}
                                        className="min-h-[44px] min-w-0 flex-1 truncate rounded-xl border border-velvet-line bg-velvet-3 px-3 text-sm text-velvet-muted outline-none"
                                    />
                                    <Button variant="velvet" onClick={onCopy} leading={copied ? <Check size={18} {...I} /> : <Link2 size={18} {...I} />}>
                                        {copied ? 'Copied' : 'Copy link'}
                                    </Button>
                                </div>
                            </div>
                        ) : null}

                        <div className="mx-auto mt-3 flex max-w-md flex-col gap-2 sm:flex-row">
                            <Button variant="velvet" fullWidth onClick={onPreview} leading={<Eye size={18} {...I} />} className={wrapBtn}>
                                {`Preview as ${who}`}
                            </Button>
                            <Button variant="velvet" fullWidth loading={saving} onClick={onDownload} leading={<Download size={18} {...I} />}>
                                Download keepsake
                            </Button>
                        </div>

                        <p className="mx-auto mt-5 max-w-md text-center text-sm leading-relaxed text-velvet-muted" aria-live="polite">
                            {isTest
                                ? 'Nothing was charged.'
                                : !fresh
                                    ? 'Saved on this device. We set no expiry date on the link.'
                                    : buyerEmail
                                        ? `Your receipt and this link are on their way to ${buyerEmail}.`
                                        : 'No email was added, so this page is your receipt. Save the link somewhere safe.'}
                        </p>
                        {!isTest && editLink && !pending ? (
                            <p className="mx-auto mt-1 max-w-md text-center text-sm leading-relaxed text-velvet-muted">
                                Editing from another phone?{' '}
                                <button type="button" onClick={onCopyEdit} className="press inline-flex min-h-[44px] items-center font-semibold text-velvet-ink underline decoration-velvet-muted/60 underline-offset-4 hover:decoration-velvet-ink">
                                    {editCopied ? 'Edit link copied' : 'Copy your edit link'}
                                </button>
                            </p>
                        ) : null}
                        {!isTest ? (
                            <div className="mx-auto mt-2 max-w-md text-center">
                                <SupportCard compact />
                            </div>
                        ) : null}
                    </div>
                </div>
            </section>
        </MotionConfig>
    );
}
