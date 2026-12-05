import { NextResponse } from 'next/server';
import { cronAuthResponse } from '@/lib/secretCompare';
import { cleanRowId } from '@/lib/songs/core';
import { runTake } from '@/lib/songs/runner';

/**
 * POST /api/songs/run   { takeId }   Authorization: Bearer <CRON_SECRET>
 *
 * Internal. worker.js queue() calls it once per `bgen-songs` message; it
 * renders one take (see lib/songs/runner.js). Idempotent and safe to call
 * concurrently: only one caller wins the take's lease.
 *
 * → { status, purgeCardId? }. The HTTP status is the queue contract: 2xx, 400,
 *   409, 410 and 422 are acknowledged (never retried); anything else is retried.
 *     200 ready | already_done | paused   purgeCardId: the card to purge from the edge cache
 *     400 invalid                         no usable takeId
 *     409 in_progress                     another worker holds the take
 *     410 gone                            no such take, or its song was deleted or refunded
 *     422 failed                          the take was given up on (not counted for the buyer)
 *     503 retry                           try again later
 */
export async function POST(request) {
    const denied = cronAuthResponse(request, 'Songs');
    if (denied) return denied;

    const body = await request.json().catch(() => null);
    const takeId = cleanRowId(body?.takeId);
    if (!takeId) return NextResponse.json({ status: 'invalid' }, { status: 400 });

    const result = await runTake(takeId);
    return NextResponse.json(
        { status: result.status, ...(result.purgeCardId ? { purgeCardId: result.purgeCardId } : {}) },
        { status: result.http, headers: { 'Cache-Control': 'no-store' } },
    );
}
