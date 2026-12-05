/**
 * "Their song": file storage.
 *
 * Every song file lives in the existing card-assets R2 bucket (binding
 * BIRTHDAY_ASSETS) under `songs/<ms>-<48 hex>.<ext>`: a 13-digit millisecond
 * timestamp (so age sweeps can list by key range) and 192 random bits (so a
 * URL cannot be guessed). The track is `.mp3` (`.wav` from the mock provider)
 * and its timing document, the lyrics with their times, is a sibling `.json`
 * with the same base.
 *
 * Files are served by GET /api/songs/audio/<file> on our own origin: Range
 * support, no CORS, relative URLs. `songFileUrl()` is the one place that path
 * is built.
 *
 * Where the bytes go:
 *   Cloudflare Workers          the R2 binding (the same accessor r2.js uses;
 *                               r2.js itself stays untouched)
 *   `next dev` / Node tests     a throwaway folder under the OS temp dir. Never
 *                               live R2: a local run must not write to the
 *                               production bucket even when S3 credentials are
 *                               in the environment.
 *   Node in production          the binding when a Cloudflare context exists,
 *                               else an error (callers treat it as retryable)
 *
 * R2 is only touched when a song is written, read or deleted, so with the
 * feature off nothing here runs.
 */

import crypto from 'crypto';

const SONG_PREFIX = 'songs/';
const FILE_RE = /^\d{13}-[a-f0-9]{48}\.(?:mp3|wav|json)$/;
const KEY_RE = /^songs\/\d{13}-[a-f0-9]{48}\.(?:mp3|wav|json)$/;
const CONTENT_TYPES = { mp3: 'audio/mpeg', wav: 'audio/wav', json: 'application/json; charset=utf-8' };

export const SONG_FILE_RE = FILE_RE;

/** `songs/<ms>-<48hex>`: add `.mp3` / `.json` for the keys. */
export function newSongBase(now = Date.now()) {
    return `${SONG_PREFIX}${String(Math.floor(now)).padStart(13, '0')}-${crypto.randomBytes(24).toString('hex')}`;
}

function isSongKey(key) {
    return typeof key === 'string' && KEY_RE.test(key);
}

/** The public same-origin path of a stored file, or null for anything that is not a song key. */
export function songFileUrl(key) {
    return isSongKey(key) ? `/api/songs/audio/${key.slice(SONG_PREFIX.length)}` : null;
}

function contentTypeOf(key) {
    return CONTENT_TYPES[key.slice(key.lastIndexOf('.') + 1)] || 'application/octet-stream';
}

/**
 * Parse a Range header against a known size. Only one `bytes=` range is
 * honoured; anything else is served whole, as the spec allows.
 * → null (serve everything) | { start, end } (inclusive) | 'unsatisfiable'
 */
export function parseRange(header, size) {
    if (typeof header !== 'string' || !header || !(size > 0)) return null;
    const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
    if (!match || (match[1] === '' && match[2] === '')) return null;
    let start;
    let end;
    if (match[1] === '') {
        const suffix = Number(match[2]);
        if (!(suffix > 0)) return 'unsatisfiable';
        start = Math.max(0, size - suffix);
        end = size - 1;
    } else {
        start = Number(match[1]);
        end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1);
    }
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || end < start) return 'unsatisfiable';
    return { start, end };
}

// ------------------------------------------------------------------ backends

function isWorkersRuntime() {
    try {
        return typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || '');
    } catch {
        return false;
    }
}

async function workerBucket() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        const ctx = await getCloudflareContext({ async: true });
        return ctx?.env?.BIRTHDAY_ASSETS || null;
    } catch {
        return null;
    }
}

/** { kind:'r2', bucket } on Workers, { kind:'fs' } for local runs, else throws. */
async function backend() {
    if (isWorkersRuntime()) {
        const bucket = await workerBucket();
        if (bucket) return { kind: 'r2', bucket };
        throw new Error('The BIRTHDAY_ASSETS R2 binding is missing.');
    }
    if (process.env.NODE_ENV !== 'production') return { kind: 'fs' };
    const bucket = await workerBucket();
    if (bucket) return { kind: 'r2', bucket };
    throw new Error('No song storage is available in this runtime.');
}

// Local-only: files under <tmp>/bgen-dev-songs, named by their key.
async function fsApi() {
    const [fs, os, path] = await Promise.all([import('node:fs/promises'), import('node:os'), import('node:path')]);
    const dir = path.join(os.tmpdir(), 'bgen-dev-songs');
    return { fs, dir, file: (key) => path.join(dir, key.slice(SONG_PREFIX.length)) };
}

function asBytes(body) {
    if (body instanceof Uint8Array) return body;
    if (typeof body === 'string') return new TextEncoder().encode(body);
    return new Uint8Array(body);
}

