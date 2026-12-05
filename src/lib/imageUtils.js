/**
 * Client-side image utility for normalizing and compressing user-uploaded photos.
 * Handles Apple HEIC/HEIF files, downscales high-megapixel camera photos,
 * and converts them into lightweight JPEGs (or WebP/PNG when the image has
 * real transparency) for fast uploads. Small GIFs pass through untouched.
 *
 * Every photo is re-encoded on the device, whatever its size, so the upload
 * carries pixels only: no EXIF (GPS position, camera, time), XMP or comments.
 * The one date a photo may keep, for the memory lane, is read from the
 * original before this runs (src/lib/photoDate.js).
 */

import { stripJpegMetadata } from './jpegStrip';

export function isHeicFile(file) {
    if (!file) return false;
    const name = (file.name || '').toLowerCase();
    const type = (file.type || '').toLowerCase();
    const hasHeicExt = name.endsWith('.heic') || name.endsWith('.heif');
    const hasHeicMime = type === 'image/heic' || type === 'image/heif';
    // Many browsers report HEIC files with empty or generic MIME types
    const hasGenericMime = !type || type === 'application/octet-stream';
    return hasHeicMime || (hasHeicExt && hasGenericMime) || hasHeicExt;
}

function heicToJpegName(file) {
    return (file?.name || 'photo.heic').replace(/\.(heic|heif)$/i, '.jpg');
}

/** Draw any decodable source onto a canvas, capped at maxDim, as a JPEG File. */
async function drawToJpeg(source, width, height, file, maxDim, quality) {
    const scale = Math.min(1, maxDim / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, targetW, targetH);
    const blob = await new Promise((res) => {
        try {
            canvas.toBlob(res, 'image/jpeg', quality);
        } catch {
            res(null);
        }
    });
    if (!blob || blob.size === 0) return null;
    return new File([blob], heicToJpegName(file), { type: 'image/jpeg' });
}

/**
 * Try native hardware-accelerated decode first (Safari on iOS & macOS).
 * Returns a JPEG File if successful, or null if not supported natively.
 */
async function tryNativeDecode(file, maxDim = 1600, quality = 0.85) {
    if (typeof window === 'undefined' || !file) return null;

    // Fast path: createImageBitmap (Safari 17+ on Apple hardware supports HEIC)
    if (typeof createImageBitmap === 'function') {
        try {
            const bmp = await createImageBitmap(file);
            const { width, height } = bmp;
            try {
                if (width && height) {
                    const jpeg = await drawToJpeg(bmp, width, height, file, maxDim, quality);
                    if (jpeg) return jpeg;
                }
            } finally {
                bmp.close?.();
            }
        } catch {
            // Not supported natively in this browser engine (e.g. Chrome / Firefox)
        }
    }

    // Older Safari decodes HEIC in <img> but not in createImageBitmap.
    let objectUrl = '';
    try {
        objectUrl = URL.createObjectURL(file);
        const img = await new Promise((resolve) => {
            const el = new Image();
            el.decoding = 'async';
            el.onload = () => resolve(el);
            el.onerror = () => resolve(null);
            el.src = objectUrl;
        });
        const width = img?.naturalWidth || 0;
        const height = img?.naturalHeight || 0;
        if (img && width && height) return await drawToJpeg(img, width, height, file, maxDim, quality);
    } catch {
        // Not decodable here either.
    } finally {
        if (objectUrl) {
            try { URL.revokeObjectURL(objectUrl); } catch { }
        }
    }

    return null;
}

/**
 * Convert HEIC using 'heic-to/csp' with a timeout.
 * Uses the CSP-safe build to prevent Content Security Policy violations in production.
 */
async function tryWasmHeicToJpeg(file, timeoutMs = 20000) {
    if (typeof window === 'undefined' || !file) return null;

    try {
        const { heicTo } = await import('heic-to/csp');
        if (typeof heicTo !== 'function') return null;

        const conversionPromise = heicTo({
            blob: file,
            type: 'image/jpeg',
            quality: 0.86,
        });

        const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('HEIC conversion timed out')), timeoutMs)
        );

        const convertedBlob = await Promise.race([conversionPromise, timeoutPromise]);
        if (!convertedBlob || convertedBlob.size === 0) return null;

        const newFileName = (file.name || 'photo.heic').replace(/\.(heic|heif)$/i, '.jpg');
        return new File([convertedBlob], newFileName, { type: 'image/jpeg' });
    } catch (err) {
        console.warn('WASM HEIC conversion error:', err);
        return null;
    }
}

