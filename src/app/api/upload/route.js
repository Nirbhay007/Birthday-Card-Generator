import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import { uploadFileToR2 } from '@/lib/r2';
import { sendEmailAlert } from '@/lib/alerts';

/**
 * POST /api/upload — FormData { file, kind? }
 *
 *   kind 'photo'  images only, ≤ 5MB, stored under photos/
 *   kind 'voice'  audio only, ≤ 5MB, stored under voice/ (Premiere voice note)
 *   kind 'music'  audio only, ≤ 8MB, stored under music/ (universe custom song)
 *   kind 'universe' images only, ≤ 5MB, stored under universe/ (Love Letter
 *                 cover and album). These live only in /premium links and
 *                 PremiumOrder.snapshotUrl, never in the Photo table, so they
 *                 get a prefix the cleanup cron's photos/ sweep never lists.
 *   no kind       legacy callers: an image goes to photos/, audio to music/
 *
 * → { success, url, name, size, kind, provider } or { success:false, error }.
 * SVG is never accepted (it can carry script), whatever the extension says.
 * Photos must really be JPEG, PNG, GIF, WebP, BMP or AVIF by their bytes
 * (the stored type follows the bytes); a raw HEIC is refused with advice,
 * because the client converts HEIC before uploading.
 *
 * A cut-off multipart body (the phone dropped the connection or the user left
 * mid-upload) answers 400 without an alert: it is the client's network, not
 * a broken upload pipeline.
 *
 * Local dev/QA without R2 credentials stores files in the OS temp dir and
 * serves them back through GET /api/upload?key=… so the create flow and
 * voice notes can be exercised end to end. Production never uses that path.
 */

// In-memory sliding-window rate limiting (40 uploads per hour per IP)
const uploadRateLimit = new Map();

function isRateLimited(ip) {
    const now = Date.now();
    const windowMs = 60 * 60 * 1000; // 1 hour
    const limit = 40; // 40 uploads per hour

    const timestamps = uploadRateLimit.get(ip) || [];
    const validTimestamps = timestamps.filter((t) => now - t < windowMs);

    if (validTimestamps.length >= limit) {
        uploadRateLimit.set(ip, validTimestamps);
        return true;
    }

    validTimestamps.push(now);
    uploadRateLimit.set(ip, validTimestamps);

    // Periodically clean up stale IPs from map
    if (uploadRateLimit.size > 500) {
        for (const [key, times] of uploadRateLimit.entries()) {
            if (times.every((t) => now - t >= windowMs)) {
                uploadRateLimit.delete(key);
            }
        }
    }

    return false;
}

const ALLOWED_IMAGE_TYPES = [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/heic',
    'image/heif',
    'image/avif',
    'image/bmp',
    'image/tiff',
    'image/x-icon',
    'image/vnd.microsoft.icon',
];
const ALLOWED_AUDIO_TYPES = [
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'audio/m4a',
    'audio/x-m4a',
    'audio/aac',
    'audio/mp4',
    'audio/webm',
];
const IMAGE_EXT = /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?|ico)$/i;
const AUDIO_EXT = /\.(mp3|m4a|wav|aac|ogg|webm)$/i;
const SVG_EXT = /\.svgz?$/i;

const CONTENT_TYPE_BY_EXT = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
    heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', bmp: 'image/bmp', tif: 'image/tiff',
    tiff: 'image/tiff', ico: 'image/x-icon',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac', ogg: 'audio/ogg', webm: 'audio/webm',
};

const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB max for photos
const MAX_VOICE_SIZE = 5 * 1024 * 1024; // 5MB max for a 60s voice note
const MAX_AUDIO_SIZE = 8 * 1024 * 1024; // 8MB max for premium music

