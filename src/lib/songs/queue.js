/**
 * "Their song": handing a take to the render queue.
 *
 * Request handlers and waitUntil are cut off after 30 s on Workers, while a
 * Queue consumer gets minutes. So a render is a message `{ takeId }` on
 * `bgen-songs`; worker.js `queue()` turns each message into one internal call
 * to POST /api/songs/run.
 *
 *   enqueueTake(id)   'queued'  the message was sent
 *                     'inline'  not on Workers (`next dev`, tests): the caller runs it
 *                     'missing' on Workers without the SONG_QUEUE binding (a deploy
 *                               mistake: the take stays queued and the cron retries)
 *   scheduleTake(id)  enqueueTake, and for 'inline' runs the take after the
 *                     response (Node has no 30 s cap)
 */

import { afterResponse, queueAlert } from '@/lib/alerts';

function isWorkersRuntime() {
    try {
        return typeof navigator !== 'undefined' && /Cloudflare-Workers/i.test(navigator.userAgent || '');
    } catch {
        return false;
    }
}

async function songQueue() {
    try {
        const { getCloudflareContext } = await import('@opennextjs/cloudflare');
        const ctx = await getCloudflareContext({ async: true });
        const queue = ctx?.env?.SONG_QUEUE;
        return queue && typeof queue.send === 'function' ? queue : null;
    } catch {
        return null;
    }
}

/** @returns {Promise<'queued'|'inline'|'missing'>} */
export async function enqueueTake(takeId, { delaySeconds = 0 } = {}) {
    if (!isWorkersRuntime()) return 'inline';
    const queue = await songQueue();
    if (!queue) return 'missing';
    await queue.send({ takeId }, delaySeconds > 0 ? { delaySeconds } : undefined);
    return 'queued';
}

/** @returns {Promise<'queued'|'inline'|'missing'>} */
export async function scheduleTake(takeId, options) {
    const mode = await enqueueTake(takeId, options);
    if (mode === 'inline') {
        afterResponse(async () => {
            // Imported late: the runner imports this file.
            const { runTake } = await import('./runner.js');
            await runTake(takeId);
        });
    } else if (mode === 'missing') {
        queueAlert({
            title: 'Song queue is not connected',
            message: 'A paid song take is waiting but the SONG_QUEUE binding is missing on this deployment, so nothing can render. Create the queue (wrangler queues create bgen-songs) and redeploy; the five-minute cron will pick the take up.',
            level: 'critical',
            key: 'song-queue-missing',
        });
    }
    return mode;
}