// ----------------------------------------------------------------- public API

/** Store one file. Throws when the key is not a song key or storage fails. */
export async function putSongFile(key, body, contentType) {
    if (!isSongKey(key)) throw new Error('Not a song storage key.');
    const bytes = asBytes(body);
    const target = await backend();
    if (target.kind === 'r2') {
        await target.bucket.put(key, bytes, { httpMetadata: { contentType: contentType || contentTypeOf(key) } });
        return { key, size: bytes.byteLength };
    }
    const { fs, dir, file } = await fsApi();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(file(key), bytes);
    return { key, size: bytes.byteLength };
}

/**
 * Read a file, or one byte range of it.
 * → null (no such file)
 *   { status:200|206, size, contentType, start, end, body }   body: ReadableStream | Uint8Array
 *   { status:416, size }                                        the range lies past the end
 * `start`/`end` are inclusive byte offsets of what `body` holds.
 */
export async function getSongFile(key, { rangeHeader } = {}) {
    if (!isSongKey(key)) return null;
    const target = await backend();
    const contentType = contentTypeOf(key);

    if (target.kind === 'r2') {
        const wantsRange = typeof rangeHeader === 'string' && rangeHeader.trim() !== '';
        if (!wantsRange) {
            const object = await target.bucket.get(key);
            if (!object) return null;
            return { status: 200, size: object.size, contentType, start: 0, end: Math.max(0, object.size - 1), body: object.body };
        }
        const head = await target.bucket.head(key);
        if (!head) return null;
        const range = parseRange(rangeHeader, head.size);
        if (range === 'unsatisfiable') return { status: 416, size: head.size };
        if (!range) {
            const object = await target.bucket.get(key);
            if (!object) return null;
            return { status: 200, size: object.size, contentType, start: 0, end: Math.max(0, object.size - 1), body: object.body };
        }
        const object = await target.bucket.get(key, { range: { offset: range.start, length: range.end - range.start + 1 } });
        if (!object) return null;
        return { status: 206, size: head.size, contentType, start: range.start, end: range.end, body: object.body };
    }

    const { fs, file } = await fsApi();
    let bytes;
    try {
        bytes = new Uint8Array(await fs.readFile(file(key)));
    } catch (error) {
        if (error?.code === 'ENOENT') return null;
        throw error;
    }
    const range = parseRange(rangeHeader, bytes.byteLength);
    if (range === 'unsatisfiable') return { status: 416, size: bytes.byteLength };
    if (!range) return { status: 200, size: bytes.byteLength, contentType, start: 0, end: Math.max(0, bytes.byteLength - 1), body: bytes };
    return { status: 206, size: bytes.byteLength, contentType, start: range.start, end: range.end, body: bytes.slice(range.start, range.end + 1) };
}

/** Delete files by key (missing files are fine). → the number of keys asked for. Throws on a storage failure. */
export async function deleteSongFiles(keys) {
    const list = [...new Set((Array.isArray(keys) ? keys : [keys]).filter(isSongKey))];
    if (!list.length) return 0;
    const target = await backend();
    if (target.kind === 'r2') {
        for (let i = 0; i < list.length; i += 1000) await target.bucket.delete(list.slice(i, i + 1000));
        return list.length;
    }
    const { fs, file } = await fsApi();
    await Promise.all(list.map((key) => fs.unlink(file(key)).catch((error) => {
        if (error?.code !== 'ENOENT') throw error;
    })));
    return list.length;
}

/**
 * One page of song files in key order, for the orphan sweep.
 * `startAfter` skips every key up to and including it (keys start with their
 * upload time, so a time window is a contiguous key range).
 * → { files:[{ key, size, uploadedAt:Date|null }], truncated }
 */
export async function listSongFiles({ startAfter, limit = 500 } = {}) {
    const target = await backend();
    if (target.kind === 'r2') {
        const res = await target.bucket.list({ prefix: SONG_PREFIX, limit, ...(startAfter ? { startAfter } : {}) });
        return {
            files: (res.objects || []).filter((o) => isSongKey(o.key)).map((o) => ({ key: o.key, size: o.size, uploadedAt: o.uploaded || null })),
            truncated: !!res.truncated,
        };
    }
    const { fs, dir, file } = await fsApi();
    let names = [];
    try {
        names = (await fs.readdir(dir)).map((name) => `${SONG_PREFIX}${name}`).filter(isSongKey).sort();
    } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
    }
    const after = startAfter ? names.filter((key) => key > startAfter) : names;
    const page = after.slice(0, limit);
    const files = await Promise.all(page.map(async (key) => {
        const stat = await fs.stat(file(key)).catch(() => null);
        return { key, size: stat?.size || 0, uploadedAt: stat?.mtime || null };
    }));
    return { files, truncated: after.length > limit };
}
