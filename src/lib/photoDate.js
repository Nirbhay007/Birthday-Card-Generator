/**
 * When was this photo taken? For the memory lane's year badge.
 *
 *   readPhotoDate(file) → { year, month, source } | null
 *     source 'exif'  the camera's DateTimeOriginal (or CreateDate), read from
 *                    the original file before it is compressed
 *     source 'name'  a date in the file name (IMG-20160812-WA0003.jpg)
 *   Never lastModified: it is the day the file was copied, not the day of the
 *   photo. Never throws, never blocks the upload for long.
 *
 * Browser only. exifr's lite build (JPEG + HEIC, about 12 KB gzipped) loads on
 * the first photo. GPS and every other tag are not parsed.
 */

export const DATE_SOURCE_LABEL = { exif: 'from photo', name: 'from file name' };

const MIN_YEAR = 1900;
// A phone that cannot reach its tags must not stall the uploader.
const READ_TIMEOUT_MS = 2500;

// Four digits of year, then month and day, not part of a longer number. A
// trailing six digits are a time (yyyymmddhhmmss), which is fine.
const NAME_DATE = /(?<![0-9])((?:19|20)[0-9]{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12][0-9]|3[01])(?:[0-9]{6})?(?![0-9])/;

function plausible(year, month, now) {
    if (!Number.isInteger(year) || year < MIN_YEAR) return null;
    const current = new Date(now);
    if (year > current.getFullYear()) return null;
    return { year, month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : null };
}

/** 'IMG-20160812-WA0003.jpg' → { year: 2016, month: 8 }; null when the name carries no date. */
export function dateFromFileName(name, now = Date.now()) {
    const match = NAME_DATE.exec(typeof name === 'string' ? name : '');
    return match ? plausible(Number(match[1]), Number(match[2]), now) : null;
}

let exifrLoad = null;
function loadExifr() {
    exifrLoad ||= import('exifr/dist/lite.esm.mjs')
        .then((mod) => mod.parse)
        .catch(() => {
            exifrLoad = null; // offline once, fine later
            return null;
        });
    return exifrLoad;
}

async function dateFromExif(file, now) {
    const parse = await loadExifr();
    if (!parse) return null;
    // Only the two date tags of the Exif block: no GPS, no camera, no thumbnail.
    // (`pick` and `tiff: true` do not work in the lite build; `tiff: true` also turns GPS back on.)
    const tags = await parse(file, { exif: ['DateTimeOriginal', 'CreateDate'], ifd0: false, gps: false });
    for (const value of [tags?.DateTimeOriginal, tags?.CreateDate]) {
        // Cameras that lost their clock write 0000:00:00, which is not a Date.
        if (!(value instanceof Date) || Number.isNaN(value.getTime())) continue;
        // EXIF has no zone: exifr builds the Date in local time, so local getters give the written year and month.
        const found = plausible(value.getFullYear(), value.getMonth() + 1, now);
        if (found) return found;
    }
    return null;
}

/** → { year, month, source } | null. `month` is null when unknown. */
export async function readPhotoDate(file, now = Date.now()) {
    if (!file) return null;
    try {
        let timer;
        const timeout = new Promise((resolve) => {
            timer = setTimeout(() => resolve(null), READ_TIMEOUT_MS);
        });
        const fromExif = await Promise.race([dateFromExif(file, now), timeout]).finally(() => clearTimeout(timer));
        if (fromExif) return { ...fromExif, source: 'exif' };
    } catch {
        // Unreadable tags fall through to the file name.
    }
    const fromName = dateFromFileName(file.name, now);
    return fromName ? { ...fromName, source: 'name' } : null;
}