/**
 * Dynamically converts a HEIC/HEIF File or Blob to a standard JPEG File in the browser.
 * Never hands back raw HEIC: Chrome on Android and Windows cannot show it, so
 * a passed-through file would be a broken photo (even the cover) for most
 * recipients. When neither the browser nor the WASM decoder can read it, this
 * throws an Error whose message tells the creator what to do instead.
 */
export async function convertHeicToJpeg(file) {
    if (typeof window === 'undefined' || !file) return file;

    // 1. Try native decoding first (Safari / iOS hardware-accelerated, ~20ms)
    try {
        const nativeResult = await tryNativeDecode(file);
        if (nativeResult) return nativeResult;
    } catch (err) {
        console.warn('Native HEIC decode attempt failed:', err);
    }

    // 2. Try CSP-safe libheif WASM worker (Chrome, Firefox, Edge). Slow
    //    phones need the room: the uploader shows "Preparing photo N of M".
    try {
        const wasmResult = await tryWasmHeicToJpeg(file);
        if (wasmResult) return wasmResult;
    } catch (err) {
        console.warn('WASM HEIC conversion attempt failed:', err);
    }

    // 3. Unreadable here: never upload it as-is.
    throw new Error('This browser couldn’t convert this HEIC photo. Save it as JPG (or take a screenshot of it) and add it again.');
}

const GIF_PASSTHROUGH_MAX = 5 * 1024 * 1024; // matches the upload route's photo limit
// Formats that can carry transparency. Re-encoding these as JPEG would paint
// every transparent pixel black, so they keep an alpha-capable format.
const ALPHA_CAPABLE = ['image/png', 'image/webp', 'image/avif', 'image/gif'];

function isGif(file) {
    const type = (file?.type || '').toLowerCase();
    return type === 'image/gif' || /\.gif$/i.test(file?.name || '');
}

function isJpeg(file) {
    const type = (file?.type || '').toLowerCase();
    return type === 'image/jpeg' || /\.jpe?g$/i.test(file?.name || '');
}

function canCarryAlpha(file) {
    const type = (file?.type || '').toLowerCase();
    if (ALPHA_CAPABLE.includes(type)) return true;
    return /\.(png|webp|avif|gif)$/i.test(file?.name || '');
}

/**
 * True when any sampled pixel is not fully opaque. Samples a grid (at most
 * ~65k pixels) so a 1600px photo costs a few milliseconds, not a full scan.
 */
function hasRealAlpha(ctx, width, height) {
    try {
        const { data } = ctx.getImageData(0, 0, width, height);
        const pixels = width * height;
        const stride = Math.max(1, Math.floor(pixels / 65536));
        for (let i = 0; i < pixels; i += stride) {
            if (data[i * 4 + 3] < 255) return true;
        }
        // Always check the four corners: transparent padding lives there.
        const corners = [0, width - 1, (height - 1) * width, height * width - 1];
        return corners.some((i) => data[i * 4 + 3] < 255);
    } catch {
        // Tainted or unreadable canvas: assume transparency to stay safe.
        return true;
    }
}

function canvasToBlob(canvas, type, quality) {
    return new Promise((resolve) => {
        try {
            canvas.toBlob((blob) => resolve(blob || null), type, quality);
        } catch {
            resolve(null);
        }
    });
}

function renameTo(name, ext) {
    return (name || 'photo').replace(/\.[^.]+$/, '').slice(0, 80) + '.' + ext;
}

/**
 * For a file the canvas could not decode or encode. A JPEG keeps its pixels
 * byte for byte and loses its EXIF, XMP and comments (lossless); anything else
 * goes on as it is, because a format this browser cannot decode carries no
 * EXIF reader either, and /api/upload strips JPEGs again on arrival.
 */
async function withoutMetadata(file) {
    if (!isJpeg(file)) return file;
    try {
        const stripped = stripJpegMetadata(new Uint8Array(await file.arrayBuffer()));
        return new File([stripped], file.name, { type: 'image/jpeg' });
    } catch {
        return file;
    }
}

