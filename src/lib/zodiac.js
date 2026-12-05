/**
 * Western sun signs, for fun: the sign is a lookup by month and day, with the
 * usual tropical cut-off dates (they can differ by a day between sources, and
 * Vedic astrology uses other dates). Pure (no imports).
 *
 *   zodiacOf(3, 14)  → { id: 'pisces', name: 'Pisces', element: 'Water', from: 'Feb 19', to: 'Mar 20' }
 */

// Each sign starts on this month/day, in calendar order from 20 January.
const SIGNS = [
    { id: 'aquarius', name: 'Aquarius', element: 'Air', month: 1, day: 20, from: 'Jan 20', to: 'Feb 18' },
    { id: 'pisces', name: 'Pisces', element: 'Water', month: 2, day: 19, from: 'Feb 19', to: 'Mar 20' },
    { id: 'aries', name: 'Aries', element: 'Fire', month: 3, day: 21, from: 'Mar 21', to: 'Apr 19' },
    { id: 'taurus', name: 'Taurus', element: 'Earth', month: 4, day: 20, from: 'Apr 20', to: 'May 20' },
    { id: 'gemini', name: 'Gemini', element: 'Air', month: 5, day: 21, from: 'May 21', to: 'Jun 20' },
    { id: 'cancer', name: 'Cancer', element: 'Water', month: 6, day: 21, from: 'Jun 21', to: 'Jul 22' },
    { id: 'leo', name: 'Leo', element: 'Fire', month: 7, day: 23, from: 'Jul 23', to: 'Aug 22' },
    { id: 'virgo', name: 'Virgo', element: 'Earth', month: 8, day: 23, from: 'Aug 23', to: 'Sep 22' },
    { id: 'libra', name: 'Libra', element: 'Air', month: 9, day: 23, from: 'Sep 23', to: 'Oct 22' },
    { id: 'scorpio', name: 'Scorpio', element: 'Water', month: 10, day: 23, from: 'Oct 23', to: 'Nov 21' },
    { id: 'sagittarius', name: 'Sagittarius', element: 'Fire', month: 11, day: 22, from: 'Nov 22', to: 'Dec 21' },
    { id: 'capricorn', name: 'Capricorn', element: 'Earth', month: 12, day: 22, from: 'Dec 22', to: 'Jan 19' },
];

export const ZODIAC_SIGNS = SIGNS.map(({ id, name, element, from, to }) => ({ id, name, element, from, to }));

/** The sun sign of a birthday (month 1-12, day 1-31), or null for an impossible date. */
export function zodiacOf(month, day) {
    if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) return null;
    // Before 20 January the sign is still Capricorn (it started on 22 December).
    let found = SIGNS[SIGNS.length - 1];
    for (const sign of SIGNS) {
        if (month > sign.month || (month === sign.month && day >= sign.day)) found = sign;
    }
    const { id, name, element, from, to } = found;
    return { id, name, element, from, to };
}
