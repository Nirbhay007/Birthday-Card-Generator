import Link from 'next/link';
import LegalLayout from '@/components/site/LegalLayout';

const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://birthday.nirbhay.online';

export const metadata = {
    title: 'Privacy Policy',
    description: 'What BirthdayGen stores, why, how long we keep it, who helps us run the service, and how to ask us to delete your data.',
    alternates: { canonical: '/privacy' },
    robots: { index: true, follow: true },
    openGraph: {
        title: 'Privacy Policy | BirthdayGen',
        description: 'What BirthdayGen stores, why, how long we keep it, and how to ask us to delete it.',
        url: `${baseUrl}/privacy`,
        siteName: 'BirthdayGen',
        type: 'website',
    },
};

export default function PrivacyPage() {
    return (
        <LegalLayout
            current="privacy"
            title="Privacy Policy"
            intro="BirthdayGen makes birthday cards you share as a link. This page explains what we store, why, how long we keep it and who helps us run the service. We keep as little as we can, and we never sell it."
        >
            <h2 id="what-we-store">What we store</h2>
            <ul>
                <li>
                    <strong>Card content.</strong> The recipient&apos;s name, your name, your message, the relationship,
                    the birthday date and age, the look and song you chose, and any Premiere extras you add (a secret
                    gift line or a midnight opening time). We store this so the card link works.
                </li>
                <li>
                    <strong>Photos and voice notes.</strong> Files you upload to a card are stored in Cloudflare R2, our
                    file storage.
                </li>
                <li>
                    <strong>Email or phone, only if you give one.</strong> We ask for an email address or phone number
                    only for the yearly birthday reminder, a payment receipt, or a scheduled delivery. If you schedule a
                    delivery by email, we also store the recipient&apos;s email address to send it. We use these details for
                    that purpose only.
                </li>
                <li>
                    <strong>Group card wishes.</strong> On a group card, each contributor&apos;s name and wish are stored and
                    shown on the card.
                </li>
                <li>
                    <strong>IP address.</strong> We record the IP address a card is created from, to limit spam and abuse.
                </li>
                <li>
                    <strong>Card activity.</strong> We count views, hearts and shares on each card. For the open receipt,
                    we also note when the card was first opened and when the candles were first blown out, and only the
                    card&apos;s creator can see those times.
                </li>
                <li>
                    <strong>Product analytics.</strong> Anonymous events such as &ldquo;card created&rdquo; or &ldquo;wish
                    copied&rdquo;, with the page path. They contain no names, messages, email addresses or phone numbers.
                </li>
                <li>
                    <strong>Where you came from.</strong> If you arrive through a tagged link (for example from Instagram),
                    your browser remembers that first source in its local storage for 30 days. It is saved with a card when
                    you create one, so we can tell which channels work.
                </li>
                <li>
                    <strong>Payments.</strong> Payments are handled by Razorpay. We never see or store your card number,
                    UPI PIN or bank details. We keep an order record: the plan, amount, currency, order and payment IDs,
                    status, and the email or phone you gave for the receipt.
                </li>
            </ul>
            <p>
                Your browser also keeps a few things on your device only, such as a draft of the card you are making, the
                cards you created (so you can edit them), and your currency preference.
            </p>

            <h2 id="retention">How long we keep it</h2>
            <ul>
                <li>
                    <strong>Free cards:</strong> photos and voice notes are deleted 7 days after the birthday, unless the
                    yearly reminder is on or the card has been upgraded. The card&apos;s text stays so the link keeps working.
                </li>
                <li>
                    <strong>Paid cards</strong> (VIP, Premiere and Group card) keep their photos and voice notes.
                </li>
                <li>
                    <strong>Reminder details</strong> stay until you unsubscribe. Every reminder email has an unsubscribe link.
                </li>
                <li>
                    <strong>Order records</strong> are kept for as long as we need them for accounting and tax.
                </li>
            </ul>

            <h2 id="processors">Who helps us run BirthdayGen</h2>
            <p>We share data with these services only so they can do their job for us:</p>
            <ul>
                <li><strong>Razorpay</strong> for payments.</li>
                <li><strong>Cloudflare</strong> for hosting, content delivery and file storage (R2).</li>
                <li><strong>Resend</strong> for sending emails: receipts, reminders and scheduled deliveries.</li>
                <li><strong>Postgres, hosted on Supabase,</strong> as our database.</li>
                <li><strong>Google Analytics</strong> for anonymous traffic statistics, and only when it is switched on for the site.</li>
            </ul>

            <h2 id="never">What we never do</h2>
            <ul>
                <li>We never sell your data or share it with advertisers.</li>
                <li>We never ask you to create an account or a password.</li>
                <li>We never ask for your UPI PIN, an OTP or your card number over WhatsApp or email.</li>
            </ul>

            <h2 id="links">Card links and search engines</h2>
            <p>
                Card pages are hidden from search engines. Anyone who has a card&apos;s link can open it, so share it only
                with people you trust.
            </p>

            <h2 id="deletion">Deleting your data</h2>
            <p>
                To delete a card, its photos, a group card wish or your contact details, <Link href="/contact">contact us</Link>{' '}
                with the card link (and the payment ID, if you paid). We will delete it and confirm. You can stop reminder
                emails at any time with the unsubscribe link in the email.
            </p>

            <h2 id="changes">Changes to this policy</h2>
            <p>
                If we change how we handle your data, we will update this page and the date at the top.
            </p>
        </LegalLayout>
    );
}
