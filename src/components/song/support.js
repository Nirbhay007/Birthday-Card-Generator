/**
 * Feature checks the song surfaces share. Tiny and dependency-free so a card
 * page can ask "can this phone make a status video?" without loading the video
 * code itself.
 */

/** The best container this browser can record, or '' when it cannot record a canvas at all. */
export function pickVideoMime() {
    if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') return '';
    const candidates = [
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm',
    ];
    try {
        return candidates.find((type) => window.MediaRecorder.isTypeSupported(type)) || '';
    } catch {
        return '';
    }
}

/** Canvas capture + MediaRecorder + Web Audio, with a container we can name. */
export function canMakeStatusVideo() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    try {
        const canvas = document.createElement('canvas');
        const hasCapture = typeof canvas.captureStream === 'function';
        const hasAudio = !!(window.AudioContext || window.webkitAudioContext);
        return hasCapture && hasAudio && !!pickVideoMime();
    } catch {
        return false;
    }
}

/** The song's file with the attachment flag, for a download link. */
export function downloadUrl(url) {
    if (typeof url !== 'string' || !url) return '';
    return `${url}${url.includes('?') ? '&' : '?'}dl=1`;
}
