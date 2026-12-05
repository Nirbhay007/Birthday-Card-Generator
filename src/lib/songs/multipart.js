/**
 * multipart/mixed reader for the music provider's "detailed" response: a JSON
 * part (composition plan, metadata, word timestamps) and a binary audio part.
 * Pure (no imports, Uint8Array only) so it runs in Workers, Node and specs.
 *
 * The part order, part headers and the timestamp field names are not fixed by
 * the provider's docs, so parts are classified by Content-Type first and by
 * their first bytes second.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

const CR = 13;
const LF = 10;

export function parseBoundary(contentType) {
    const m = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(String(contentType || ''));
    return m ? (m[1] ?? m[2]) : null;
}

function indexOfBytes(hay, needle, from = 0) {
    const first = needle[0];
    const last = hay.length - needle.length;
    let i = hay.indexOf(first, from);
    while (i !== -1 && i <= last) {
        let ok = true;
        for (let k = 1; k < needle.length; k += 1) {
            if (hay[i + k] !== needle[k]) { ok = false; break; }
        }
        if (ok) return i;
        i = hay.indexOf(first, i + 1);
    }
    return -1;
}

function parseHeaders(text) {
    const headers = {};
    for (const line of text.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx <= 0) continue;
        headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
    }
    return headers;
}

/**
 * @param {Uint8Array|ArrayBuffer} body
 * @param {string} contentType  the response Content-Type (carries the boundary)
 * @returns {Array<{headers:Record<string,string>, body:Uint8Array}>}
 */
export function parseMultipart(body, contentType) {
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
    let boundary = parseBoundary(contentType);
    if (!boundary) {
        // No boundary parameter: the first line of the body is the delimiter.
        const eol = bytes.indexOf(LF);
        const firstLine = eol > 0 ? decoder.decode(bytes.subarray(0, eol)).replace(/\r$/, '') : '';
        if (firstLine.startsWith('--')) boundary = firstLine.slice(2);
    }
    if (!boundary) return [];

    const delimiter = encoder.encode(`--${boundary}`);
    const parts = [];
    let pos = indexOfBytes(bytes, delimiter, 0);
    while (pos !== -1) {
        let cursor = pos + delimiter.length;
        if (bytes[cursor] === 45 && bytes[cursor + 1] === 45) break; // closing "--"
        while (cursor < bytes.length && (bytes[cursor] === 32 || bytes[cursor] === 9)) cursor += 1;
        if (bytes[cursor] === CR && bytes[cursor + 1] === LF) cursor += 2;
        else if (bytes[cursor] === LF) cursor += 1;

        // Headers end at the first blank line (a part may have none at all).
        let headerEnd = -1;
        let bodyStart = cursor;
        if (bytes[cursor] === CR && bytes[cursor + 1] === LF) {
            headerEnd = cursor;
            bodyStart = cursor + 2;
        } else if (bytes[cursor] === LF) {
            headerEnd = cursor;
            bodyStart = cursor + 1;
        } else {
            const crlf = indexOfBytes(bytes, encoder.encode('\r\n\r\n'), cursor);
            const lf = indexOfBytes(bytes, encoder.encode('\n\n'), cursor);
            if (crlf !== -1 && (lf === -1 || crlf <= lf)) { headerEnd = crlf; bodyStart = crlf + 4; }
            else if (lf !== -1) { headerEnd = lf; bodyStart = lf + 2; }
        }
        const headers = headerEnd === -1 ? {} : parseHeaders(decoder.decode(bytes.subarray(cursor, headerEnd)));

        // The body runs to the next CRLF + delimiter (or LF + delimiter).
        const next = indexOfBytes(bytes, delimiter, bodyStart);
        if (next === -1) {
            parts.push({ headers, body: bytes.subarray(bodyStart) });
            break;
        }
        let bodyEnd = next;
        if (bodyEnd > bodyStart && bytes[bodyEnd - 1] === LF) bodyEnd -= 1;
        if (bodyEnd > bodyStart && bytes[bodyEnd - 1] === CR) bodyEnd -= 1;
        parts.push({ headers, body: bytes.subarray(bodyStart, bodyEnd) });
        pos = next;
    }
    return parts;
}

/** 'audio/mpeg' | 'audio/wav' | null from the first bytes. */
export function sniffAudio(bytes) {
    if (!bytes || bytes.length < 4) return null;
    if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return 'audio/mpeg'; // ID3
    if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg'; // frame sync
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return 'audio/wav';
    return null;
}

function filenameOf(headers) {
    const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(headers['content-disposition'] || '');
    return m ? m[1] : null;
}

/**
 * Classify the parts of a detailed music response.
 * @returns {{json:object|null, audio:Uint8Array|null, audioType:string|null, filename:string|null}}
 */
export function splitDetailedResponse(body, contentType) {
    const type = String(contentType || '').toLowerCase();
    const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
    if (!type.includes('multipart')) {
        const sniffed = sniffAudio(bytes);
        if (sniffed || type.startsWith('audio/')) {
            return { json: null, audio: bytes, audioType: type.startsWith('audio/') ? type.split(';')[0] : sniffed, filename: null };
        }
        return { json: tryJson(bytes), audio: null, audioType: null, filename: null };
    }

    let json = null;
    let audio = null;
    let audioType = null;
    let filename = null;
    for (const part of parseMultipart(bytes, contentType)) {
        const partType = (part.headers['content-type'] || '').toLowerCase();
        const isAudio = partType.startsWith('audio/')
            || (!partType.includes('json') && sniffAudio(part.body) !== null);
        if (isAudio && !audio) {
            audio = part.body;
            audioType = partType.startsWith('audio/') ? partType.split(';')[0] : sniffAudio(part.body);
            filename = filenameOf(part.headers);
        } else if (!json) {
            json = tryJson(part.body);
        }
    }
    return { json, audio, audioType, filename };
}

function tryJson(bytes) {
    try {
        return JSON.parse(decoder.decode(bytes));
    } catch {
        return null;
    }
}
