/**
 * Client upload helpers for POST /api/upload.
 *
 * uploadFile retries only on network failures and 5xx responses; 4xx errors
 * (unsupported format, too large, rate limit) surface immediately with the
 * server's own message. runPool caps concurrency so a 12-photo submit does
 * not open 12 parallel uploads on a slow 4G connection.
 */

const UPLOAD_URL = '/api/upload';
const NETWORK_ERROR = 'Upload failed. Please check your connection and try again.';

const EXT_BY_TYPE = {
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/aac': 'aac',
    'audio/webm': 'webm',
    'audio/ogg': 'ogg',
    'audio/mpeg': 'mp3',
    'audio/wav': 'wav',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'image/heic': 'heic',
};

function defaultFilename(blob, kind) {
    const type = String(blob?.type || '').split(';')[0].trim().toLowerCase();
    const ext = EXT_BY_TYPE[type] || (kind === 'photo' ? 'jpg' : 'webm');
    const stem = kind === 'voice' ? 'voice-note' : kind === 'music' ? 'music' : 'photo';
    return `${stem}-${Date.now()}.${ext}`;
}

function wait(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason || new DOMException('Aborted', 'AbortError'));
            return;
        }
        const t = setTimeout(() => {
            signal?.removeEventListener?.('abort', onAbort);
            resolve();
        }, ms);
        function onAbort() {
            clearTimeout(t);
            reject(signal.reason || new DOMException('Aborted', 'AbortError'));
        }
        signal?.addEventListener?.('abort', onAbort, { once: true });
    });
}

/**
 * POST /api/upload as FormData { file, kind: 'photo'|'voice'|'music' }.
 * Resolves to the uploaded URL string; throws Error(serverMessage).
 * `attempts` is the total number of tries (2 = one retry).
 */
export async function uploadFile(fileOrBlob, { kind = 'photo', filename, signal, attempts = 2 } = {}) {
    if (!fileOrBlob) throw new Error('No file provided');
    const name = filename || fileOrBlob.name || defaultFilename(fileOrBlob, kind);
    const total = Math.max(1, Math.floor(Number(attempts) || 1));
    let lastError = null;

    for (let attempt = 0; attempt < total; attempt++) {
        const body = new FormData();
        body.append('file', fileOrBlob, name);
        body.append('kind', kind);

        let res;
        try {
            res = await fetch(UPLOAD_URL, { method: 'POST', body, signal });
        } catch (err) {
            if (signal?.aborted || err?.name === 'AbortError') throw err;
            lastError = new Error(NETWORK_ERROR);
            lastError.code = 'NETWORK';
            if (attempt < total - 1) await wait(600 * (attempt + 1), signal);
            continue;
        }

        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.success !== false && typeof data?.url === 'string' && data.url) return data.url;

        const err = new Error(data?.error || (res.status >= 500 ? NETWORK_ERROR : 'Upload failed.'));
        err.status = res.status;
        if (res.status >= 500 && attempt < total - 1) {
            lastError = err;
            await wait(600 * (attempt + 1), signal);
            continue;
        }
        throw err;
    }
    throw lastError || new Error(NETWORK_ERROR);
}

/**
 * Run `worker(item, index)` over `items` with at most `concurrency` in flight.
 * Never rejects: → [{ ok: true, value } | { ok: false, error }] in input order.
 * onProgress(done, total) fires after each item settles.
 */
export async function runPool(items, worker, { concurrency = 3, onProgress } = {}) {
    const list = Array.from(items || []);
    const results = new Array(list.length);
    let next = 0;
    let done = 0;

    async function lane() {
        while (next < list.length) {
            const i = next++;
            try {
                results[i] = { ok: true, value: await worker(list[i], i) };
            } catch (error) {
                results[i] = { ok: false, error };
            }
            done += 1;
            try {
                onProgress?.(done, list.length);
            } catch { }
        }
    }

    const lanes = Math.max(1, Math.min(Math.floor(Number(concurrency) || 1), list.length));
    await Promise.all(Array.from({ length: list.length ? lanes : 0 }, lane));
    return results;
}
