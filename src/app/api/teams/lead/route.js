import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getClientIp } from '@/lib/clientIp';
import { ipBucket, rateLimit } from '@/lib/rateLimit';
import { isEmailConfigured, sendEmail } from '@/lib/email';
import { renderTeamsLeadEmail } from '@/lib/emailTemplates';
import { isValidEmail, sanitizeText } from '@/lib/utils';

/**
 * POST /api/teams/lead  { name, email, company, teamSize, message, website }
 *
 * The /teams enquiry form. There is no table: a lead is one email to the
 * owner (ALERT_TO_EMAIL, else NEXT_PUBLIC_SUPPORT_EMAIL), with Reply-To set
 * to the person's address so a reply goes straight to them.
 *
 *   200 { ok: true }                      sent (or the honeypot caught a bot)
 *   400 { ok: false, error, field }       validation
 *   413 / 429                             too large / too many
 *   502 / 503 { ok: false, error }        we could not send it: the form says so
 *                                         and points at WhatsApp; it never
 *                                         claims a lead was received when it wasn't.
 *
 * Abuse: RL_PUBLIC per network, a smaller RL_CREATE cap on this route, a
 * best-effort hourly cap per network on this isolate (valid enquiries only), a honeypot field
 * (`website`: a person never sees it), and an idempotency key made from a
 * hash of the address and the day, so the same person pressing Send twice in
 * a day emails the owner once.
 */

const MAX_BODY_BYTES = 8 * 1024;
const MAX = { name: 80, email: 255, company: 120, message: 1000 };
// '10', '11-50', '51-200', '1000+'
const TEAM_SIZE_RE = /^\d{1,6}(?:\s?[-–]\s?\d{1,6}|\+)?$/;

// Per isolate, best effort (the bindings above are the real limit).
const HOURLY_CAP = 5;
const hourly = new Map(); // bucket -> { count, resetAt }

function hourlyAllowed(bucket) {
    const now = Date.now();
    if (hourly.size > 2000) {
        for (const [key, hit] of hourly) if (hit.resetAt <= now) hourly.delete(key);
        if (hourly.size > 2000) hourly.clear();
    }
    const hit = hourly.get(bucket);
    if (!hit || hit.resetAt <= now) {
        hourly.set(bucket, { count: 1, resetAt: now + 60 * 60 * 1000 });
        return true;
    }
    hit.count += 1;
    return hit.count <= HOURLY_CAP;
}

/** One printable line: control characters become spaces. */
function oneLine(value, max) {
    return sanitizeText(String(value ?? ''), max * 2, { trim: true })
        .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}

function fail(status, error, field) {
    return NextResponse.json({ ok: false, error, ...(field ? { field } : {}) }, { status });
}

function ownerEmail() {
    const candidates = [process.env.ALERT_TO_EMAIL, process.env.NEXT_PUBLIC_SUPPORT_EMAIL];
    for (const value of candidates) {
        const email = String(value || '').trim();
        if (isValidEmail(email)) return email;
    }
    return '';
}

function maskEmail(email) {
    const at = email.indexOf('@');
    return at < 1 ? '***' : `${email.slice(0, 1)}***${email.slice(at)}`;
}

export async function POST(request) {
    try {
        const declared = Number(request.headers.get('content-length'));
        if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return fail(413, 'That is too long.');

        const ip = getClientIp(request);
        const bucket = ipBucket(ip);
        if (ip) {
            const allowed = (await rateLimit('RL_PUBLIC', `teams-lead:${bucket}`))
                && (await rateLimit('RL_CREATE', `teams-lead:${bucket}`));
            if (!allowed) return fail(429, 'Too many requests. Please try again in a little while.');
        }

        const text = await request.text();
        if (text.length > MAX_BODY_BYTES) return fail(413, 'That is too long.');
        let body = null;
        try {
            body = JSON.parse(text);
        } catch { }
        if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400, 'Send the form as JSON.');

        // Honeypot: a real person never fills the hidden field. Say "ok" so a
        // bot learns nothing, and send nothing.
        if (typeof body.website === 'string' && body.website.trim()) return NextResponse.json({ ok: true });

        const name = oneLine(body.name, MAX.name);
        const email = oneLine(body.email, MAX.email).toLowerCase();
        const company = oneLine(body.company, MAX.company);
        const teamSize = oneLine(body.teamSize, 12);
        const message = sanitizeText(typeof body.message === 'string' ? body.message : '', MAX.message, { trim: true });

        if (!name) return fail(400, 'Please add your name.', 'name');
        if (!isValidEmail(email)) return fail(400, 'Please add a valid work email.', 'email');
        if (!teamSize || !TEAM_SIZE_RE.test(teamSize)) return fail(400, 'Please tell us roughly how many people are on your team.', 'teamSize');

        // Counted only for a valid enquiry: a typo or a honeypot hit sends
        // nothing, so it must not lock a real person out.
        if (ip && !hourlyAllowed(bucket)) return fail(429, 'Too many requests. Please try again in a little while.');

        const to = ownerEmail();
        if (!isEmailConfigured() || !to) {
            // Local development has no mail provider: log (masked) and carry on so
            // the form can be tried. In production an unsent lead is an error.
            if (process.env.NODE_ENV !== 'production') {
                console.warn(`[Teams] lead from ${maskEmail(email)} NOT emailed (email is not configured here).`);
                return NextResponse.json({ ok: true });
            }
            console.error('[Teams] lead could not be sent: email or ALERT_TO_EMAIL is not configured.');
            return fail(503, 'We could not send this just now. Please WhatsApp us instead.');
        }

        const day = new Date().toISOString().slice(0, 10);
        const digest = crypto.createHash('sha256').update(`${email}:${day}`).digest('hex').slice(0, 32);
        const { subject, html, text: plain } = renderTeamsLeadEmail({ name, email, company, teamSize, message });
        const result = await sendEmail({
            to,
            replyTo: email,
            subject,
            html,
            text: plain,
            idempotencyKey: `teams-lead:${digest}`,
            kind: 'teams_lead',
            reference: digest.slice(0, 12),
        });
        if (!result.ok) {
            return fail(502, 'We could not send this just now. Please WhatsApp us instead.');
        }
        return NextResponse.json({ ok: true });
    } catch (error) {
        console.error('[Teams] lead failed:', error?.message || error);
        return fail(500, 'Something went wrong. Please try again.');
    }
}
