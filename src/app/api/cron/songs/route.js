import { NextResponse } from 'next/server';
import { cronAuthResponse } from '@/lib/secretCompare';
import { runSongRetention } from '@/lib/songs/retention';
import { requeueStaleTakes } from '@/lib/songs/runner';

/**
 * GET /api/cron/songs: the song safety net, every 5 minutes (worker.js
 * CRON_ROUTES, next to the delivery sweep). Protected by CRON_SECRET.
 *
 * 1. Rescue takes nobody is rendering: an expired lease, a queued take whose
 *    queue message was lost, a ready take that never got published. A take
 *    stuck for 24 hours is given up on (the buyer is told, the owner alerted).
 * 2. Retention (lib/songs/retention.js): unpaid drafts 30 days, brief facts 30
 *    days after ready, unpublished takes 30 days, everything 730 days, retried
 *    file deletes, and one slice of the orphan-file sweep.
 *
 * With songs off and nothing in the tables this is a few indexed queries and
 * never touches the queue or the bucket. A failing step reports itself and
 * never stops the others.
 */
export async function GET(request) {
    const denied = cronAuthResponse(request, 'Songs cron');
    if (denied) return denied;

    const report = { requeue: null, retention: null };
    let failed = false;
    try {
        report.requeue = await requeueStaleTakes();
    } catch (error) {
        failed = true;
        console.error('[Songs] re-queue sweep failed:', error?.message || error);
    }
    try {
        report.retention = await runSongRetention();
    } catch (error) {
        failed = true;
        console.error('[Songs] retention failed:', error?.message || error);
    }
    return NextResponse.json({ success: !failed, ...report }, { status: failed ? 500 : 200, headers: { 'Cache-Control': 'no-store' } });
}
