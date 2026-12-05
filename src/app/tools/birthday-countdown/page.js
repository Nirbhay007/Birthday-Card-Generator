import BirthdayCountdown from '@/components/tools/BirthdayCountdown';
import ToolPageShell from '@/components/tools/ToolPageShell';
import { compact, liveOccasionLink, liveWishLink } from '@/components/tools/toolLinks';
import { GENERATOR_RELATIONSHIPS } from '@/lib/hubPrefill';
import { PLANS, PREMIERE_ENABLED } from '@/lib/pricing';
import { getBreadcrumbSchema, getFAQSchema, getToolSchema } from '@/lib/seo';
import { SITE_NAME, SITE_URL } from '@/lib/site';

// Static shell; the daily revalidate keeps the footer's dated links current.
export const revalidate = 86400;

const PATH = '/tools/birthday-countdown';
const TITLE = 'Birthday Countdown: How Many Days Until a Birthday';
const DESCRIPTION = 'See how many days, hours and minutes are left until a birthday, the weekday it falls on and the age they turn. Free, private, with a plan to make their card.';

export const metadata = {
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: PATH },
    openGraph: {
        title: `${TITLE} | ${SITE_NAME}`,
        description: DESCRIPTION,
        url: `${SITE_URL}${PATH}`,
        siteName: SITE_NAME,
        type: 'website',
        locale: 'en_US',
    },
    twitter: { card: 'summary_large_image', title: `${TITLE} | ${SITE_NAME}`, description: DESCRIPTION },
};

const CRUMBS = [
    { name: 'Home', url: '/' },
    { name: 'Birthday countdown', url: PATH },
];

// The midnight step of the plan: Premiere's own promise, with no price on a tool page.
const MIDNIGHT_LINE = PREMIERE_ENABLED
    ? `Want it to arrive at midnight? ${PLANS.premiere.name} opens the card at exactly 12:00 AM, your time, on their birthday.`
    : '';

const SECTIONS = [
    {
        title: 'How the countdown works',
        paras: [
            'Pick the day and month and the countdown runs to 12:00 AM at the start of that birthday, in your device’s time zone. It shows days, hours, minutes and seconds, and it rolls over to the next year as soon as the birthday begins.',
            'If your device is set to reduce motion, the countdown updates once a minute and leaves the seconds out.',
        ],
    },
    {
        title: 'Add a birth year, a name and who they are',
        paras: [
            'The birth year is optional. With it you also see the age they are turning. A name and a relationship are optional too, and they carry over to the card if you make one. They stay in this browser tab only: close the tab and they are gone.',
        ],
    },
    {
        title: 'Share the countdown',
        paras: [
            'The share link ends with a # and four digits for the month and day, such as #d=0312 for 12 March. Your browser never sends the part after the # to a server, so we cannot see it. The link carries no name and no year.',
        ],
    },
    {
        title: 'A simple plan so the card is ready',
        paras: [],
        items: [
            'Make the card today. It is free, and you can send the link now or keep it for the day.',
            'Turn on the reminder after you make it. You get one email in the week before the birthday, every year, with no account.',
            ...(MIDNIGHT_LINE ? [`${MIDNIGHT_LINE} It needs a birthday that has not started yet.`] : []),
        ],
    },
    {
        title: 'Born on 29 February',
        paras: [
            'A 29 February birthday is counted on 28 February in a year without one, and on 29 February in leap years. The countdown tells you when it has moved the date.',
        ],
    },
];

const FAQS = [
    {
        q: 'How many days until my birthday?',
        a: 'Pick the day and month of your birthday. The countdown shows the days, hours and minutes left, and the weekday the birthday falls on. Add your birth year if you also want the age you are turning.',
    },
    {
        q: 'How does the countdown count the days?',
        a: 'It counts to 12:00 AM at the start of the birthday, using your device’s clock and time zone. Part of a day shows as hours and minutes, so a birthday tomorrow shows 0 days and the hours left until midnight.',
    },
    {
        q: 'What if the birthday is on 29 February?',
        a: 'In a year without a 29 February the countdown runs to 28 February, and a note says so. In a leap year it runs to 29 February.',
    },
    {
        q: 'Can I share the countdown with someone?',
        a: 'Yes. Share the countdown link and it opens with the same day and month already chosen. It holds only the day and month, in a part of the address that is never sent to a server, so no name or year travels with it.',
    },
    {
        q: 'Is my information saved or sent anywhere?',
        a: 'A name and relationship, if you add them, are kept in this browser tab only and are never sent. Analytics only records that a result was shown, not the date, the name or the age. Nothing about the birthday is stored on our servers.',
    },
];

export default function BirthdayCountdownPage() {
    const related = [
        { name: 'Age calculator', href: '/tools/age-calculator' },
        { name: 'Wishes by age', href: '/ages' },
        ...compact([
            liveOccasionLink('christmas'),
            liveOccasionLink('new-year'),
            liveOccasionLink('diwali'),
            liveWishLink('best-friend'),
            liveWishLink('belated'),
        ]),
    ];

    return (
        <ToolPageShell
            crumbs={CRUMBS}
            schemas={[
                getBreadcrumbSchema(SITE_URL, CRUMBS),
                getToolSchema(SITE_URL, { name: 'Birthday Countdown', description: DESCRIPTION, path: PATH }),
                getFAQSchema(FAQS),
            ]}
            h1="Birthday Countdown: How Many Days to Go?"
            intro="Pick the day and month. See the time left, the weekday it falls on and the age they turn."
            island={<BirthdayCountdown relationships={GENERATOR_RELATIONSHIPS} midnightLine={MIDNIGHT_LINE} />}
            sections={SECTIONS}
            faqs={FAQS}
            related={related}
            cta={{
                title: 'Their birthday is coming. Make the card.',
                sub: 'A gift box they tap open, your words inside, and candles they blow out for real. Free, in about a minute.',
            }}
        />
    );
}
