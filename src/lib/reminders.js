/**
 * Annual birthday reminders — the email the creator is promised when they
 * tick "remind me" while making a card.
 *
 * Rules:
 *   - one email per birthday year (`reminderSentFor`), never per cron run;
 *   - sent inside the 7-day window before the next birthday;
 *   - skipped for opt-outs, missing dates and cards made days before the
 *     birthday (no instant "it's tomorrow!" surprise);
 *   - skipped for occasion cards (Christmas, Diwali, ...): only birthday and
 *     anniversary cards are reminded;
 *   - the claim is atomic, so overlapping cron invocations cannot double-send;
 *   - a failed send releases the claim and is retried by the next run.
 *
 * Day-before nudge (growth round), in the same sweep: a card below Premiere
 * whose birthday is TOMORROW in the creator's timezone gets one email, "Make
 * it open at exactly 12:00 AM · <price>" (nudgeSentFor, claimed atomically
 * like the reminder). A card whose reminder is ALSO due today gets that one
 * email only: the nudge goes out in the reminder's place and marks both, so
 * a creator never gets two emails for one card on one day.
 */

import prisma from '@/lib/prisma';
import { sendEmail, siteUrl, supportUrl, buildUnsubscribeUrl, isEmailConfigured } from '@/lib/email';
import { renderNudgeEmail, renderReminderEmail } from '@/lib/emailTemplates';
import { getNudgeState, getReminderState } from '@/lib/reminderSchedule';
import { PLANS, PREMIERE_ENABLED, upgradeQuote } from '@/lib/pricing';
import { detectRegion } from '@/lib/region';

// Occasion cards (Christmas, Diwali and the rest) have a date but no birthday
// to remind anyone of: only birthday cards (occasion null) and anniversaries are.
const REMINDED_OCCASIONS = { OR: [{ occasion: null }, { occasion: { in: ['birthday', 'anniversary'] } }] };

/** Keep a run comfortably inside the 60s cron budget / Resend rate limit. */
export const MAX_SENDS_PER_RUN = 50;

/** Resend's default limit is 2 requests/second; sequential sends can outrun
 *  it, so leave a small gap between emails. 50 sends still fit in ~30s. */
const SEND_GAP_MS = 550;

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function fullPageUrl(pageId) {
    return `${siteUrl()}/b/${pageId}`;
}

function maskEmail(value) {
    const email = String(value || '');
    const at = email.indexOf('@');
    if (at < 1) return '***';
    const name = email.slice(0, at);
    const domain = email.slice(at + 1);
    return `${name.slice(0, 1)}***@${domain}`;
}

/**
 * All pages that should receive a reminder at `now`. Small table, one scan;
 * date math is done in JS because stored birth years vary per card.
 */
