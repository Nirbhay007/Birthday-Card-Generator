/**
 * Centralized Alerting Utility — Email via Resend
 *
 * Required environment variables:
 *   RESEND_API_KEY      — Get free at https://resend.com (3,000 emails/month free)
 *   ALERT_FROM_EMAIL    — Verified sender domain, e.g. "alerts@yourdomain.com"
 *                         Default: "onboarding@resend.dev" (works for testing, sends to verified emails only)
 *   ALERT_TO_EMAIL      — Destination email. Default: nirbhaysinghbe1@gmail.com
 *
 * Rules every caller can rely on:
 *   - `title`, `message` and `details` are PLAIN TEXT. They are HTML-escaped
 *     here, so an error message, URL or user-typed value can never put markup
 *     in the owner's inbox.
 *   - The throttle key defaults to level + title. Pass `key` to throttle per
 *     subject (an order id, an error signature): money alerts are keyed by
 *     order id so one noisy alert never hides another order's.
 *   - The throttle is recorded only AFTER Resend accepted the email, so a
 *     failed send is retried by the next occurrence instead of being muted.
 *   - Use queueAlert() from request handlers: on Workers a floating promise
 *     is cancelled when the response is sent, after() keeps it alive.
 */

import { after } from 'next/server';
import { Resend } from 'resend';

const DEFAULT_THROTTLE_MS = 10 * 60 * 1000; // 10 minutes
const MAX_TRACKED_KEYS = 500;

// key -> time of the last SUCCESSFUL send (per isolate; best effort).
const recentAlerts = new Map();
// keys being sent right now, so two concurrent identical alerts send once.
const inFlight = new Set();

const LEVELS = {
    critical: { icon: '🚨', color: '#dc2626' },
    warning: { icon: '⚠️', color: '#d97706' },
    info: { icon: 'ℹ️', color: '#2563eb' },
};

export function escapeAlertHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[char]));
}

/** One printable line: control characters (incl. CR/LF) become spaces. */
function oneLine(value, max) {
    return String(value ?? '')
        .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}

function rememberSent(key, at) {
    if (recentAlerts.size >= MAX_TRACKED_KEYS) {
        for (const [k, t] of recentAlerts) {
            if (at - t > DEFAULT_THROTTLE_MS) recentAlerts.delete(k);
        }
        if (recentAlerts.size >= MAX_TRACKED_KEYS) recentAlerts.delete(recentAlerts.keys().next().value);
    }
    recentAlerts.set(key, at);
}

/**
 * sendEmailAlert({ title, message, details?, level?, key?, throttleMs? })
 *   details    optional plain-text block (a stack trace) shown in <pre>
 *   key        throttle key (default `${level}:${title}`)
 *   throttleMs 0 disables the throttle for this alert (default 10 minutes)
 * → { success, id } | { throttled: true } | { success: false, ... }. Never throws.
 */
export async function sendEmailAlert({ title, message, details, level = 'warning', key, throttleMs = DEFAULT_THROTTLE_MS }) {
    const alertLevel = Object.prototype.hasOwnProperty.call(LEVELS, level) ? level : 'warning';
    const cleanTitle = oneLine(title, 140) || 'Alert';
    const throttleKey = oneLine(key || `${alertLevel}:${cleanTitle}`, 200);
    try {
        const now = Date.now();
        const lastSent = recentAlerts.get(throttleKey);

        if (throttleMs > 0 && lastSent && now - lastSent < throttleMs) {
            console.log(`[Alerts] Suppressing duplicate alert '${cleanTitle}' (throttled)`);
            return { throttled: true };
        }
        if (inFlight.has(throttleKey)) return { throttled: true };

        const apiKey = process.env.RESEND_API_KEY?.trim();
        if (!apiKey) {
            console.warn('[Alerts] RESEND_API_KEY not set. Email alert skipped.');
            return { success: false, reason: 'RESEND_API_KEY not set' };
        }

        inFlight.add(throttleKey);
        try {
            const toEmail = process.env.ALERT_TO_EMAIL || 'nirbhaysinghbe1@gmail.com';
            const fromEmail = process.env.ALERT_FROM_EMAIL || 'alerts@nirbhay.online';
            const istTime = new Date(now + 5.5 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' IST';

            const { icon, color: badgeColor } = LEVELS[alertLevel];
            const badgeLabel = alertLevel.toUpperCase();

            const body = String(message ?? '').slice(0, 2000);
            const messageHtml = escapeAlertHtml(body).replace(/\r?\n/g, '<br>');
            const detailsText = typeof details === 'string' && details.trim() ? details.slice(0, 1500) : '';

            const html = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#0f0f0f;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f0f0f;padding:32px 16px;">
    <tr><td align="center">
      <table width="560" cellpadding="0" cellspacing="0" style="background:#1a1a1a;border-radius:12px;overflow:hidden;border:1px solid #2a2a2a;max-width:560px;width:100%;">
        <!-- Header -->
        <tr><td style="background:${badgeColor};padding:4px 24px;">
          <p style="margin:0;color:#fff;font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;">${icon} ${badgeLabel} ALERT — Birthday Generator</p>
        </td></tr>
        <!-- Body -->
        <tr><td style="padding:28px 28px 20px;">
          <h1 style="margin:0 0 12px;color:#f9fafb;font-size:18px;font-weight:600;line-height:1.3;">${escapeAlertHtml(cleanTitle)}</h1>
          <p style="margin:0 0 20px;color:#9ca3af;font-size:14px;line-height:1.6;word-break:break-word;">${messageHtml}</p>
          ${detailsText ? `<pre style="background:#222;padding:10px;border-radius:6px;overflow-x:auto;font-size:11px;color:#fca5a5;white-space:pre-wrap;word-break:break-word;">${escapeAlertHtml(detailsText)}</pre>` : ''}
          <hr style="border:none;border-top:1px solid #2a2a2a;margin:20px 0;">
          <p style="margin:0;color:#6b7280;font-size:12px;">🕒 ${istTime}</p>
        </td></tr>
        <!-- Footer -->
        <tr><td style="background:#111;padding:14px 28px;border-top:1px solid #2a2a2a;">
          <p style="margin:0;color:#4b5563;font-size:11px;">Automated alert from <strong>birthday-generator</strong> · see the Cloudflare Workers logs for context</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

            const resend = new Resend(apiKey);
            const { data, error } = await resend.emails.send({
                from: fromEmail,
                to: [toEmail],
                subject: `${icon} [${badgeLabel}] ${cleanTitle}`,
                html,
            });

            if (error) {
                console.error('[Alerts] Resend error:', error);
                return { success: false, error };
            }

            // Only a delivered alert starts the throttle window.
            rememberSent(throttleKey, now);
            console.log(`[Alerts] Email alert sent successfully (id: ${data?.id})`);
            return { success: true, id: data?.id };
        } finally {
            inFlight.delete(throttleKey);
        }
    } catch (err) {
        console.error('[Alerts] Failed to send alert email:', err?.message || err);
        return { success: false, error: err?.message };
    }
}

/**
 * Run work after the response has been sent (Next `after()`, which OpenNext
 * hands to the Worker's waitUntil). Outside a request scope (scripts, tests)
 * it just starts the work. Never throws.
 */
export function afterResponse(task) {
    const run = async () => {
        try {
            await task();
        } catch (err) {
            console.error('[Alerts] after-response task failed:', err?.message || err);
        }
    };
    try {
        after(run);
    } catch {
        run();
    }
}

/** Send an alert after the response (same options as sendEmailAlert). */
export function queueAlert(options) {
    afterResponse(() => sendEmailAlert(options));
}
