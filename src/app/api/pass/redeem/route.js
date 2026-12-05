import { NextResponse, after } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { redeemPass } from '@/lib/pass';
import { isPassKey } from '@/lib/passKey';
import { warmOgImageForPage } from '@/lib/og-warm';

/**
 * POST /api/pass/redeem   header x-edit-token: <the card's edit token>
 *   { key: 'pass_…', cardId }
 *
 * Raises ONE card to Premiere with a Birthday Pass (see lib/pass.js). The
 * caller proves two things: the pass key (bearer, 192 bits) and ownership of
 * the card (its edit token, compared in constant time).
 *
 * 200 { ok:true, plan, remaining, already }
 *       already:true  the card was already Premiere or Group: nothing used
 *       A retry for a card this pass already covers also answers 200 (counted
 *       once) with already:false.
 * 4xx { ok:false, error } where error is one of
 *       pass_invalid (400)  malformed, unknown, unpaid or refunded key
 *       pass_expired (410)  the 365 days are over (cards already raised keep Premiere)
 *       pass_limit   (409)  all 25 cards are used
 *       not_owner    (403)  the edit token is missing or wrong (open the card on the phone that made it)
 *       not_found    (404)  no such card
 *       slow_down    (429)  RL_ORDER
 * 503 { ok:false, error:'try_again', retry:true }  database trouble: nothing was used
 *
 * When the card changed the response carries `x-bgen-purge-card: <id>` (the
 * worker purges that card's edge copy and strips the header).
 */

const NO_STORE = { 'Cache-Control': 'no-store' };
const STATUS = { pass_invalid: 400, pass_expired: 410, pass_limit: 409, not_owner: 403, not_found: 404 };

function json(body, status = 200, headers = {}) {
    return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

export async function POST(request) {
    try {
        const ip = getClientIp(request);
        if (ip && !(await rateLimit('RL_ORDER', `pass-redeem:${ipBucket(ip)}`))) {
            return json({ ok: false, error: 'slow_down' }, 429);
        }

        const body = await request.json().catch(() => ({}));
        const key = typeof body?.key === 'string' ? body.key.trim() : '';
        const cardId = typeof body?.cardId === 'string' ? body.cardId : typeof body?.pageId === 'string' ? body.pageId : '';
        const editToken = request.headers.get('x-edit-token') || '';
        // Shape first: a malformed key never reaches the database.
        if (!isPassKey(key)) return json({ ok: false, error: 'pass_invalid' }, STATUS.pass_invalid);

        const result = await redeemPass({ key, pageId: cardId, editToken });
        if (!result.ok) return json({ ok: false, error: result.code }, STATUS[result.code] || 400);

        const headers = result.changed && result.pageId ? { 'x-bgen-purge-card': result.pageId } : {};
        if (result.changed && result.pageId) {
            // The plan frame changes the card's link preview: re-render it
            // after the response (same as a paid upgrade does).
            try {
                after(() => warmOgImageForPage(request, result.pageId));
            } catch { }
        }
        return json({ ok: true, plan: result.plan, remaining: result.remaining, already: result.already }, 200, headers);
    } catch (error) {
        // Nothing is half-done (redeemPass rolls its own row back): safe to retry.
        console.error('Pass redeem error:', error?.message || error);
        return json({ ok: false, error: 'try_again', retry: true }, 503);
    }
}
