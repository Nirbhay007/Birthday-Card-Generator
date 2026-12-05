import Link from 'next/link';
import LegalLayout, { legalMetadata } from '@/components/site/LegalLayout';

export const revalidate = 86400;

export const metadata = legalMetadata({
    title: 'Privacy Policy',
    description: 'What BirthdayGen stores, why, how long we keep it, who helps us run the service, and how to ask us to delete your data.',
    shareDescription: 'What BirthdayGen stores, why, how long we keep it, and how to ask us to delete it.',
    path: '/privacy',
});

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
                    file storage. Before a JPEG photo is stored we remove the location and camera details hidden inside
                    it. A short caption (up to 80 characters) that you write under a photo is stored with that photo.
                </li>
                <li>
                    <strong>Birth details, only if you add them.</strong> On a Premiere card you can add the
                    recipient&apos;s birth date and, if you want, a time and a place, so the card can show the night sky as
                    it was then. We store the date, the time, the place&apos;s name and its coordinates rounded to about 11
                    km. They appear on the card itself and nowhere else: not in link previews, emails or analytics.
                </li>
                <li>
                    <strong>A song, only if you make one.</strong> The answers you type for it, the lyrics and the finished
                    audio. <a href="#songs">More below.</a>
                </li>
                <li>
                    <strong>A reaction video, only if the person you made the card for sends one.</strong> You turn this on
                    for a card, and the recipient decides whether to record and send. <a href="#reactions">More below.</a>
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
                    <strong>Birth details and photo captions</strong> follow the photos: on a free card they are deleted 7
                    days after the birthday (unless the yearly reminder is on or the card has been upgraded), and a paid
                    card keeps them for as long as the card exists. You can ask us to remove them at any time.
                </li>
                <li>
                    <strong>Reaction videos</strong> are deleted automatically 30 days after they are sent, or sooner when
                    the recipient or the card&apos;s creator deletes them. A small record without the video is kept for 400
                    days after that.
                </li>
                <li>
                    <strong>Songs.</strong> The answers for a song nobody paid for are deleted 30 days after your last
                    change. For a song you bought, the personal facts you typed are deleted 30 days after the song is ready,
                    a take you did not keep is deleted after 30 days, and everything else (the song, its lyrics and the
                    rest of your answers) is deleted 2 years after it was made. Deleting or refunding a song removes it at
                    once.
                </li>
                <li>
                    <strong>Live party rooms</strong> keep nothing after the party ends.
                </li>
                <li>
                    <strong>Reminder details</strong> stay until you unsubscribe. Every reminder email has an unsubscribe link.
                </li>
                <li>
                    <strong>Order records</strong> are kept for as long as we need them for accounting and tax.
                </li>
            </ul>

            <h2 id="songs">A song for someone</h2>
            <p>
                A song is made by AI. To make one we send two things to the companies that do the work: the answers you
                typed (the name and how to say it, how you know them, their age if you gave it, the things you told us
                about them, and the style and language you picked) go to Anthropic, which writes the lyrics; the lyrics and
                the style go to ElevenLabs, which sings them. We have no zero-retention agreement with either company, so
                each keeps what it receives under its own policy. Only write about people you are allowed to sing about.
            </p>
            <p>
                A song for someone under 18 is made with a guardian&apos;s consent and stays child-friendly. The song plays on
                the card, and anyone who has the card&apos;s link can hear it. You can delete a song yourself at any time, or{' '}
                <Link href="/contact">contact us</Link>.
            </p>

            <h2 id="reactions">Reaction videos</h2>
            <p>
                A card&apos;s creator can ask the person they made it for to record a short reaction. Nothing is recorded
                unless the recipient agrees on a plain consent screen and then taps Send.
            </p>
            <ul>
                <li>
                    <strong>Who is asked.</strong> Only people aged 18 or over, and never on a look made for children.
                </li>
                <li>
                    <strong>What is recorded.</strong> At most 15 seconds from the front camera and microphone, starting
                    when the recipient taps the gift. They watch it first, and it only leaves their phone if they tap Send.
                    If they close the page instead, nothing is kept.
                </li>
                <li>
                    <strong>Who can see it.</strong> Only the card&apos;s creator, on the device they made the card on. It
                    is stored privately: it is not on the card page, not in link previews and not found by search engines.
                </li>
                <li>
                    <strong>How long.</strong> The video is deleted automatically 30 days after it is sent. The recipient
                    can delete it at any time, and so can the creator. A small record stays for 400 days after that: when
                    it was sent and deleted, its size and length, which consent text was shown and why it was deleted. It
                    holds no video.
                </li>
                <li>
                    <strong>What we never do.</strong> We never analyse the faces, voices or feelings in a video, never use
                    it for ads and never use it to train AI.
                </li>
                <li>
                    <strong>Email.</strong> If the creator gave us an email address, we write when a reaction arrives, and
                    once more if it has not been watched a week before it is deleted. The email holds a link, not the video.
                </li>
            </ul>
            <p>
                To have a video deleted, the recipient can use the &ldquo;Delete my reaction&rdquo; button they are shown
                after sending, or <Link href="/contact">contact us</Link> with the card link.
            </p>

            <h2 id="party">Live party rooms</h2>
            <p>
                A group card can have a live room around the birthday, where the people who open the card see each other.
                Joining asks for a nickname. While you are in the room, the others see your nickname, a colour, your emoji
                and your taps on the star, and where your pointer is. None of this is recorded or saved.
            </p>
            <p>
                A room keeps only a few facts it needs to run: who holds the crown seat, whether the candles have been blown
                out, and, if the card&apos;s creator removes someone, a scrambled code for their device and network so
                they cannot come back. To stop one network from crowding a room, a scrambled form of your network address
                is held while you are connected. Everything is erased when the party ends or the room has been empty for
                ten minutes.
            </p>

            <h2 id="processors">Who helps us run BirthdayGen</h2>
            <p>We share data with these services only so they can do their job for us:</p>
            <ul>
                <li><strong>Razorpay</strong> for payments.</li>
                <li>
                    <strong>Cloudflare</strong> for hosting, content delivery, file storage (R2, including the private
                    storage for reaction videos) and the live party rooms.
                </li>
                <li><strong>Resend</strong> for sending emails: receipts, reminders and scheduled deliveries.</li>
                <li><strong>Postgres, hosted on Supabase,</strong> as our database.</li>
                <li><strong>Anthropic</strong> to write the lyrics of a song, from the answers you typed for it.</li>
                <li><strong>ElevenLabs</strong> to sing a song, from its lyrics and style.</li>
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
                To delete a card, its photos, captions or birth details, a song, a reaction video, a group card wish or
                your contact details, <Link href="/contact">contact us</Link> with the card link (and the payment ID, if
                you paid). We will delete it and confirm. A recipient can also delete the reaction video they sent with
                the button shown after sending, and a card&apos;s creator can delete a song or a reaction video from the
                card. You can stop reminder emails at any time with the unsubscribe link in the email.
            </p>

            <h2 id="rights">Your rights</h2>
            <p>
                You can ask us what we hold about you, ask us to correct it, ask us to erase it, and withdraw a consent you
                gave, for example by deleting a reaction video you sent. <Link href="/contact">Contact us</Link> and a real
                person will reply. If we have not put things right, you can complain to India&apos;s Data Protection Board
                or, if you are in the EU or the UK, to your local data protection authority.
            </p>

            <h2 id="credits">Credits</h2>
            <p>BirthdayGen stands on some open data and code, used under their licences:</p>
            <ul>
                <li>
                    The stars in the night sky come from the{' '}
                    <a href="https://codeberg.org/astronexus/hyg" target="_blank" rel="noopener noreferrer">HYG star database</a>{' '}
                    by Astronexus, licensed under{' '}
                    <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.
                    We kept the brighter stars and packed them into a smaller file, which stays under the same licence.
                </li>
                <li>
                    The Sun, Moon and planets are placed with{' '}
                    <a href="https://github.com/cosinekitty/astronomy" target="_blank" rel="noopener noreferrer">astronomy-engine</a>{' '}
                    (MIT licence).
                </li>
                <li>
                    Place names and their time zones come from{' '}
                    <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a>, licensed under{' '}
                    <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>.
                    We kept the larger cities and condensed the list.
                </li>
                <li>
                    The land on the paper-plane map comes from{' '}
                    <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a>{' '}
                    (public domain), simplified for the web.
                </li>
            </ul>

            <h2 id="changes">Changes to this policy</h2>
            <p>
                If we change how we handle your data, we will update this page and the date at the top.
            </p>
        </LegalLayout>
    );
}
