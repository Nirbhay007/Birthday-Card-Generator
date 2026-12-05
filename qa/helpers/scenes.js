/**
 * Helpers for the scenes specs (memory lane, night sky): photo entries with
 * years and captions, a JPEG that carries EXIF (a date and a GPS fix), and the
 * owner-only photos route.
 */
const fs = require('node:fs');
const path = require('node:path');
const { BASE_URL, repoRoot } = require('../env');

const SAMPLE_JPEG = path.join(repoRoot, 'public', 'sample-memory.jpg');

/** The three dated illustrations the demos use (public/demo), absolute so the card route stores them. */
const LANE_URL = {
  2009: `${BASE_URL}/demo/lane-2009.svg`,
  2014: `${BASE_URL}/demo/lane-2014.svg`,
  2019: `${BASE_URL}/demo/lane-2019.svg`,
};
const UNDATED_URL = `${BASE_URL}/sample-memory.jpg`;

/**
 * Four photos in the order a creator might drop them, not the order they were
 * taken: 2014, 2019, 2009 and one with no year. Captions are plain text.
 */
function laneEntries() {
  return [
    { url: LANE_URL[2014], year: 2014, month: 11, caption: 'Kite day on the hill' },
    { url: LANE_URL[2019], year: 2019, month: 5, caption: 'Our first trip, just us and the sea' },
    { url: LANE_URL[2009], year: 2009, caption: 'The cake leaned. You called it perfect.' },
    UNDATED_URL,
  ];
}

/** Birth details as the create route takes them (Pune, 14 March 2001, 9:40 pm). */
const PUNE = 'g1259229';
function puneBorn(overrides = {}) {
  return { on: '2001-03-14', time: '21:40', placeId: PUNE, ...overrides };
}

// ── A JPEG with EXIF ────────────────────────────────────────────────────

function ascii(text) {
  return Buffer.from(`${text}\0`, 'latin1');
}

function rational(buffer, offset, numerator, denominator) {
  buffer.writeUInt32LE(numerator, offset);
  buffer.writeUInt32LE(denominator, offset + 4);
}

/**
 * A little-endian TIFF block: IFD0 -> (Exif IFD with DateTimeOriginal) and
 * (GPS IFD with a latitude and longitude). Tags are written in ascending
 * order, as the spec asks.
 */
function exifTiff({ date, gps }) {
  const stamp = ascii(date); // 'YYYY:MM:DD HH:MM:SS\0' = 20 bytes
  const ifd0Entries = gps ? 2 : 1;
  const ifd0Size = 2 + ifd0Entries * 12 + 4;
  const exifOffset = 8 + ifd0Size;
  const exifSize = 2 + 12 + 4;
  const stampOffset = exifOffset + exifSize;
  const gpsOffset = stampOffset + stamp.length;
  const gpsEntries = 4;
  const gpsSize = 2 + gpsEntries * 12 + 4;
  const latOffset = gpsOffset + gpsSize;
  const lonOffset = latOffset + 24;
  const total = gps ? lonOffset + 24 : gpsOffset;
  const tiff = Buffer.alloc(total);

  tiff.write('II', 0, 'latin1');
  tiff.writeUInt16LE(0x002a, 2);
  tiff.writeUInt32LE(8, 4);

  let at = 8;
  tiff.writeUInt16LE(ifd0Entries, at);
  at += 2;
  // 0x8769 Exif IFD pointer (LONG)
  tiff.writeUInt16LE(0x8769, at);
  tiff.writeUInt16LE(4, at + 2);
  tiff.writeUInt32LE(1, at + 4);
  tiff.writeUInt32LE(exifOffset, at + 8);
  at += 12;
  if (gps) {
    // 0x8825 GPS IFD pointer (LONG)
    tiff.writeUInt16LE(0x8825, at);
    tiff.writeUInt16LE(4, at + 2);
    tiff.writeUInt32LE(1, at + 4);
    tiff.writeUInt32LE(gpsOffset, at + 8);
    at += 12;
  }
  tiff.writeUInt32LE(0, at); // no IFD1

  at = exifOffset;
  tiff.writeUInt16LE(1, at);
  at += 2;
  // 0x9003 DateTimeOriginal (ASCII, 20 bytes: stored out of line)
  tiff.writeUInt16LE(0x9003, at);
  tiff.writeUInt16LE(2, at + 2);
  tiff.writeUInt32LE(stamp.length, at + 4);
  tiff.writeUInt32LE(stampOffset, at + 8);
  at += 12;
  tiff.writeUInt32LE(0, at);
  stamp.copy(tiff, stampOffset);

  if (gps) {
    at = gpsOffset;
    tiff.writeUInt16LE(gpsEntries, at);
    at += 2;
    // 0x0001 GPSLatitudeRef 'N'
    tiff.writeUInt16LE(0x0001, at);
    tiff.writeUInt16LE(2, at + 2);
    tiff.writeUInt32LE(2, at + 4);
    tiff.write('N\0', at + 8, 'latin1');
    at += 12;
    // 0x0002 GPSLatitude: 18 deg 31 min 12 s (Pune)
    tiff.writeUInt16LE(0x0002, at);
    tiff.writeUInt16LE(5, at + 2);
    tiff.writeUInt32LE(3, at + 4);
    tiff.writeUInt32LE(latOffset, at + 8);
    at += 12;
    // 0x0003 GPSLongitudeRef 'E'
    tiff.writeUInt16LE(0x0003, at);
    tiff.writeUInt16LE(2, at + 2);
    tiff.writeUInt32LE(2, at + 4);
    tiff.write('E\0', at + 8, 'latin1');
    at += 12;
    // 0x0004 GPSLongitude: 73 deg 51 min 36 s
    tiff.writeUInt16LE(0x0004, at);
    tiff.writeUInt16LE(5, at + 2);
    tiff.writeUInt32LE(3, at + 4);
    tiff.writeUInt32LE(lonOffset, at + 8);
    at += 12;
    tiff.writeUInt32LE(0, at);
    [[18, 1], [31, 1], [12, 1]].forEach(([n, d], i) => rational(tiff, latOffset + i * 8, n, d));
    [[73, 1], [51, 1], [36, 1]].forEach(([n, d], i) => rational(tiff, lonOffset + i * 8, n, d));
  }
  return tiff;
}

