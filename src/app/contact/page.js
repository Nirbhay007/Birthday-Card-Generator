import Link from 'next/link';
import { Mail, MessageCircle } from 'lucide-react';
import LegalLayout, { supportChannelsPhrase, supportEmail, supportWhatsApp } from '@/components/site/LegalLayout';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

function formatPhone(digits) {
    if (digits.startsWith('91') && digits.length === 12) return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
    return `+${digits}`;
}

const CHANNELS = supportChannelsPhrase();
const DESCRIPTION = CHANNELS
    ? `Get help with a BirthdayGen card, a payment or a refund. Message us ${CHANNELS}; we usually reply within a day.`
    : 'Get help with a BirthdayGen card, a payment or a refund. We usually reply within a day.';

export const metadata = {
    title: 'Contact',
    description: DESCRIPTION,
    alternates: { canonical: '/contact' },
    robots: { index: true, follow: true },
    openGraph: {
        title: 'Contact | BirthdayGen',
        description: 'Get help with a card, a payment or a refund. We usually reply within a day.',
        url: `${baseUrl}/contact`,
        siteName: 'BirthdayGen',
        type: 'website',
    },
};

const BTN = 'press inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full px-6 text-[15px] font-semibold sm:w-auto';

export default function ContactPage() {
    const wa = supportWhatsApp();
    const email = supportEmail();
    const waHref = wa ? `https://wa.me/${wa}?text=${encodeURIComponent('Hi BirthdayGen, I need help with ')}` : '';

    return (
        <LegalLayout
            current="contact"
            title="Contact"
            intro="Questions about a card, a payment or a refund? Message us and a real person replies, usually within a day."
        >
            {wa || email ? (
                <div className="mt-8 grid gap-4">
                    {wa ? (
                        <section aria-labelledby="contact-wa" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-6 shadow-soft sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-start gap-4">
                                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-whatsapp/15 text-ink">
                                    <MessageCircle size={22} strokeWidth={1.75} aria-hidden="true" />
                                </span>
                                <div>
                                    <h2 id="contact-wa" className="font-display text-lg font-bold text-ink">WhatsApp</h2>
                                    <p className="mt-0.5 text-[15px] tabular-nums text-muted">{formatPhone(wa)}</p>
                                    <p className="mt-0.5 text-sm text-subtle">Usually within a day</p>
                                </div>
                            </div>
                            <a href={waHref} target="_blank" rel="noopener noreferrer" className={`${BTN} bg-whatsapp text-ink hover:bg-[#1FBF5B]`}>
                                Message us on WhatsApp
                            </a>
                        </section>
                    ) : null}
                    {email ? (
                        <section aria-labelledby="contact-email" className="flex flex-col gap-5 rounded-card border border-line bg-surface p-6 shadow-soft sm:flex-row sm:items-center sm:justify-between">
                            <div className="flex items-start gap-4">
                                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                                    <Mail size={22} strokeWidth={1.75} aria-hidden="true" />
                                </span>
                                <div className="min-w-0">
                                    <h2 id="contact-email" className="font-display text-lg font-bold text-ink">Email</h2>
                                    <p className="mt-0.5 break-all text-[15px] text-muted">{email}</p>
                                    <p className="mt-0.5 text-sm text-subtle">Usually within a day</p>
                                </div>
                            </div>
                            <a href={`mailto:${email}`} className={`${BTN} border border-line-strong bg-surface text-ink hover:bg-paper-2`}>
                                Email us
                            </a>
                        </section>
                    ) : null}
                </div>
            ) : (
                <p>
                    Our support contact details are being set up. Please check back soon.
                </p>
            )}

            <h2 id="include">What to include</h2>
            <ul>
                <li>The card link, if your question is about a card.</li>
                <li>The payment ID from your Razorpay receipt, if it is about a payment or a refund.</li>
                <li>What you expected to happen and what happened instead. A screenshot helps.</li>
            </ul>

            <h2 id="safety">Stay safe</h2>
            <p>
                We will never ask for your UPI PIN, an OTP, your card number or a password. If someone claiming to be
                BirthdayGen asks for these, do not share them.
            </p>

            <h2 id="more">Policies</h2>
            <p>
                Refunds are explained in our <Link href="/refund-policy">refund policy</Link>. To ask us to delete a card or
                your details, see our <Link href="/privacy">privacy policy</Link>. The rules for using BirthdayGen are in
                our <Link href="/terms">terms</Link>.
            </p>
        </LegalLayout>
    );
}
