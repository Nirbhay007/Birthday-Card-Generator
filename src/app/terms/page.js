import Link from 'next/link';
import LegalLayout, { legalMetadata } from '@/components/site/LegalLayout';
import { SONGS_LIVE } from '@/lib/features';
import { PASS_CARD_LIMIT, PASS_DAYS, REFUND_LIVE, REFUND_POLICY, SONG } from '@/lib/pricing';

export const revalidate = 86400;

export const metadata = legalMetadata({
    title: 'Terms of Service',
    description: 'The terms for using BirthdayGen: the free service, what you may put on a card, one-time payments and upgrades, availability and governing law.',
    shareDescription: 'The terms for using BirthdayGen, in plain language.',
    path: '/terms',
});

export default function TermsPage() {
    return (
        <LegalLayout
            current="terms"
            title="Terms of Service"
            intro="These terms are the agreement between you and BirthdayGen when you make, share or upgrade a card. We have kept them short and plain. By using BirthdayGen you agree to them."
        >
            <h2 id="service">The service</h2>
            <p>
                BirthdayGen lets you make a birthday card as a web page and share it as a link. Making and sharing a card
                is free and needs no account. Optional paid plans add more to a card, and the Love Letter Universe is a
                separate paid product for partners and anniversaries.
            </p>

            <h2 id="content">What you can put on a card</h2>
            <p>You are responsible for what you add to a card. Please only add content that:</p>
            <ul>
                <li>you have the right to share, including photos of other people and any voice recording;</li>
                <li>is not illegal, hateful, harassing, threatening or sexually explicit;</li>
                <li>does not reveal someone else&apos;s private information without their permission;</li>
                <li>is not spam, a scam or an attempt to trick the person opening it.</li>
            </ul>
            <p>
                The same rules apply to wishes added to a group card. The card&apos;s creator can hide wishes on a group
                card. We may remove a card or a wish that breaks these rules, and we may limit use that looks like abuse.
            </p>
            <p>
                Reaction requests and the live party come with two more rules. Do not use them to record, pressure or
                harass anyone, and only ask adults (18 and over) for a reaction. The card&apos;s creator can remove anyone
                from its live party.
            </p>
            <p>
                If you make a song, you are responsible for what you tell us about the person. Only write about people you
                may sing about, and nothing hurtful, sexual or private. We may refuse a song, or remove one, that breaks
                these rules.
            </p>

            <h2 id="payments">Payments and upgrades</h2>
            <ul>
                <li>
                    <strong>One-time payments.</strong> Every purchase is a single payment. There is no subscription and
                    nothing renews.
                </li>
                <li>
                    <strong>One card per upgrade.</strong> A VIP, Premiere or Group card upgrade applies to the one card you
                    upgrade, and to its existing link. Moving up from one paid plan to a higher one costs only the difference.
                </li>
                <li>
                    <strong>Love Letter Universe.</strong> One purchase unlocks one love letter at its own link.
                </li>
                <li>
                    <strong>Birthday Pass.</strong> One payment, valid for {PASS_DAYS} days from the day you pay. Use it to
                    raise up to {PASS_CARD_LIMIT} of your cards to Premiere, through the link we email you. It does not renew.
                    Cards you raised keep Premiere after the pass ends.
                </li>
                {SONGS_LIVE && (
                    <li>
                        <strong>A song.</strong> One payment makes one song for one card, with {SONG.takes} takes to
                        choose from. It is written and sung by AI, not by a human artist, and we keep it for{' '}
                        {SONG.retentionDays / 365} years, as our <Link href="/privacy#songs">privacy policy</Link> explains.
                        {REFUND_LIVE ? ` ${SONG.refundLine}` : ''}
                    </li>
                )}
                <li>
                    <strong>Prices</strong> are shown in Indian rupees, or US dollars outside India, before you pay.
                    Payments are processed by Razorpay.
                </li>
                <li>
                    <strong>Refunds</strong> are described in our <Link href="/refund-policy">refund policy</Link>
                    {REFUND_LIVE ? `: a full refund if you ask within ${REFUND_POLICY.days} days of paying.` : '.'}
                </li>
            </ul>

            <h2 id="availability">Availability</h2>
            <p>
                We work hard to keep every card online and working, but we cannot promise the service will never be
                interrupted. On free cards, photos and voice notes are removed 7 days after the birthday unless the yearly
                reminder is on, and reaction videos are deleted 30 days after they are sent, as explained in our{' '}
                <Link href="/privacy">privacy policy</Link>. Paid cards keep their photos and voice notes.
            </p>
            <p>
                BirthdayGen is provided as it is. To the extent the law allows, we are not liable for indirect losses
                arising from using it, and our total liability for any paid product is limited to the amount you paid for it.
            </p>

            <h2 id="changes">Changes</h2>
            <p>
                We may improve, change or retire features over time. If we change these terms, we will update this page and
                the date at the top. Changes never take away a paid upgrade you have already bought for a card.
            </p>

            <h2 id="law">Governing law</h2>
            <p>These terms are governed by the laws of India, and disputes are subject to the courts of India.</p>

            <h2 id="contact">Questions</h2>
            <p>
                <Link href="/contact">Contact us</Link> and a real person will reply.
            </p>
        </LegalLayout>
    );
}
