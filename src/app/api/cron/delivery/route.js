import { NextResponse } from 'next/server';
import { runDeliveries } from '@/lib/deliveries';
import { cronAuthResponse } from '@/lib/secretCompare';

/**
 * GET /api/cron/delivery — scheduled card delivery sweep.
 *
 * Runs every 5 minutes. Sends due cards to recipient emails, or emails the
 * creator a WhatsApp-assist link when no recipient email is known. Protected
 * by CRON_SECRET in production; `?dryRun=1` reports without sending.
 */
export async function GET(request) {
    const denied = cronAuthResponse(request, 'Delivery');
    if (denied) return denied;

    const { searchParams } = new URL(request.url);
    const dryRun = ['1', 'true'].includes(searchParams.get('dryRun'));

    try {
        const result = await runDeliveries({ dryRun });
        if (result.failed > 0) console.error('[Delivery] completed with failures:', result.failures);
        return NextResponse.json({ success: true, ...result });
    } catch (error) {
        console.error('[Delivery] run failed:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Delivery run failed.' }, { status: 500 });
    }
}