export async function findDueReminders(now = new Date()) {
    const rows = await prisma.birthdayPage.findMany({
        where: {
            reminderEmail: { not: null },
            reminderOptOutAt: null,
            AND: [REMINDED_OCCASIONS],
        },
        select: {
            id: true,
            recipientName: true,
            senderName: true,
            birthdayDate: true,
            reminderEmail: true,
            reminderSentFor: true,
            reminderOptOutAt: true,
            createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
    });

    const due = [];
    const skipped = {};
    for (const row of rows) {
        const state = getReminderState(row, now);
        if (state.due) {
            due.push({ ...row, ...state });
        } else {
            skipped[state.reason] = (skipped[state.reason] || 0) + 1;
        }
    }
    return { due, skipped };
}

/**
 * Send one reminder. Returns { sent: true } or { sent: false, reason }.
 * The caller already filtered for due pages; the atomic claim below is the
 * final guard against a page being unsubscribed or sent between the scan and
 * this call.
 */
export async function sendReminder(page, now = new Date()) {
    if (!page?.id || !page?.birthdayYear) return { sent: false, reason: 'invalid_page' };

    const previousYear = Number.isInteger(page.reminderSentFor) ? page.reminderSentFor : null;

    let claim = null;
    try {
        claim = await prisma.birthdayPage.updateMany({
            where: {
                id: page.id,
                reminderEmail: { not: null },
                reminderOptOutAt: null,
                OR: [
                    { reminderSentFor: null },
                    { reminderSentFor: { not: page.birthdayYear } },
                ],
            },
            data: { reminderSentFor: page.birthdayYear },
        });
    } catch (err) {
        console.error(`[Reminders] claim failed for ${page.id}:`, err?.message || err);
        return { sent: false, reason: 'db_error' };
    }

    if (!claim || claim.count === 0) return { sent: false, reason: 'claimed_elsewhere' };

    const unsubscribeUrl = buildUnsubscribeUrl(page.id);
    const { subject, html, text } = renderReminderEmail({
        recipientName: page.recipientName,
        senderName: page.senderName,
        // Use the computed occurrence, not the stored date: the stored year is
        // whenever the card was made, while this email is about the upcoming
        // birthday (which may be next year).
        birthdayDate: page.occurrence || page.birthdayDate,
        daysUntil: page.daysUntil,
        cardUrl: fullPageUrl(page.id),
        createUrl: `${siteUrl()}/#create`,
        unsubscribeUrl,
        supportUrl: supportUrl(),
    });

    const headers = {};
    if (unsubscribeUrl) {
        headers['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
        // RFC 8058 one-click: the mailbox provider POSTs to the same URL.
        headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }

    const result = await sendEmail({
        to: page.reminderEmail.trim(),
        subject,
        html,
        text,
        headers,
        kind: 'reminder',
        reference: page.id,
    });

    if (!result.ok) {
        // Put the previous marker back (usually null) so tomorrow's run can
        // retry. Guarded by the claimed year so a concurrent run is untouched.
        try {
            await prisma.birthdayPage.updateMany({
                where: { id: page.id, reminderSentFor: page.birthdayYear },
                data: { reminderSentFor: previousYear },
            });
        } catch (err) {
            console.error(`[Reminders] release failed for ${page.id}:`, err?.message || err);
        }
        return { sent: false, reason: result.reason || 'send_failed' };
    }

    return { sent: true, id: result.id };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * All pages due for the day-before nudge at `now`. The query only narrows to
 * birthdays within reach (tomorrow in any timezone is between today and two
 * days from now in UTC); getNudgeState() makes the exact, timezone-aware call.
 */
export async function findDueNudges(now = new Date()) {
    if (!PREMIERE_ENABLED) return { due: [], skipped: { premiere_disabled: 1 } };

    const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const rows = await prisma.birthdayPage.findMany({
        where: {
            reminderOptOutAt: null,
            firstViewedAt: null,
            birthdayDate: { gte: new Date(dayStart), lt: new Date(dayStart + 3 * DAY_MS) },
            AND: [REMINDED_OCCASIONS],
            OR: [
                { reminderEmail: { not: null } },
                { delivery: { is: { creatorEmail: { not: null } } } },
            ],
        },
        select: {
            id: true,
            recipientName: true,
            birthdayDate: true,
            createdAt: true,
            plan: true,
            isVip: true,
            isVipPro: true,
            isGroup: true,
            reminderEmail: true,
            reminderOptOutAt: true,
            reminderSentFor: true,
            nudgeSentFor: true,
            firstViewedAt: true,
            delivery: { select: { creatorEmail: true, timezone: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 500,
    });

    const due = [];
    const skipped = {};
    for (const row of rows) {
        const state = getNudgeState(row, now);
        if (state.due) due.push({ ...row, ...state });
        else skipped[state.reason] = (skipped[state.reason] || 0) + 1;
    }
    return { due, skipped };
}

/**
 * Send one day-before nudge. `alsoReminder` (this card's reminder is due
 * today too) makes it the ONE email: it claims and, on failure, releases both
 * markers. Returns { sent: true } or { sent: false, reason }.
 */
export async function sendNudge(page, { alsoReminder = false } = {}) {
    if (!page?.id || !page?.birthdayYear || !page?.contact?.email) return { sent: false, reason: 'invalid_page' };

    const year = page.birthdayYear;
    const previousNudge = Number.isInteger(page.nudgeSentFor) ? page.nudgeSentFor : null;
    const previousReminder = Number.isInteger(page.reminderSentFor) ? page.reminderSentFor : null;

    const quote = upgradeQuote('card_premiere', page.plan, detectRegion(page.timeZone));
    if (!quote || quote.included || quote.minor <= 0) return { sent: false, reason: 'nothing_to_offer' };

    let claim = null;
    try {
        claim = await prisma.birthdayPage.updateMany({
            where: {
                id: page.id,
                reminderOptOutAt: null,
                // The surprise is gone once they have opened it.
                firstViewedAt: null,
                OR: [{ nudgeSentFor: null }, { nudgeSentFor: { not: year } }],
            },
            data: { nudgeSentFor: year, ...(alsoReminder ? { reminderSentFor: year } : {}) },
        });
    } catch (err) {
        console.error(`[Reminders] nudge claim failed for ${page.id}:`, err?.message || err);
        return { sent: false, reason: 'db_error' };
    }
    if (!claim || claim.count === 0) return { sent: false, reason: 'claimed_elsewhere' };

    const unsubscribeUrl = buildUnsubscribeUrl(page.id);
    const { subject, html, text } = renderNudgeEmail({
        recipientName: page.recipientName,
        priceLabel: quote.isUpgrade ? `+${quote.label}` : quote.label,
        upgradeNote: quote.isUpgrade ? `only the difference, since this card is already on ${PLANS[page.plan]?.name || 'a paid plan'}` : '',
        outcomes: PLANS.premiere.outcomes,
        // owner=1: this link is for the creator's own setup, so opening it on
        // another device never counts as the recipient opening the card.
        cardUrl: `${fullPageUrl(page.id)}?owner=1`,
        unsubscribeUrl,
        supportUrl: supportUrl(),
    });

    const headers = {};
    if (unsubscribeUrl) {
        headers['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
        headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }

    const result = await sendEmail({
        to: page.contact.email,
        subject,
        html,
        text,
        headers,
        idempotencyKey: `nudge:${page.id}:${year}`,
        kind: 'nudge',
        reference: page.id,
    });

    if (!result.ok) {
        try {
            await prisma.birthdayPage.updateMany({
                where: { id: page.id, nudgeSentFor: year },
                data: { nudgeSentFor: previousNudge, ...(alsoReminder ? { reminderSentFor: previousReminder } : {}) },
            });
        } catch (err) {
            console.error(`[Reminders] nudge release failed for ${page.id}:`, err?.message || err);
        }
        return { sent: false, reason: result.reason || 'send_failed' };
    }

    return { sent: true, id: result.id };
}

/**
 * One work list for the run: nudges first (their day is today, there is no
 * second chance), then the reminders that are not already covered by a
 * nudge. A card in both lists becomes ONE nudge that also covers its reminder.
 */
function planRun(reminders, nudges) {
    const reminderIds = new Set(reminders.map((page) => page.id));
    const nudgeIds = new Set(nudges.map((page) => page.id));
    return [
        ...nudges.map((page) => ({ kind: 'nudge', page, alsoReminder: reminderIds.has(page.id) })),
        ...reminders
            .filter((page) => !nudgeIds.has(page.id))
            .map((page) => ({ kind: 'reminder', page, alsoReminder: false })),
    ];
}

function plannedEntry(item) {
    const { kind, page, alsoReminder } = item;
    return {
        kind,
        pageId: page.id,
        to: maskEmail(kind === 'nudge' ? page.contact?.email : page.reminderEmail),
        birthdayYear: page.birthdayYear,
        ...(kind === 'reminder' ? { daysUntil: page.daysUntil } : { daysUntil: 1, alsoReminder }),
    };
}

/**
 * Cron entry point. `dryRun` never claims or sends; it only reports what
 * would happen, including masked recipients for a local sanity check.
 * `due` is the number of emails due (reminders + nudges, merged).
 */
export async function runReminders({ now = new Date(), dryRun = false, max = MAX_SENDS_PER_RUN } = {}) {
    const startedAt = Date.now();
    const { due: dueReminders, skipped } = await findDueReminders(now);
    const { due: dueNudges, skipped: nudgeSkipped } = await findDueNudges(now);
    const work = planRun(dueReminders, dueNudges);
    const batch = work.slice(0, Math.max(1, max));
    const configured = isEmailConfigured();

    if (dryRun) {
        return {
            dryRun: true,
            configured,
            due: work.length,
            reminders: work.filter((item) => item.kind === 'reminder').length,
            nudges: work.filter((item) => item.kind === 'nudge').length,
            planned: batch.map(plannedEntry),
            skipped,
            nudgeSkipped,
            durationMs: Date.now() - startedAt,
        };
    }

    if (!configured) {
        return {
            dryRun: false,
            configured: false,
            due: work.length,
            processed: 0,
            sent: 0,
            failed: 0,
            skipped,
            nudgeSkipped,
            truncated: false,
            error: 'email_not_configured',
            durationMs: Date.now() - startedAt,
        };
    }

    let sent = 0;
    let nudgesSent = 0;
    let failed = 0;
    const failures = [];

    for (let i = 0; i < batch.length; i++) {
        const { kind, page, alsoReminder } = batch[i];
        if (i > 0) await sleep(SEND_GAP_MS);
        try {
            const result = kind === 'nudge' ? await sendNudge(page, { alsoReminder }) : await sendReminder(page, now);
            if (result.sent) {
                sent += 1;
                if (kind === 'nudge') nudgesSent += 1;
            } else {
                failed += 1;
                failures.push({ pageId: page.id, kind, reason: result.reason });
            }
        } catch (err) {
            failed += 1;
            failures.push({ pageId: page.id, kind, reason: 'unexpected_error' });
            console.error(`[Reminders] unexpected failure for ${page.id}:`, err?.message || err);
        }
    }

    return {
        dryRun: false,
        configured: true,
        due: work.length,
        processed: batch.length,
        sent,
        nudgesSent,
        failed,
        skipped,
        nudgeSkipped,
        truncated: work.length > batch.length,
        failures: failures.slice(0, 10),
        durationMs: Date.now() - startedAt,
    };
}
