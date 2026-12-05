/**
 * MP3 duration without decoding: a Xing/Info frame count when the encoder
 * wrote one (exact), else the first frame's bitrate over the file size
 * (exact for constant-bitrate output, which is what the music API returns).
 * Pure: no imports.
 */

const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

function skipId3(bytes) {
    if (bytes.length > 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
        const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
        return 10 + size + (bytes[5] & 0x10 ? 10 : 0);
    }
    return 0;
}

function readFrame(bytes, at) {
    if (at + 4 > bytes.length || bytes[at] !== 0xff || (bytes[at + 1] & 0xe0) !== 0xe0) return null;
    const version = (bytes[at + 1] >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    const layer = (bytes[at + 1] >> 1) & 3; // 1 = Layer III
    const bitrateIdx = bytes[at + 2] >> 4;
    const rateIdx = (bytes[at + 2] >> 2) & 3;
    if (version === 1 || layer !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || rateIdx === 3) return null;
    const bitrate = (version === 3 ? BITRATES_V1_L3 : BITRATES_V2_L3)[bitrateIdx] * 1000;
    const sampleRate = RATES[version][rateIdx];
    const mono = ((bytes[at + 3] >> 6) & 3) === 3;
    return { version, bitrate, sampleRate, mono, samplesPerFrame: version === 3 ? 1152 : 576 };
}

/** @returns {number|null} duration in whole milliseconds, null when it cannot be read */
export function mp3DurationMs(bytes) {
    if (!bytes || bytes.length < 128) return null;
    let at = skipId3(bytes);
    const limit = Math.min(bytes.length - 4, at + 64 * 1024);
    let frame = null;
    while (at < limit) {
        frame = readFrame(bytes, at);
        if (frame) break;
        at += 1;
    }
    if (!frame) return null;

    const sideInfo = frame.version === 3 ? (frame.mono ? 17 : 32) : (frame.mono ? 9 : 17);
    const tagAt = at + 4 + sideInfo;
    const tag = String.fromCharCode(bytes[tagAt] || 0, bytes[tagAt + 1] || 0, bytes[tagAt + 2] || 0, bytes[tagAt + 3] || 0);
    if (tag === 'Xing' || tag === 'Info') {
        const flags = bytes[tagAt + 7];
        if (flags & 1) {
            const frames = ((bytes[tagAt + 8] << 24) | (bytes[tagAt + 9] << 16) | (bytes[tagAt + 10] << 8) | bytes[tagAt + 11]) >>> 0;
            if (frames > 0) return Math.round((frames * frame.samplesPerFrame * 1000) / frame.sampleRate);
        }
    }
    return Math.round(((bytes.length - at) * 8 * 1000) / frame.bitrate);
}
