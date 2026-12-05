import AgeCalculator from '@/components/tools/AgeCalculator';
import ToolPageShell from '@/components/tools/ToolPageShell';
import { compact, liveOccasionLink, liveWishLink } from '@/components/tools/toolLinks';
import { AGE_PAGES } from '@/lib/ageWishesData';
import { getBreadcrumbSchema, getFAQSchema, getToolSchema } from '@/lib/seo';
import { SITE_NAME, SITE_URL } from '@/lib/site';

// Static shell; the daily revalidate keeps the footer's dated links current.
export const revalidate = 86400;

const PATH = '/tools/age-calculator';
const TITLE = 'Age Calculator: Exact Age, Day You Were Born, Days Lived';
const DESCRIPTION = 'Find your exact age in years, months and days, the weekday you were born, days lived and your next birthday. Free and private: it runs on your device.';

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
    { name: 'Age calculator', url: PATH },
];

const SECTIONS = [
    {
        title: 'How the age calculator works',
        paras: [
            'It counts the birthdays you have completed, then the months and days since the last one. The totals count whole calendar days between the two dates, and the weeks, months and hours come from that count. Hours are days times 24, not worked out to the minute.',
            'Dates are counted as calendar days, so your time zone or a daylight saving change never moves the answer by a day. The only thing taken from your device is today’s date.',
        ],
    },
    {
        title: 'Age as on a date, for forms and exams',
        paras: [
            'Many forms ask for your age as on a cut-off date, such as 1 July or the last day to apply. Tick Age as on a different date, pick that day, and the calculator gives your exact age on it.',
            'The next birthday, the weekday you were born and your sun sign do not depend on that date. They always follow your date of birth and today.',
        ],
    },
    {
        title: 'Born on 29 February',
        paras: [
            'A year without a 29 February has no day for your birthday, so this calculator counts it on 28 February in those years and on 29 February in leap years. Some places count 1 March instead. If a form or a legal document needs one exact rule, follow its own.',
        ],
    },
    {
        title: 'What you get from one date',
        paras: [],
        items: [
            'Your exact age in years, months and days.',
            'How many months, weeks, days and hours you have lived.',
            'The weekday you were born.',
            'Your next birthday: its weekday, the days to go and the age you turn.',
            'Your 10,000th day, the day you turn 10,000 days old. For most people that falls at 27 years and 4 or 5 months.',
            'Your sun sign, for fun. Sign dates differ by a day between sources, and Vedic astrology uses different ones.',
        ],
    },
    {
        title: 'Make a card for the next birthday',
        paras: [
            'Turning a milestone age soon? Use the card button under your result. It starts a free birthday card with the date and the age already filled in, and this page keeps no copy of the date.',
        ],
    },
];

const FAQS = [
    {
        q: 'How do I calculate my exact age?',
        a: 'Choose your day, month and year of birth. The calculator shows your age in years, months and days as of today, plus the totals in months, weeks, days and hours. It updates as soon as you change a field, so there is no button to press.',
    },
    {
        q: 'How do I find my age as on a particular date?',
        a: 'Tick Age as on a different date and choose the date. The result switches to your exact age on that day, which is what school, exam and job forms usually ask for. The date can be in the past or up to thirty years ahead.',
    },
    {
        q: 'What day of the week was I born?',
        a: 'It is listed under your age as Born on a, worked out from the calendar for your date of birth. The same result sits in the picture you can share.',
    },
    {
        q: 'How is a 29 February birthday counted?',
        a: 'In a year without a 29 February the birthday is counted on 28 February. So someone born on 29 February 2000 turns 27 on 28 February 2027 and 28 on 29 February 2028. Some places use 1 March, so follow the rule of the form you are filling in.',
    },
    {
        q: 'Is my date of birth stored or sent anywhere?',
        a: 'No. The sums run in your browser. The date is not put in the page address, not saved and not sent in analytics, which only counts that a result was shown. The share picture is also drawn on your device.',
    },
];

export default function AgeCalculatorPage() {
    const agePages = AGE_PAGES.map((a) => Number(a.age));
    const related = [
        { name: 'Birthday countdown', href: '/tools/birthday-countdown' },
        { name: 'Wishes by age', href: '/ages' },
        ...compact([liveWishLink('milestones'), liveWishLink('funny'), liveOccasionLink('anniversary')]),
    ];

    return (
        <ToolPageShell
            crumbs={CRUMBS}
            schemas={[
                getBreadcrumbSchema(SITE_URL, CRUMBS),
                getToolSchema(SITE_URL, { name: 'Age Calculator', description: DESCRIPTION, path: PATH }),
                getFAQSchema(FAQS),
            ]}
            h1="Age Calculator: Exact Age and Days Lived"
            intro="Choose a date of birth. The sums run on your device, and nothing you enter is sent anywhere."
            island={<AgeCalculator agePages={agePages} />}
            sections={SECTIONS}
            faqs={FAQS}
            related={related}
            cta={{
                title: 'Turn the date into a birthday surprise',
                sub: 'A gift box they tap open, your words inside, and candles they blow out for real. Free, in about a minute.',
            }}
        />
    );
}
