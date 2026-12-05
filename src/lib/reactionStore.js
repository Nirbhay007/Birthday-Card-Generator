/**
 * Private storage for reaction clips.
 *
 * Production: the `REACTIONS` R2 binding (bucket `birthday-reactions`, no
 * public URL, so nothing here can ever be linked to). Only code running in
 * workerd reaches it: under `next dev` the Cloudflare context would boot
 * Wrangler's platform proxy, which also moves Prisma onto the Hyperdrive
 * connection string, so local runs use a temp directory instead (QA and
 * `next dev`; never in a production build).
 *
 * Every key is checked against parseReactionKey() before it touches a path or
 * the bucket, so a caller bug can never read or delete anything else.
 */
import { parseReactionKey } from './reactions.js';

export class ReactionStoreUnavailable extends Error {
    constructor(message = 'Reaction storage is not available') {
        super(message);
        this.name = 'ReactionStoreUnavailable';
    }
}

function inWorkers() {
    try {
        return typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || '');
    } catch {
        return false;
    }
}

async function getBucket() {
    if (!inWorkers()) return null;
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        const ctx = await getCloudflareContext({ async: true });
        const bucket = ctx?.env?.REACTIONS;
        return bucket && typeof bucket.put === 'function' ? bucket : null;
    } catch {
        return null;
    }
}

/** Local stand-in: a directory (never in production). */
async function getLocalDir() {
    if (process.env.NODE_ENV === 'production' && !process.env.REACTIONS_LOCAL_DIR) return null;
    const [{ default: path }, { default: os }] = await Promise.all([import('node:path'), import('node:os')]);
    return path.resolve(process.env.REACTIONS_LOCAL_DIR || path.join(os.tmpdir(), 'bgen-reactions'));
}

async function backend() {
    const bucket = await getBucket();
    if (bucket) return { kind: 'r2', bucket };
    const dir = await getLocalDir();
    if (dir) return { kind: 'local', dir };
    throw new ReactionStoreUnavailable();
}

function assertKey(key) {
    if (!parseReactionKey(key)) throw new Error('Invalid reaction key');
    return key;
}

/** Can clips be stored right now? (Cheap; the sweep uses it to skip work that cannot run.) */
export async function reactionStoreAvailable() {
    try {
        await backend();
        return true;
    } catch {
        return false;
    }
}

/** Store `bytes` (Uint8Array) under `key`. Throws ReactionStoreUnavailable or the storage error. */
export async function putReactionObject(key, bytes, mime) {
    assertKey(key);
    const store = await backend();
    if (store.kind === 'r2') {
        await store.bucket.put(key, bytes, { httpMetadata: { contentType: mime } });
        return;
    }
    const [{ default: fs }, { default: path }] = await Promise.all([import('node:fs/promises'), import('node:path')]);
    const file = path.join(store.dir, key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
}

/** → { bytes: Uint8Array, mime } or null when there is no such object. */
export async function getReactionObject(key) {
    const parsed = parseReactionKey(assertKey(key));
    const store = await backend();
    if (store.kind === 'r2') {
        const object = await store.bucket.get(key);
        if (!object) return null;
        return {
            bytes: new Uint8Array(await object.arrayBuffer()),
            mime: object.httpMetadata?.contentType || (parsed.ext === 'webm' ? 'video/webm' : 'video/mp4'),
        };
    }
    const [{ default: fs }, { default: path }] = await Promise.all([import('node:fs/promises'), import('node:path')]);
    try {
        const bytes = new Uint8Array(await fs.readFile(path.join(store.dir, key)));
        return { bytes, mime: parsed.ext === 'webm' ? 'video/webm' : 'video/mp4' };
    } catch (err) {
        if (err?.code === 'ENOENT') return null;
        throw err;
    }
}

/** Delete objects (missing ones are fine). → how many keys were handed to storage. */
export async function deleteReactionObjects(keys) {
    const list = (Array.isArray(keys) ? keys : [keys]).filter(Boolean).map(assertKey);
    if (list.length === 0) return 0;
    const store = await backend();
    if (store.kind === 'r2') {
        for (let i = 0; i < list.length; i += 1000) await store.bucket.delete(list.slice(i, i + 1000));
        return list.length;
    }
    const [{ default: fs }, { default: path }] = await Promise.all([import('node:fs/promises'), import('node:path')]);
    for (const key of list) {
        try {
            await fs.unlink(path.join(store.dir, key));
        } catch (err) {
            if (err?.code !== 'ENOENT') throw err;
        }
    }
    return list.length;
}

/**
 * One page of the bucket, in key order. → { objects: [{ key, size, uploaded }], cursor, truncated }.
 * `uploaded` is a Date. Pass the returned cursor back for the next page.
 */
export async function listReactionObjects({ limit = 1000, cursor } = {}) {
    const store = await backend();
    if (store.kind === 'r2') {
        const page = await store.bucket.list({ prefix: 'reactions/', limit, ...(cursor ? { cursor } : {}) });
        return {
            objects: (page.objects || []).map((o) => ({ key: o.key, size: o.size, uploaded: o.uploaded })),
            cursor: page.truncated ? page.cursor || null : null,
            truncated: !!page.truncated,
        };
    }
    const [{ default: fs }, { default: path }] = await Promise.all([import('node:fs/promises'), import('node:path')]);
    const found = [];
    let cards = [];
    try {
        cards = await fs.readdir(path.join(store.dir, 'reactions'));
    } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
    }
    for (const card of cards.sort()) {
        let files = [];
        try {
            files = await fs.readdir(path.join(store.dir, 'reactions', card));
        } catch {
            continue;
        }
        for (const name of files.sort()) {
            const key = `reactions/${card}/${name}`;
            if (!parseReactionKey(key)) continue;
            const stat = await fs.stat(path.join(store.dir, key));
            found.push({ key, size: stat.size, uploaded: stat.mtime });
        }
    }
    const start = Math.max(0, Number.parseInt(cursor || '0', 10) || 0);
    const objects = found.slice(start, start + limit);
    const next = start + limit;
    return { objects, cursor: next < found.length ? String(next) : null, truncated: next < found.length };
}
