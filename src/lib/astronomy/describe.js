/**
 * Words for the night-sky scene: heading, facts list and the accessible
 * description of the canvas. Pure string work: dates are formatted from the
 * 'YYYY-MM-DD' and 'HH:MM' text, never through a time zone.
 */

import { project } from './project.js';
import { PLANET_MAG_LIMIT } from './sky.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatDate(on) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(on || '');
    if (!m) return '';
    const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
    return `${weekday}, ${day} ${MONTHS[month - 1]} ${year}`;
}

function formatTime(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
    if (!m) return '';
    const hour = Number(m[1]);
    return `${hour % 12 || 12}:${m[2]} ${hour < 12 ? 'am' : 'pm'}`;
}

function listNames(names) {
    return names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/**
 * @param {object} sky From computeSky().
 * @param {{ on: string, time?: string | null, place?: { name: string } | null }} born
 *   `on` 'YYYY-MM-DD', `time` 'HH:MM' local to the birthplace (absent: the sky is drawn for 10 pm), `place.name`.
 * @param {string} name The person's name, shown as given.
 * @returns {{ title: string, subtitle: string, lines: string[], aria: string }}
 *   `lines` are the facts under the chart, e.g. 'Pune, 9:40 pm', 'Moon: 98% lit, waning gibbous'.
 */
export function describeSky(sky, born, name) {
    const title = `The sky the night ${name} was born`;
    const subtitle = formatDate(born.on);
    const place = born.place?.name || '';
    const time = formatTime(born.time);
    const horizon = sky.mode === 'horizon';
    const lines = [];

    const when = time || 'around 10 pm (time not given)';
    lines.push(place ? `${place}, ${when}` : when[0].toUpperCase() + when.slice(1));
    if (!horizon) lines.push('No birthplace added, so this view is centred on the moon');

    lines.push(`Moon: ${Math.round(sky.moon.fraction * 100)}% lit, ${sky.moon.phaseName}`);
    if (horizon && sky.moon.alt < 0) lines.push('The moon was below the horizon');

    // In daylight the planets are hidden along with the stars, so listing them would mislead.
    if (sky.daylight) {
        lines.push('Born in daylight: these stars were above, hidden by the sun');
    } else {
        const bright = sky.planets
            .filter((p) => p.mag <= PLANET_MAG_LIMIT && project(p.vec, sky, 1).visible)
            .sort((a, b) => a.mag - b.mag)
            .map((p) => p.label);
        if (bright.length) lines.push(`${horizon ? 'Planets above the horizon' : 'Planets near the moon'}: ${listNames(bright)}`);
        else if (horizon) lines.push('No bright planets above the horizon');
    }

    return {
        title,
        subtitle,
        lines,
        aria: `Night sky chart. ${title}${subtitle ? `, ${subtitle}` : ''}. ${lines.join('. ')}. Their name is drawn among the stars in gold.`,
    };
}
