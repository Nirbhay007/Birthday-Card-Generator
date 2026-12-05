import { NextResponse } from 'next/server';
import { runReminders } from '@/lib/reminders';
import { cronAuthResponse } from '@/lib/secretCompare';

/**
 * GET /api/cron/reminders — daily annual-birthday reminder sweep.
 *
 * Vercel Cron calls this with `Authorization: Bearer $CRON_SECRET` (set in
 * vercel.json). In production the secret is required: without it this route
 * refuses to run, so the endpoint can never be used as an open email trigger.
 * Local development may run without a secret; `?dryRun=1` reports what would
 * be sent without writing or emailing anything.
 *
 * One sweep sends two kinds of email: the annual reminder (the week before a
 * birthday) and, new, the day-before nudge for cards below Premiere. A card
 * due for both today gets one email (see src/lib/reminders.js).
 */

// Cloudflare Workers cron triggers are not subject to the 30s subrequest limit.

export async function GET(request) {
    const denied = cronAuthResponse(request, 'Reminders');
    if (denied) return denied;

    const { searchParams } = new URL(request.url);
    const dryRunParam = searchParams.get('dryRun');
    const dryRun = dryRunParam === '1' || dryRunParam === 'true';

    try {
        const result = await runReminders({ dryRun });
        if (result.failed > 0) {
            console.error('[Reminders] completed with failures:', result.failures);
        }
        return NextResponse.json({ success: true, ...result });
    } catch (error) {
        console.error('[Reminders] run failed:', error?.message || error);
        // The reason is shown only outside production (local dry runs); in
        // production it stays in the logs.
        const detail = process.env.NODE_ENV !== 'production' ? { detail: String(error?.message || error).slice(-600) } : {};
        return NextResponse.json({ success: false, error: 'Reminder run failed.', ...detail }, { status: 500 });
    }
}
