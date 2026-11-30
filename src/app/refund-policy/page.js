import Link from 'next/link';
import LegalLayout, { supportChannelsPhrase } from '@/components/site/LegalLayout';
import { REFUND_POLICY } from '@/lib/pricing';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

const DAYS = REFUND_POLICY.days;
// Only name the support channels that are configured ('on WhatsApp or by email', …).
const CHANNELS = supportChannelsPhrase();
const DESCRIPTION = REFUND_POLICY.enabled
    ? `A full refund on request within ${DAYS} days of payment${CHANNELS ? `: just message us ${CHANNELS}` : ''}. Refunds go back through Razorpay to your original payment method.`
    : 'How BirthdayGen handles refunds and payment problems.';

export const metadata = {
    title: 'Refund Policy',
    description: DESCRIPTION,
    alternates: { canonical: '/refund-policy' },
    robots: { index: true, follow: true },
    openGraph: {
        title: 'Refund Policy | BirthdayGen',
        description: DESCRIPTION,
        url: `${baseUrl}/refund-policy`,
        siteName: 'BirthdayGen',
        type: 'website',
    },
};

export default function RefundPolicyPage() {
    if (!REFUND_POLICY.enabled) {
        return (
            <LegalLayout
                current="refund-policy"
                title="Refund Policy"
                intro="Every payment on BirthdayGen is one-time. If something is not right, we want to hear about it."
            >
                <h2 id="case-by-case">Refunds</h2>
                <p>
                    Refunds are handled case by case. If a payment or an upgrade did not work as it should,{' '}
                    <Link href="/contact">contact us</Link> with your payment ID or the card link, and we will sort it out.
                </p>

                <h2 id="failed">If money left your account but nothing unlocked</h2>
                <p>
                    Sometimes a bank confirms a payment a little late. If the upgrade has not switched on after a few
                    minutes, <Link href="/contact">message us</Link> with the payment ID from your Razorpay receipt. We will
                    switch it on or refund you.
                </p>
            </LegalLayout>
        );
    }

    return (
        <LegalLayout
            current="refund-policy"
            title="Refund Policy"
            intro={`${REFUND_POLICY.line} Here is exactly how it works.`}
        >
            <h2 id="full-refund">A full refund within {DAYS} days</h2>
            <p>
                If you are not happy with a VIP, Premiere or Group card upgrade, or with a Love Letter Universe, ask for a
                refund within {DAYS} days of paying and you get the full amount back. You do not need to give a reason.
            </p>

            <h2 id="how-to-ask">How to ask</h2>
            <ol>
                <li>
                    <Link href="/contact">{CHANNELS ? `Message us ${CHANNELS}` : 'Contact us'}</Link>.
                </li>
                <li>
                    Include the payment ID from your Razorpay receipt, or the card link and the email or phone number you
                    paid with, so we can find the payment.
                </li>
                <li>We confirm the refund and start it.</li>
            </ol>

            <h2 id="timing">Where the money goes, and when</h2>
            <p>
                Refunds are processed through Razorpay to your original payment method: the same UPI account, card or bank
                account you paid with. Banks usually take 5 to 7 business days to show it.
            </p>
            <p>When an upgrade is refunded, the card stays online as a free card.</p>

            <h2 id="failed">If money left your account but nothing unlocked</h2>
            <p>
                Sometimes a bank confirms a payment a little late. If the upgrade has not switched on after a few minutes,{' '}
                <Link href="/contact">message us</Link> with the payment ID. We will switch it on or refund you in full,
                whichever you prefer.
            </p>

            <h2 id="no-subscription">No subscriptions</h2>
            <p>
                Every payment on BirthdayGen is one-time. Nothing renews, so there is never anything to cancel.
            </p>
        </LegalLayout>
    );
}
