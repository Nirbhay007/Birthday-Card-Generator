import crypto from 'crypto';
import { NextResponse } from 'next/server';

/**
 * Constant-time secret comparison. Both sides are hashed first, so the length
 * of the expected secret never leaks and timingSafeEqual always sees two
 * 32-byte buffers. False when nothing is expected.
 */
export function secretsMatch(expected, provided) {
    if (typeof expected !== 'string' || !expected) return false;
    if (typeof provided !== 'string') return false;
    const a = crypto.createHash('sha256').update(expected).digest();
    const b = crypto.createHash('sha256').update(provided).digest();
    return crypto.timingSafeEqual(a, b);
}

/**
 * Shared CRON_SECRET gate for /api/cron/*. → null when the caller may run,
 * otherwise the 401/503 response to return. Production without a secret
 * refuses to run; local dev may run without one.
 */
export function cronAuthResponse(request, label) {
    const secret = (process.env.CRON_SECRET || '').trim();
    if (!secret && process.env.NODE_ENV === 'production') {
        console.error(`[${label}] CRON_SECRET is not set; refusing to run in production.`);
        return NextResponse.json({ success: false, error: 'CRON_SECRET is not configured.' }, { status: 503 });
    }
    if (secret && !secretsMatch(`Bearer ${secret}`, request.headers.get('authorization') || '')) {
        return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }
    return null;
}
