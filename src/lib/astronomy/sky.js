/**
 * The real sky at one instant, for the night-sky scene (astronomy-engine,
 * MIT, good to about one arcminute). Browser-safe and pure; a few
 * milliseconds per call.
 *
 * Every direction is a unit vector [x, y, z] in the J2000 equatorial frame
 * (x: March equinox, y: 6h, z: north pole) - the frame stars.js uses - so
 * stars, planets, Sun and Moon all go through project() the same way.
 * Altitudes are geometric (no refraction) and topocentric when a place is
 * given; azimuth is degrees from north through east.
 *
 * With a place the view is the whole sky overhead: centre = zenith, up =
 * north, a 90 degree disc whose edge is the horizon. Without one it is a
 * 40 degree disc around the Moon, celestial north up, and nothing is known
 * about the horizon (alt/az are null, daylight is false).
 */

import { Body, Equator, GeoVector, Illumination, MakeTime, MoonPhase, Observer, RotateVector, Rotation_HOR_EQJ, Vector } from 'astronomy-engine';
import { moonPhaseName } from './moonLite.js';

// Planets dimmer than this are not worth drawing or announcing.
export const PLANET_MAG_LIMIT = 3.5;
const HORIZON_FIELD_DEG = 90;
const MOON_FIELD_DEG = 40;
// Civil twilight: below this the Sun no longer hides the brighter stars.
const DAYLIGHT_ALT_DEG = -6;
const PLANETS = [
    [Body.Mercury, 'mercury', 'Mercury'],
    [Body.Venus, 'venus', 'Venus'],
    [Body.Mars, 'mars', 'Mars'],
    [Body.Jupiter, 'jupiter', 'Jupiter'],
    [Body.Saturn, 'saturn', 'Saturn'],
];

const DEG = 180 / Math.PI;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a) => scale(a, 1 / Math.hypot(a[0], a[1], a[2]));
const fromEngine = (v) => unit([v.x, v.y, v.z]);

/**
 * @param {{ instant: Date | number, lat?: number | null, lon?: number | null }} input
 *   `instant` is the birth moment as a Date or epoch milliseconds (UTC); `lat`/`lon` are degrees north/east.
 *   A missing, non-numeric or out-of-range place gives the Moon-centred view.
 * @returns {null | {
 *   mode: 'horizon' | 'moon',
 *   instant: number,                       // epoch ms
 *   place: { lat: number, lon: number } | null,
 *   centre: number[], up: number[], right: number[],  // projection basis; right is west, so east draws on the left
 *   fieldDeg: number,                      // angular radius of the disc (90 horizon, 40 moon)
 *   daylight: boolean,                     // Sun above -6 degrees (horizon mode only)
 *   sun: { vec: number[], alt: number | null, az: number | null },
 *   moon: { vec: number[], alt: number | null, az: number | null, fraction: number, phaseDeg: number,
 *           phaseName: string, waxing: boolean, limbVec: number[] },  // limbVec: tangent at the Moon, towards the Sun
 *   planets: { id: string, label: string, vec: number[], alt: number | null, az: number | null, mag: number }[],
 * }}
 *   Null for an invalid instant.
 */
export function computeSky({ instant, lat, lon } = {}) {
    const ms = instant === null || instant === undefined ? NaN : new Date(instant).getTime();
    if (!Number.isFinite(ms)) return null;
    const time = MakeTime(new Date(ms));
    const hasPlace = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
    const observer = hasPlace ? new Observer(lat, lon, 0) : null;
    const direction = (body) => fromEngine(observer ? Equator(body, time, observer, false, true).vec : GeoVector(body, time, true));

    let zenith = null;
    let north = null;
    let east = null;
    if (observer) {
        const hor = Rotation_HOR_EQJ(time, observer); // HOR axes: x north, y west, z zenith
        zenith = fromEngine(RotateVector(hor, new Vector(0, 0, 1, time)));
        north = fromEngine(RotateVector(hor, new Vector(1, 0, 0, time)));
        east = cross(north, zenith);
    }
    const horizontal = (v) =>
        zenith
            ? {
                  alt: Math.asin(Math.max(-1, Math.min(1, dot(v, zenith)))) * DEG,
                  az: (Math.atan2(dot(v, east), dot(v, north)) * DEG + 360) % 360,
              }
            : { alt: null, az: null };

    const sunVec = direction(Body.Sun);
    const moonVec = direction(Body.Moon);
    const sunPos = horizontal(sunVec);
    const moonPos = horizontal(moonVec);

    const centre = zenith || moonVec;
    const up = north || unit(sub([0, 0, 1], scale(centre, centre[2])));
    const toSun = sub(sunVec, scale(moonVec, dot(sunVec, moonVec)));
    const toSunLen = Math.hypot(toSun[0], toSun[1], toSun[2]);
    const phaseDeg = MoonPhase(time);

    return {
        mode: observer ? 'horizon' : 'moon',
        instant: ms,
        place: observer ? { lat, lon } : null,
        centre,
        up,
        right: cross(centre, up),
        fieldDeg: observer ? HORIZON_FIELD_DEG : MOON_FIELD_DEG,
        daylight: sunPos.alt !== null && sunPos.alt > DAYLIGHT_ALT_DEG,
        sun: { vec: sunVec, ...sunPos },
        moon: {
            vec: moonVec,
            ...moonPos,
            fraction: Illumination(Body.Moon, time).phase_fraction,
            phaseDeg,
            phaseName: moonPhaseName(phaseDeg),
            waxing: phaseDeg < 180,
            // Coincident Sun and Moon (a central eclipse) leave no direction; any tangent will do.
            limbVec: toSunLen > 1e-9 ? scale(toSun, 1 / toSunLen) : unit(cross(moonVec, [0, 0, 1])),
        },
        planets: PLANETS.map(([body, id, label]) => {
            const vec = direction(body);
            return { id, label, vec, ...horizontal(vec), mag: Illumination(body, time).mag };
        }),
    };
}