const UNSUPPORTED = 'Unsupported file format. Please upload photos (JPG, PNG, WebP, HEIC, AVIF, GIF) or songs (MP3, M4A, WAV, AAC, OGG).';
const UNSUPPORTED_VOICE = 'Unsupported file format. Voice notes must be audio (WebM, M4A, MP4, OGG, MP3, WAV or AAC).';

const KINDS = ['photo', 'voice', 'music', 'universe'];

function cleanKind(value) {
    const kind = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return KINDS.includes(kind) ? kind : null;
}

/** 'audio/webm;codecs=opus' → 'audio/webm'. */
function baseMime(type) {
    return String(type || '').split(';')[0].trim().toLowerCase();
}

/** Images never start with '<'. Catches SVG/HTML renamed to .png. */
function looksLikeMarkup(buffer) {
    const head = buffer.subarray(0, 256).toString('utf8').replace(/^﻿/, '').trimStart();
    return head.startsWith('<');
}

// ISO-BMFF brands (bytes 8–11 after 'ftyp'): HEIC/HEIF stills and AVIF.
const HEIF_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'];
const AVIF_BRANDS = ['avif', 'avis'];

/**
 * What the bytes say the image is, whatever its name and MIME claim:
 * 'jpeg' | 'png' | 'gif' | 'webp' | 'bmp' | 'avif' | 'heif' | null.
 */
