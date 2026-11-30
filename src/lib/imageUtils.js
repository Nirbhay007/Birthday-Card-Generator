/**
 * Client-side image utility for normalizing and compressing user-uploaded photos.
 * Handles Apple HEIC/HEIF files, downscales high-megapixel camera photos,
 * and converts them into lightweight JPEGs (or WebP/PNG when the image has
 * real transparency) for fast uploads. Small GIFs pass through untouched.
 */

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
            if (width && height) {
                const scale = Math.min(1, maxDim / Math.max(width, height));
                const targetW = Math.max(1, Math.round(width * scale));
                const targetH = Math.max(1, Math.round(height * scale));
                const canvas = document.createElement('canvas');
                canvas.width = targetW;
                canvas.height = targetH;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(bmp, 0, 0, targetW, targetH);
                    bmp.close?.();
                    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', quality));
                    if (blob && blob.size > 0) {
                        const newName = (file.name || 'photo.heic').replace(/\.(heic|heif)$/i, '.jpg');
                        return new File([blob], newName, { type: 'image/jpeg' });
                    }
                }
                bmp.close?.();
            }
        } catch {
            // Not supported natively in this browser engine (e.g. Chrome / Firefox)
        }
    }

    return null;
}

/**
 * Convert HEIC using 'heic-to/csp' with a timeout.
 * Uses the CSP-safe build to prevent Content Security Policy violations in production.
 */
async function tryWasmHeicToJpeg(file, timeoutMs = 7000) {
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
 * Falls back gracefully if conversion is unavailable.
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

    // 2. Try CSP-safe libheif WASM worker (Chrome, Firefox, Edge)
    try {
        const wasmResult = await tryWasmHeicToJpeg(file, 7000);
        if (wasmResult) return wasmResult;
    } catch (err) {
        console.warn('WASM HEIC conversion attempt failed:', err);
    }

    // 3. Fallback: If under 5MB, pass through original file since server accepts HEIC
    if (file.size <= 5 * 1024 * 1024) {
        console.warn('Passing through original HEIC photo as fallback (≤5MB)');
        return file;
    }

    // 4. File is too large to pass through to server and couldn't be converted
    throw new Error(
        `"${file.name}" (${(file.size / (1024 * 1024)).toFixed(1)}MB) could not be converted in this browser. Please open the photo on your device and save/export it as JPG or PNG.`
    );
}

const GIF_PASSTHROUGH_MAX = 5 * 1024 * 1024; // matches the upload route's photo limit
// Formats that can carry transparency. Re-encoding these as JPEG would paint
// every transparent pixel black, so they keep an alpha-capable format.
const ALPHA_CAPABLE = ['image/png', 'image/webp', 'image/avif', 'image/gif'];

function isGif(file) {
    const type = (file?.type || '').toLowerCase();
    return type === 'image/gif' || /\.gif$/i.test(file?.name || '');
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
 * Downscales and compresses an image File using HTML Canvas.
 * - Handles HEIC conversion first if required.
 * - GIFs up to 5MB pass through untouched (keeps animation).
 * - Caps max dimension at `maxDim` (default 1600px).
 * - Opaque images are encoded as JPEG at `quality` (default 0.82).
 * - Images with real transparency (PNG/WebP/AVIF/GIF with alpha) are encoded
 *   as WebP (quality .86) when the canvas supports it, otherwise PNG. Never
 *   JPEG, which would turn the transparent areas black.
 * - Keeps already small (<300KB) JPEG/PNG/WebP files intact to avoid unnecessary recompression.
 */
export async function compressAndNormalizeImage(file, maxDim = 1600, quality = 0.82) {
    if (!file) return file;

    let workFile = file;

    // 1. Convert HEIC to JPEG if needed
    if (isHeicFile(workFile)) {
        workFile = await convertHeicToJpeg(workFile);
    }

    // If it's still HEIC (passed through under 5MB because browser couldn't convert it),
    // skip canvas recompression since non-Safari browsers cannot decode HEIC on canvas.
    if (isHeicFile(workFile)) {
        return workFile;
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

    // 4. Skip already compressed small files
    if (
        workFile.size < 300 * 1024 &&
        (workFile.type === 'image/jpeg' || workFile.type === 'image/webp' || workFile.type === 'image/png')
    ) {
        return workFile;
    }

    if (typeof window === 'undefined') return workFile;

    // 5. Decode and compress using Image + Canvas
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
    if (!img) return workFile;

    try {
        const { el } = img;
        let width = el.naturalWidth || el.width;
        let height = el.naturalHeight || el.height;
        if (!width || !height) return workFile;

        const scale = Math.min(1, maxDim / Math.max(width, height));
        const targetWidth = Math.max(1, Math.round(width * scale));
        const targetHeight = Math.max(1, Math.round(height * scale));

        // Already within bounds and a modest JPEG: no resize needed.
        if (scale >= 1 && workFile.type === 'image/jpeg' && workFile.size < 1.5 * 1024 * 1024) {
            return workFile;
        }

        const canvas = document.createElement('canvas');
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: canCarryAlpha(workFile) });
        if (!ctx) return workFile;
        ctx.drawImage(el, 0, 0, targetWidth, targetHeight);

        const transparent = canCarryAlpha(workFile) && hasRealAlpha(ctx, targetWidth, targetHeight);
        if (transparent) {
            const webp = await canvasToBlob(canvas, 'image/webp', 0.86);
            // Browsers without WebP encoding silently hand back a PNG.
            if (webp && webp.type === 'image/webp') {
                return new File([webp], renameTo(workFile.name, 'webp'), { type: 'image/webp' });
            }
            const png = await canvasToBlob(canvas, 'image/png');
            if (png && png.size > 0 && png.size < workFile.size) {
                return new File([png], renameTo(workFile.name, 'png'), { type: 'image/png' });
            }
            return workFile;
        }

        const jpeg = await canvasToBlob(canvas, 'image/jpeg', quality);
        if (!jpeg) return workFile;
        return new File([jpeg], renameTo(workFile.name, 'jpg'), { type: 'image/jpeg' });
    } catch (err) {
        console.warn('Canvas compression error:', err);
        return workFile;
    } finally {
        try { URL.revokeObjectURL(img.objectUrl); } catch { }
    }
}