const pad = (n) => String(n).padStart(2, '0');

/**
 * The site's sample photo with an EXIF block added (APP1, right after the
 * JFIF header): DateTimeOriginal `year:month:day 10:20:30` and, unless
 * `gps: false`, a GPS fix in Pune. It still decodes like the original, so the
 * browser's compressor and the upload route treat it as a real camera photo.
 *
 *   buildExifJpeg({ year = 2016, month = 5, day = 14, gps = true }) -> Buffer
 */
function buildExifJpeg({ year = 2016, month = 5, day = 14, gps = true } = {}) {
  const source = fs.readFileSync(SAMPLE_JPEG);
  const tiff = exifTiff({ date: `${year}:${pad(month)}:${pad(day)} 10:20:30`, gps });
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const app1 = Buffer.alloc(4);
  app1.writeUInt16BE(0xffe1, 0);
  app1.writeUInt16BE(payload.length + 2, 2);

  // Insert after the JFIF APP0 segment when the file starts with one.
  let at = 2;
  if (source[2] === 0xff && source[3] === 0xe0) at = 4 + source.readUInt16BE(4);
  return Buffer.concat([source.subarray(0, at), app1, payload, source.subarray(at)]);
}

/** The segments before the image data: [{ marker, length, label }] (label: the first bytes of an APPn, as text). */
function jpegSegments(bytes) {
  const buffer = Buffer.from(bytes);
  const segments = [];
  let at = 2;
  while (at + 3 < buffer.length && buffer[at] === 0xff) {
    const marker = buffer[at + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const length = buffer.readUInt16BE(at + 2);
    const label = marker >= 0xe0 && marker <= 0xef ? buffer.subarray(at + 4, at + 4 + 6).toString('latin1').replace(/\0/g, '') : '';
    segments.push({ marker, length, label });
    at += 2 + length;
  }
  return segments;
}

/** True when the JPEG still has an Exif APP1 segment. */
function hasExif(bytes) {
  return jpegSegments(bytes).some((segment) => segment.marker === 0xe1 && segment.label.startsWith('Exif'));
}

// ── The routes ──────────────────────────────────────────────────────────

/** POST /api/upload as the create form does. -> the parsed body (a failed upload throws). */
async function uploadPhoto(request, ip, { name = 'photo.jpg', mimeType = 'image/jpeg', buffer }) {
  const res = await request.post('/api/upload', {
    headers: { 'x-forwarded-for': ip },
    multipart: { kind: 'photo', file: { name, mimeType, buffer } },
  });
  const body = await res.json().catch(() => ({}));
  if (res.status() !== 200 || !body.success || !body.url) {
    throw new Error(`uploadPhoto failed (${res.status()}): ${JSON.stringify(body)}`);
  }
  return body;
}

/** GET /api/birthday/[id]/photos. A falsy `token` sends none. -> the raw response. */
function getOwnerPhotos(request, ip, id, token) {
  return request.get(`/api/birthday/${id}/photos`, {
    headers: { 'x-forwarded-for': ip, ...(token ? { 'x-edit-token': token } : {}) },
  });
}

/** PUT /api/birthday/[id]/photos. `data` is sent as JSON. -> the raw response. */
function putOwnerPhotos(request, ip, id, token, data) {
  return request.put(`/api/birthday/${id}/photos`, {
    headers: { 'x-forwarded-for': ip, ...(token ? { 'x-edit-token': token } : {}) },
    data,
  });
}

module.exports = {
  LANE_URL,
  UNDATED_URL,
  PUNE,
  laneEntries,
  puneBorn,
  buildExifJpeg,
  jpegSegments,
  hasExif,
  uploadPhoto,
  getOwnerPhotos,
  putOwnerPhotos,
};
