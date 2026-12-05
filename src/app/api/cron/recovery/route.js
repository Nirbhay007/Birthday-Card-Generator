import { NextResponse } from 'next/server';
import { runRecovery } from '@/lib/recovery';
import { cronAuthResponse } from '@/lib/secretCompare';

/**
 * GET /api/cron/recovery — hourly abandoned-checkout sweep.
 *
 * Sends at most one email per unpaid order, two hours to seven days after it
 * was created. Protected by CRON_SECRET in production (compared in constant
 * time); `?dryRun=1` reports what would be sent without claiming, marking or
 * emailing anything.
 */
export async function GET(request) {
    const denied = cronAuthResponse(request, 'Recovery');
    if (denied) return denied;

    const { searchParams } = new URL(request.url);
    const dryRun = ['1', 'true'].includes(searchParams.get('dryRun'));

    try {
        const result = await runRecovery({ dryRun });
        if (result.failed > 0) console.error('[Recovery] completed with failures:', result.failures);
        return NextResponse.json({ success: true, ...result });
    } catch (error) {
        console.error('[Recovery] run failed:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Recovery run failed.' }, { status: 500 });
    }
}
