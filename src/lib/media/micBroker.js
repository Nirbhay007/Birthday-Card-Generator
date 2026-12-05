/**
 * One microphone for the card page.
 *
 * Two features want the mic on the same card: the recipient's reaction
 * recording (components/social/reaction) and the candle blower's blow meter
 * (components/CandleBlower.js). Asking twice is more than rude: on iOS a second
 * getUserMedia() while the first capture is live can silence the first. So
 * whoever holds a live microphone registers it here, and a later request for
 * the same kind of audio gets a clone of that track instead of a second
 * capture. A clone is its own track: stopping it never touches the owner's.
 *
 * Pure: no imports and no React. Streams are only touched through the standard
 * MediaStream methods, so it runs in Node tests with stand-in objects.
 */

/**
 * The blow meter needs the raw signal: browsers' voice processing treats a
 * blow as wind noise and removes it. The reaction recorder captures with the
 * same flags so its track is shareable.
 */
export const RAW_MIC_CONSTRAINTS = Object.freeze({ echoCancellation: false, noiseSuppression: false, autoGainControl: false });

/** Registered streams, oldest first: { stream, constraints }. */
const holders = [];

const PROCESSING_FLAGS = ['echoCancellation', 'noiseSuppression', 'autoGainControl'];

function sameProcessing(a, b) {
    return PROCESSING_FLAGS.every((flag) => (a?.[flag] ?? true) === (b?.[flag] ?? true));
}

function liveAudioTrack(stream) {
    try {
        return stream.getAudioTracks().find((track) => track.readyState === 'live') || null;
    } catch {
        return null;
    }
}

/**
 * Offer a stream that carries a live microphone track. `constraints` is what
 * its audio was captured with (defaults to the raw set). Returns a function
 * that withdraws it; call it when the stream is stopped.
 */
export function registerStream(stream, constraints = RAW_MIC_CONSTRAINTS) {
    if (!stream || typeof stream.getAudioTracks !== 'function') return () => {};
    const entry = { stream, constraints };
    holders.push(entry);
    return () => {
        const at = holders.indexOf(entry);
        if (at !== -1) holders.splice(at, 1);
    };
}

/**
 * An audio-only stream for `constraints`: a clone of a live registered track
 * captured the same way, else a fresh getUserMedia() call. Rejects when there
 * is no microphone or the permission is refused, like getUserMedia() does.
 * The caller owns what it gets and stops its tracks when done.
 */
export async function acquireAudioStream(constraints = RAW_MIC_CONSTRAINTS) {
    for (let i = holders.length - 1; i >= 0; i -= 1) {
        const { stream, constraints: held } = holders[i];
        const track = liveAudioTrack(stream);
        if (!track) {
            holders.splice(i, 1);
            continue;
        }
        if (!sameProcessing(held, constraints)) continue;
        const copy = track.clone();
        // The recorder's own mute switch must not silence this one.
        copy.enabled = true;
        return new MediaStream([copy]);
    }
    const devices = typeof navigator === 'undefined' ? null : navigator.mediaDevices;
    if (!devices || typeof devices.getUserMedia !== 'function') throw new Error('No microphone');
    return devices.getUserMedia({ audio: constraints, video: false });
}
