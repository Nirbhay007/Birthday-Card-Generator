import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { passSummary } from '@/lib/pass';
import { isPassKey } from '@/lib/passKey';

/**
 * GET /api/pass/status?key=pass_…   (no-store, RL_PUBLIC)
 *
 * → { valid, expired?, expiresAt, used, limit, remaining, cards: [{ id, recipientName, birthdayDate }] }
 *     valid     paid, not refunded and not expired
 *     expired   true once the 365 days are over (the cards below keep Premiere)
 *     cards     the cards this pass was used on, oldest first; birthdayDate is
 *               'YYYY-MM-DD' or null. This is the buyer's own data behind a
 *               192-bit key, and it is never cached.
 *   An unknown, malformed or refunded key answers { valid:false } (200).
 * 429 { valid:false, error:'slow_down' }
 * 503 { valid:false, retry:true }   database trouble: not an answer about the key
 */

const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(request) {
    try {
        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_PUBLIC', `pass-status:${ipBucket(ip)}`))) {
            return NextResponse.json({ valid: false, error: 'slow_down' }, { status: 429, headers: NO_STORE });
        }
        const key = new URL(request.url).searchParams.get('key') || '';
        if (!isPassKey(key)) return NextResponse.json({ valid: false }, { headers: NO_STORE });

        const summary = await passSummary(key);
        if (!summary) return NextResponse.json({ valid: false }, { headers: NO_STORE });
        return NextResponse.json(summary, { headers: NO_STORE });
    } catch (error) {
        console.error('Pass status error:', error?.message || error);
        return NextResponse.json({ valid: false, retry: true }, { status: 503, headers: NO_STORE });
    }
}
