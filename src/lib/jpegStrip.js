/**
 * Lossless JPEG metadata strip: a photo may keep the pixels, never the EXIF
 * (GPS, camera, time), XMP, IPTC, comments or an embedded thumbnail.
 *
 * Isomorphic and dependency-free (Uint8Array in, Uint8Array out), so the same
 * code runs in the upload route and as the browser's fallback when a canvas
 * re-encode is not possible. It copies segments, it never decodes or
 * re-compresses, so the picture is byte-identical.
 *
 * Kept: every non-application segment (quantisation and Huffman tables, frame
 * and scan headers, restart intervals), a bare JFIF header, an ICC colour
 * profile and Adobe's colour-transform tag (without those colours shift).
 * Dropped: every other APPn segment (Exif, XMP, IPTC, MPF, JFXX, Samsung and
 * Google extensions), comments, and anything after the end-of-image marker
 * (motion-photo videos and depth maps ride there). The EXIF orientation goes
 * with the rest: the client re-encode bakes the rotation in first, and this is
 * the server's safety net, not the way photos are normally turned upright.
 *
 * stripJpegMetadata(bytes) → Uint8Array
 *   bytes: Uint8Array, Buffer or ArrayBuffer. Not a JPEG (no FFD8 start) →
 *   returned as given. A segment that runs past the end of the data is
 *   dropped with everything after it, so a truncated file never keeps its
 *   metadata.
 */

const APP0 = 0xe0;
const APP2 = 0xe2;
const APP14 = 0xee;
const COM = 0xfe;
const SOS = 0xda;
const EOI = 0xd9;

function startsWith(bytes, at, text) {
    for (let i = 0; i < text.length; i += 1) {
        if (bytes[at + i] !== text.charCodeAt(i)) return false;
    }
    return true;
}

/** Whether an application or comment segment (marker, payload at [from, end)) is worth keeping. */
function keepApp(marker, bytes, from, end) {
    const length = end - from;
    // JFIF 1.0x header with no thumbnail: 5 + 2 + 1 + 2 + 2 + 1 + 1 bytes.
    if (marker === APP0) return length === 14 && startsWith(bytes, from, 'JFIF\0') && bytes[from + 12] === 0 && bytes[from + 13] === 0;
    if (marker === APP2) return length > 14 && startsWith(bytes, from, 'ICC_PROFILE\0');
    if (marker === APP14) return length === 12 && startsWith(bytes, from, 'Adobe');
    return false;
}

export function stripJpegMetadata(input) {
    const src = input instanceof Uint8Array ? input : new Uint8Array(input);
    const n = src.length;
    if (n < 4 || src[0] !== 0xff || src[1] !== 0xd8) return src;

    const parts = [src.subarray(0, 2)];
    let pos = 2;
    while (pos + 1 < n) {
        if (src[pos] !== 0xff) break; // lost sync between segments: nothing more to trust
        const marker = src[pos + 1];
        if (marker === 0xff) { // fill byte before a marker
            pos += 1;
            continue;
        }
        if (marker === EOI) {
            parts.push(src.subarray(pos, pos + 2));
            break;
        }
        // Markers without a length: TEM, SOI, RST0-7.
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
            parts.push(src.subarray(pos, pos + 2));
            pos += 2;
            continue;
        }
        if (marker === 0x00 || pos + 4 > n) break;
        const length = (src[pos + 2] << 8) | src[pos + 3];
        const end = pos + 2 + length;
        if (length < 2 || end > n) break;

        if (marker === SOS) {
            // The scan header, then entropy-coded data up to the next real marker
            // (FF00 is a stuffed byte, FFD0-D7 a restart, FFFF a fill byte).
            let q = end;
            while (q + 1 < n) {
                const next = src[q + 1];
                if (src[q] === 0xff && next !== 0x00 && next !== 0xff && (next < 0xd0 || next > 0xd7)) break;
                q += 1;
            }
            if (q + 1 >= n) {
                parts.push(src.subarray(pos, n)); // truncated scan: keep what is there
                break;
            }
            parts.push(src.subarray(pos, q));
            pos = q;
            continue;
        }

        const isApp = (marker >= APP0 && marker <= 0xef) || marker === COM;
        if (!isApp || keepApp(marker, src, pos + 4, end)) parts.push(src.subarray(pos, end));
        pos = end;
    }

    let total = 0;
    for (const part of parts) total += part.length;
    const out = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
        out.set(part, at);
        at += part.length;
    }
    return out;
}
