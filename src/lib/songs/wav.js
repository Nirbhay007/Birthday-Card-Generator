/**
 * Minimal RIFF/WAVE encoder and header reader (PCM 16-bit). Pure: no imports.
 * The mock provider renders its stand-in song with this, and tests use
 * parseWavHeader() to prove the bytes are a real, playable file.
 */

/**
 * @param {Float32Array|Int16Array} samples  interleaved when channels > 1;
 *   floats are -1..1 and are clipped, Int16 is written as is.
 * @returns {Uint8Array} a complete .wav file
 */
export function encodeWav(samples, { sampleRate = 22050, channels = 1 } = {}) {
    if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
        throw new RangeError('sampleRate out of range');
    }
    if (!Number.isInteger(channels) || channels < 1 || channels > 2) {
        throw new RangeError('channels must be 1 or 2');
    }
    const dataBytes = samples.length * 2;
    const out = new Uint8Array(44 + dataBytes);
    const view = new DataView(out.buffer);
    const ascii = (offset, text) => { for (let i = 0; i < text.length; i += 1) out[offset + i] = text.charCodeAt(i); };

    ascii(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    ascii(8, 'WAVE');
    ascii(12, 'fmt ');
    view.setUint32(16, 16, true); // fmt chunk size
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * channels * 2, true); // byte rate
    view.setUint16(32, channels * 2, true); // block align
    view.setUint16(34, 16, true); // bits per sample
    ascii(36, 'data');
    view.setUint32(40, dataBytes, true);

    const isInt = samples instanceof Int16Array;
    for (let i = 0; i < samples.length; i += 1) {
        let v = samples[i];
        if (!isInt) {
            v = Math.max(-1, Math.min(1, v));
            v = v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
        }
        view.setInt16(44 + i * 2, v, true);
    }
    return out;
}

/**
 * Read the header of a PCM WAV file.
 * @returns {{channels:number, sampleRate:number, bitsPerSample:number, dataBytes:number, durationMs:number}|null}
 */
export function parseWavHeader(bytes) {
    if (!bytes || bytes.length < 44) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (offset) => String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;

    let offset = 12;
    let fmt = null;
    while (offset + 8 <= bytes.length) {
        const id = tag(offset);
        const size = view.getUint32(offset + 4, true);
        if (id === 'fmt ' && offset + 8 + 16 <= bytes.length) {
            fmt = {
                format: view.getUint16(offset + 8, true),
                channels: view.getUint16(offset + 10, true),
                sampleRate: view.getUint32(offset + 12, true),
                bitsPerSample: view.getUint16(offset + 22, true),
            };
        } else if (id === 'data') {
            if (!fmt || fmt.format !== 1 || !fmt.channels || !fmt.sampleRate || !fmt.bitsPerSample) return null;
            const dataBytes = Math.min(size, bytes.length - (offset + 8));
            const frames = dataBytes / (fmt.channels * (fmt.bitsPerSample / 8));
            return {
                channels: fmt.channels,
                sampleRate: fmt.sampleRate,
                bitsPerSample: fmt.bitsPerSample,
                dataBytes,
                durationMs: Math.round((frames / fmt.sampleRate) * 1000),
            };
        }
        offset += 8 + size + (size % 2);
    }
    return null;
}

export function wavDurationMs(bytes) {
    return parseWavHeader(bytes)?.durationMs ?? null;
}