/**
 * Downscales and compresses an image File using HTML Canvas.
 * - Handles HEIC conversion first if required.
 * - GIFs up to 5MB pass through untouched (keeps animation; a GIF has no EXIF).
 * - Everything else is redrawn on a canvas, whatever its size, which drops
 *   EXIF/GPS and bakes the camera rotation into the pixels.
 * - Caps max dimension at `maxDim` (default 1600px).
 * - Opaque images are encoded as JPEG at `quality` (default 0.82).
 * - Images with real transparency (PNG/WebP/AVIF/GIF with alpha) are encoded
 *   as WebP (quality .86) when the canvas supports it, otherwise PNG. Never
 *   JPEG, which would turn the transparent areas black.
 * - If the canvas cannot be used, a JPEG is stripped losslessly instead.
 */
export async function compressAndNormalizeImage(file, maxDim = 1600, quality = 0.82) {
    if (!file) return file;

    let workFile = file;

    // 1. Convert HEIC to JPEG if needed
    if (isHeicFile(workFile)) {
        workFile = await convertHeicToJpeg(workFile);
    }

    // convertHeicToJpeg either returns a JPEG or throws: raw HEIC never goes on.
    if (isHeicFile(workFile)) {
        throw new Error('This browser couldn’t convert this HEIC photo. Save it as JPG (or take a screenshot of it) and add it again.');
    }

    // 2. Animated GIFs: the canvas would keep only the first frame.
    if (isGif(workFile) && workFile.size <= GIF_PASSTHROUGH_MAX) {
        return workFile;
    }

    // 3. If it's not an image MIME type and doesn't look like an image, return as-is
    const isImageLike =
        (workFile.type && workFile.type.startsWith('image/')) ||
        /\.(jpe?g|png|webp|gif|bmp|tiff?|avif|ico)$/i.test(workFile.name || '');

    if (!isImageLike) {
        return workFile;
    }

    if (typeof window === 'undefined') return workFile;

    // 4. Decode and re-encode using Image + Canvas
    const img = await new Promise((resolve) => {
        let objectUrl = '';
        try {
            objectUrl = URL.createObjectURL(workFile);
        } catch {
            resolve(null);
            return;
        }
        const el = new Image();
        el.decoding = 'async';
        el.onload = () => resolve({ el, objectUrl });
        el.onerror = () => {
            try { URL.revokeObjectURL(objectUrl); } catch { }
            console.warn('Could not decode image for canvas compression, returning workFile');
            resolve(null);
        };
        el.src = objectUrl;
    });
    if (!img) return withoutMetadata(workFile);

    try {
        const { el } = img;
        const width = el.naturalWidth || el.width;
        const height = el.naturalHeight || el.height;
        if (!width || !height) return await withoutMetadata(workFile);

        const scale = Math.min(1, maxDim / Math.max(width, height));
        const targetWidth = Math.max(1, Math.round(width * scale));
        const targetHeight = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: canCarryAlpha(workFile) });
        if (!ctx) return await withoutMetadata(workFile);
        ctx.drawImage(el, 0, 0, targetWidth, targetHeight);

        const transparent = canCarryAlpha(workFile) && hasRealAlpha(ctx, targetWidth, targetHeight);
        if (transparent) {
            const webp = await canvasToBlob(canvas, 'image/webp', 0.86);
            // Browsers without WebP encoding silently hand back a PNG.
            if (webp && webp.type === 'image/webp') {
                return new File([webp], renameTo(workFile.name, 'webp'), { type: 'image/webp' });
            }
            const png = await canvasToBlob(canvas, 'image/png');
            if (png && png.size > 0) {
                return new File([png], renameTo(workFile.name, 'png'), { type: 'image/png' });
            }
            return await withoutMetadata(workFile);
        }

        const jpeg = await canvasToBlob(canvas, 'image/jpeg', quality);
        if (!jpeg) return await withoutMetadata(workFile);
        return new File([jpeg], renameTo(workFile.name, 'jpg'), { type: 'image/jpeg' });
    } catch (err) {
        console.warn('Canvas compression error:', err);
        return await withoutMetadata(workFile);
    } finally {
        try { URL.revokeObjectURL(img.objectUrl); } catch { }
    }
}
