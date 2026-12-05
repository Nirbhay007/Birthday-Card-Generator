import { detectInAppBrowser } from '../../../lib/inAppBrowser.js';

/**
 * Reaction replay, client side: what this phone can record, how to ask the
 * camera, and the little the recipient's own device remembers (that they said
 * no, and the delete token of a clip they sent).
 *
 * Pure: no React, no imports. Every browser object is passed in, so the
 * decisions are testable in Node.
 */

/** The recorder stops itself here; the route refuses a clip claiming more than 20 s. */
export const REACTION_MAX_MS = 15_000;
export const REACTION_HARD_MAX_MS = 20_000;
/** Shorter than the route accepts (500 ms). */
export const REACTION_MIN_MS = 500;
/** 7.5 MiB: under the route's 8 MiB cap, with room for the container overhead. */
export const REACTION_MAX_BYTES = 7.5 * 1024 * 1024;
export const VIDEO_BITS_PER_SECOND = 800_000;
export const AUDIO_BITS_PER_SECOND = 64_000;
/** What the consent sheet promises (the server deletes a clip this many days after it is sent). */
export const REACTION_RETENTION_DAYS = 30;

/** MP4 plays and saves everywhere; WebM is the Chrome-without-H.264 fallback. */
export const MIME_CANDIDATES = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp8,opus',
    'video/webm',
];

/** The first type this MediaRecorder can produce, or null. */
export function pickMimeType(Recorder) {
    if (!Recorder || typeof Recorder.isTypeSupported !== 'function') return null;
    for (const type of MIME_CANDIDATES) {
        try {
            if (Recorder.isTypeSupported(type)) return type;
        } catch {
            // an engine that throws on an unknown type: try the next one
        }
    }
    return null;
}

/**
 * Can this device offer a reaction? The recipient is only asked when it can:
 * a camera API, MediaRecorder, a type it can produce, and not an app's own web
 * view (their camera and mic prompts are unreliable and the page can be torn
 * down mid-recording).
 *   → { ok: true, mimeType } | { ok: false, reason }
 * reason: 'in_app' | 'no_camera' | 'no_recorder' | 'no_type'
 */
export function reactionSupport({ userAgent = '', mediaDevices, Recorder } = {}) {
    if (detectInAppBrowser(userAgent)) return { ok: false, reason: 'in_app' };
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') return { ok: false, reason: 'no_camera' };
    if (typeof Recorder !== 'function') return { ok: false, reason: 'no_recorder' };
    const mimeType = pickMimeType(Recorder);
    return mimeType ? { ok: true, mimeType } : { ok: false, reason: 'no_type' };
}

/**
 * getUserMedia constraints: the front camera, at most 640 px and 24 fps (480
 * px and 20 fps on a low-end phone), with the raw microphone that the candle
 * blower shares. `audio: false` records video only (the iOS fallback below).
 */
export function captureConstraints({ lowTier = false, audio = true, audioConstraints } = {}) {
    const size = lowTier ? 480 : 640;
    const fps = lowTier ? 20 : 24;
    return {
        video: { facingMode: 'user', width: { ideal: size }, height: { ideal: size }, frameRate: { ideal: fps } },
        audio: audio ? audioConstraints || true : false,
    };
}

/**
 * iOS may duck or route music to the earpiece while the mic is live. If a
 * real-device pass shows that, build with NEXT_PUBLIC_REACTION_AUDIO_IOS=0 and
 * iPhones record video only.
 */
export function wantsAudio({ userAgent = '', iosAudio = true } = {}) {
    return iosAudio || !/iPhone|iPad|iPod/i.test(String(userAgent));
}

/** The clip's MIME type without its codecs parameter ('video/mp4'). */
export function baseType(type) {
    return String(type || '').split(';')[0].trim() || 'video/mp4';
}

export function extensionFor(type) {
    return baseType(type) === 'video/webm' ? 'webm' : 'mp4';
}

/** 7 → '0:07'. */
export function clock(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

// ── What this device remembers ──────────────────────────────────────────────

const sentKey = (cardId) => `bgen_reaction_${cardId}`;
const declinedKey = (cardId) => `bgen_reaction_no_${cardId}`;

function store(storage) {
    try {
        return storage || (typeof window === 'undefined' ? null : window.localStorage);
    } catch {
        return null;
    }
}

/** The clip this device sent: { reactionId, deleteToken, expiresAt } or null. Forgets it once it has expired. */
export function readSent(cardId, { now = Date.now(), storage } = {}) {
    const s = store(storage);
    if (!s) return null;
    try {
        const value = JSON.parse(s.getItem(sentKey(cardId)) || 'null');
        if (!value || typeof value.reactionId !== 'string') return null;
        if (value.expiresAt && Date.parse(value.expiresAt) <= now) {
            s.removeItem(sentKey(cardId));
            return null;
        }
        return {
            reactionId: value.reactionId,
            deleteToken: typeof value.deleteToken === 'string' ? value.deleteToken : '',
            expiresAt: value.expiresAt || null,
        };
    } catch {
        return null;
    }
}

export function saveSent(cardId, record, { storage } = {}) {
    try {
        store(storage)?.setItem(sentKey(cardId), JSON.stringify(record));
    } catch {
        // private mode: the clip is still sent; only "delete from this phone" is lost
    }
}

export function clearSent(cardId, { storage } = {}) {
    try {
        store(storage)?.removeItem(sentKey(cardId));
    } catch {
        // nothing to clear
    }
}

/** True once this device said no thanks (or turned the camera off) for this card. */
export function wasDeclined(cardId, { storage } = {}) {
    try {
        return store(storage)?.getItem(declinedKey(cardId)) === '1';
    } catch {
        return false;
    }
}

export function saveDeclined(cardId, { storage } = {}) {
    try {
        store(storage)?.setItem(declinedKey(cardId), '1');
    } catch {
        // asked again next visit; harmless
    }
}