function sniffImage(buffer) {
    if (!buffer || buffer.length < 12) return null;
    const b = buffer;
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
    if (b.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif';
    if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
    if (b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
    if (b.subarray(4, 8).toString('latin1') === 'ftyp') {
        // The major brand, then the compatible brands that follow it.
        const boxSize = Math.min(b.readUInt32BE(0) || 0, b.length, 64);
        const brands = [b.subarray(8, 12).toString('latin1')];
        for (let i = 16; i + 4 <= boxSize; i += 4) brands.push(b.subarray(i, i + 4).toString('latin1'));
        if (brands.some((x) => AVIF_BRANDS.includes(x))) return 'avif';
        if (brands.some((x) => HEIF_BRANDS.includes(x))) return 'heif';
    }
    return null;
}

const SNIFFED_TYPE = {
    jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif',
};

const HEIC_NOT_CONVERTED = 'This HEIC photo could not be converted on your phone. Save it as JPG (or take a screenshot of it) and add it again.';

function tooLarge(label, size, maxBytes) {
    return `${label} is too large (${(size / (1024 * 1024)).toFixed(1)}MB). Max ${label === 'Photo' ? 'photo' : label === 'Voice note' ? 'voice note' : 'audio'} size is ${Math.round(maxBytes / (1024 * 1024))}MB.`;
}

/* ---------------- Local dev/QA store (never in production) ---------------- */

const DEV_KEY = /^(photos|music|voice|universe)\/[A-Za-z0-9._-]+$/;

function r2Configured() {
    return Boolean(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY);
}

function devStoreEnabled() {
    return process.env.NODE_ENV !== 'production' && !r2Configured();
}

/**
 * The origin the browser used (dev only). Next dev reports request.url as
 * localhost even when a phone on the LAN calls http://192.168.x.y:3000, and a
 * localhost URL would point the phone at itself. Use the Host header instead.
 */
function devOrigin(request) {
    const fallback = new URL(request.url);
    const host = String(request.headers.get('x-forwarded-host') || request.headers.get('host') || '').split(',')[0].trim();
    if (!host || !/^[A-Za-z0-9.:[\]-]+$/.test(host)) return fallback.origin;
    const proto = String(request.headers.get('x-forwarded-proto') || fallback.protocol.replace(':', '')).split(',')[0].trim();
    return `${proto === 'https' ? 'https' : 'http'}://${host}`;
}

async function devStorePaths(key) {
    const [{ tmpdir }, path] = await Promise.all([import('node:os'), import('node:path')]);
    const root = path.join(tmpdir(), 'bgen-dev-uploads');
    const file = path.join(root, ...key.split('/'));
    return { root, file, dir: path.dirname(file) };
}

async function devStorePut({ key, buffer, contentType }) {
    const fs = await import('node:fs/promises');
    const { file, dir } = await devStorePaths(key);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(file, buffer);
    await fs.writeFile(`${file}.type`, contentType || 'application/octet-stream');
}

/** GET /api/upload?key=voice/… — serves dev/QA uploads only. */
export async function GET(request) {
    if (!devStoreEnabled()) {
        return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    const key = new URL(request.url).searchParams.get('key') || '';
    if (!DEV_KEY.test(key)) {
        return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
    try {
        const fs = await import('node:fs/promises');
        const { file } = await devStorePaths(key);
        const [body, type] = await Promise.all([
            fs.readFile(file),
            fs.readFile(`${file}.type`, 'utf8').catch(() => 'application/octet-stream'),
        ]);
        return new NextResponse(body, {
            headers: {
                'Content-Type': type,
                'Content-Length': String(body.length),
                'Cache-Control': 'private, max-age=3600',
                'X-Content-Type-Options': 'nosniff',
            },
        });
    } catch {
        return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }
}

export async function POST(request) {
    try {
        const ip = getClientIp(request);

        // 1. IP Rate Limiting
        if (ip && isRateLimited(ip)) {
            return NextResponse.json(
                { success: false, error: 'Upload limit reached (max 40 uploads per hour). Please try again in a little while.' },
                { status: 429 }
            );
        }

        let data;
        try {
            data = await request.formData();
        } catch {
            return NextResponse.json(
                { success: false, error: 'The upload was interrupted. Please try again.' },
                { status: 400 }
            );
        }
        const file = data.get('file');

        if (!file || typeof file === 'string') {
            return NextResponse.json({ success: false, error: 'No file provided. Please choose a photo or audio file to upload.' }, { status: 400 });
        }

        const kind = cleanKind(data.get('kind'));
        const fileType = baseMime(file.type);
        const fileName = String(file.name || '').toLowerCase();

        const isSvg = fileType === 'image/svg+xml' || SVG_EXT.test(fileName);
        const audioLike = ALLOWED_AUDIO_TYPES.includes(fileType) || (!fileType.startsWith('image/') && AUDIO_EXT.test(fileName));
        const imageLike =
            ALLOWED_IMAGE_TYPES.includes(fileType) ||
            (!fileType.startsWith('audio/') && IMAGE_EXT.test(fileName)) ||
            // HEIC files from iOS often arrive with empty or generic MIME types
            ((!fileType || fileType === 'application/octet-stream') && /\.(heic|heif)$/i.test(fileName));

        // What this upload is, given the declared kind (legacy callers send none).
        let category = null; // 'photo' | 'voice' | 'music'
        if (!isSvg) {
            if (kind === 'voice') category = audioLike ? 'voice' : null;
            else if (kind === 'music') category = audioLike ? 'music' : null;
            else if (kind === 'photo' || kind === 'universe') category = imageLike ? 'photo' : null;
            else category = imageLike ? 'photo' : audioLike ? 'music' : null;
        }

        if (!category) {
            return NextResponse.json(
                { success: false, error: kind === 'voice' ? UNSUPPORTED_VOICE : UNSUPPORTED },
                { status: 400 }
            );
        }

        // Check size constraints
        if (category === 'photo' && file.size > MAX_IMAGE_SIZE) {
            return NextResponse.json({ success: false, error: tooLarge('Photo', file.size, MAX_IMAGE_SIZE) }, { status: 400 });
        }
        if (category === 'voice' && file.size > MAX_VOICE_SIZE) {
            return NextResponse.json({ success: false, error: tooLarge('Voice note', file.size, MAX_VOICE_SIZE) }, { status: 400 });
        }
        if (category === 'music' && file.size > MAX_AUDIO_SIZE) {
            return NextResponse.json({ success: false, error: `Music file is too large (${(file.size / (1024 * 1024)).toFixed(1)}MB). Max audio size is 8MB.` }, { status: 400 });
        }
        if (!file.size) {
            return NextResponse.json({ success: false, error: 'No file provided. Please choose a photo or audio file to upload.' }, { status: 400 });
        }

        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);

        // Photos are checked by their bytes: a renamed file, markup, or a
        // raw HEIC (most Android and desktop browsers cannot show one; the
        // client converts HEIC to JPEG before upload) is refused.
        let sniffed = null;
        if (category === 'photo') {
            if (looksLikeMarkup(buffer)) {
                return NextResponse.json({ success: false, error: UNSUPPORTED }, { status: 400 });
            }
            sniffed = sniffImage(buffer);
            if (sniffed === 'heif') {
                return NextResponse.json({ success: false, error: `Unsupported file format. ${HEIC_NOT_CONVERTED}` }, { status: 400 });
            }
            if (!sniffed) {
                return NextResponse.json({ success: false, error: UNSUPPORTED }, { status: 400 });
            }
        }

        // Stored content type: the declared type only when it is on the
        // allow-list, otherwise derived from the extension. Never echo an
        // arbitrary client MIME (e.g. text/html) onto a public object.
        const ext = (fileName.match(/\.([a-z0-9]+)$/) || [])[1] || '';
        const allowList = category === 'photo' ? ALLOWED_IMAGE_TYPES : ALLOWED_AUDIO_TYPES;
        const contentType = sniffed
            ? SNIFFED_TYPE[sniffed]
            : allowList.includes(fileType)
                ? fileType
                : CONTENT_TYPE_BY_EXT[ext] || (category === 'photo' ? 'image/jpeg' : category === 'voice' ? 'audio/webm' : 'audio/mpeg');

        // Organize into subdirectories for clear management & cleanup
        const safeName = String(file.name || 'upload').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'upload';
        const folder = category === 'voice'
            ? 'voice'
            : category === 'music'
                ? 'music'
                : kind === 'universe' ? 'universe' : 'photos';
        const pathname = `${folder}/${Date.now()}-${Math.round(Math.random() * 1e9)}-${safeName}`;

        let url;
        let storageProvider = 'r2';

        if (devStoreEnabled()) {
            await devStorePut({ key: pathname, buffer, contentType });
            url = `${devOrigin(request)}/api/upload?key=${encodeURIComponent(pathname)}`;
            storageProvider = 'dev-local';
        } else {
            try {
                const { url: r2Url } = await uploadFileToR2({
                    buffer,
                    key: pathname,
                    contentType,
                });
                url = r2Url;
            } catch (r2Error) {
                console.error('[Upload] R2 upload failed:', r2Error?.message || r2Error);
                sendEmailAlert({
                    title: 'R2 Upload Failed',
                    message: `Cloudflare R2 failed (${r2Error?.name || 'Error'}: ${r2Error?.message || 'AccessDenied'}). No fallback available.`,
                    level: 'critical',
                }).catch(console.error);
                if (r2Error && typeof r2Error === 'object') r2Error.alerted = true;
                throw r2Error;
            }
        }

        return NextResponse.json({
            success: true,
            url,
            name: file.name,
            size: file.size,
            // 'photo' | 'voice' | 'audio' (music keeps its legacy label)
            kind: category === 'music' ? 'audio' : category,
            provider: storageProvider,
        });
    } catch (error) {
        console.error('Upload error:', error);
        if (!error?.alerted) {
            sendEmailAlert({
                title: 'CRITICAL: Media Upload Failed Completely',
                message: `User file upload failed: ${error?.message || 'Unknown error'}. Card creation blocked!`,
                level: 'critical',
            }).catch(console.error);
        }
        return NextResponse.json(
            { success: false, error: 'Upload failed. Please check your connection and try again.' },
            { status: 500 }
        );
    }
}
