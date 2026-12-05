/**
 * Transactional email templates for payment confirmations, checkout
 * recovery, birthday reminders and scheduled delivery. Pure string builders:
 * no Resend, no database, no env-dependent side effects (apart from the
 * optional support URL passed in by the caller).
 *
 * Every dynamic value is HTML-escaped. User names and links are untrusted.
 *
 * Look: "Candlelight on Paper" (DESIGN.md). Porcelain paper, ink type, one
 * vermilion action colour; paid moments get a velvet band with champagne
 * gold, and gold only ever means paid. No emoji in chrome or subjects.
 * Amounts always come from the order row (minor units) via pricing.js
 * formatMoney, so receipts follow the ladder automatically.
 */
import { PLANS, TIERS, formatMoney as formatMinor } from '@/lib/pricing';

const BRAND = 'BirthdayGen';
const SITE_LABEL = 'birthday.nirbhay.online';

// Design tokens (DESIGN.md §4), inlined for email clients.
const PAPER = '#FAF9F7';
const PAPER_2 = '#F3EFE9';
const LINE = '#E9E3DC';
const INK = '#1C1917';
const MUTED = '#57534E';
const SUBTLE = '#78716C';
const BRAND_600 = '#C5401A';
const VELVET = '#120E0C';
const VELVET_INK = '#F6EFE6';
const VELVET_MUTED = '#B5A99C';
const GOLD_300 = '#F7DC9A';
const GOLD_600 = '#C8962B';
const GOLD_800 = '#6B4A0F';
const GOLD_SOFT = '#FBF3DC';

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[char]));
}

/** `amount` is in the smallest currency unit (paise / cents). '' for nothing to show. */
export function formatMoney(amount, currency) {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return '';
    const code = String(currency || 'INR').toUpperCase();
    return formatMinor(n, code === 'USD' ? 'USD' : 'INR');
}

/**
 * '1 December 2026'. Date-only values (birthdays) are stored at UTC midnight,
 * so UTC is the default; an instant such as paidAt passes the buyer's zone.
 */
export function formatDate(value, { withYear = true, timeZone = 'UTC' } = {}) {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    try {
        return new Intl.DateTimeFormat('en-GB', {
            day: 'numeric',
            month: 'long',
            ...(withYear ? { year: 'numeric' } : {}),
            timeZone,
        }).format(date);
    } catch {
        return '';
    }
}

/** "Priya’s" — names are untrusted and escaped by the caller. */
function possessive(name) {
    return `${name}’s`;
}

function planNameFor(tier) {
    const plan = TIERS[tier]?.plan;
    if (plan) return PLANS[plan]?.name || 'VIP';
    return PLANS.universe.name;
}

function button(href, label, { secondary = false } = {}) {
    const bg = secondary ? '#ffffff' : BRAND_600;
    const color = secondary ? INK : '#ffffff';
    const border = secondary ? `1px solid ${LINE}` : `1px solid ${BRAND_600}`;
    return `<a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 24px;border-radius:999px;background:${bg};color:${color};border:${border};font-family:${FONT};font-size:15px;font-weight:700;text-decoration:none;line-height:1.2;">${escapeHtml(label)}</a>`;
}

function eyebrow(text, color = BRAND_600) {
    return `<p style="margin:0 0 10px;color:${color};font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">${escapeHtml(text)}</p>`;
}

function heading(text) {
    return `<h1 style="margin:0 0 12px;font-size:26px;line-height:1.2;letter-spacing:-0.5px;font-weight:800;color:${INK};">${escapeHtml(text)}</h1>`;
}

function paragraph(html, { size = 15, color = MUTED, top = 0 } = {}) {
    return `<p style="margin:${top}px 0 0;color:${color};font-size:${size}px;line-height:1.65;">${html}</p>`;
}

/** A boxed link the buyer can copy (magic link, contributor link). */
function linkBox(label, url, { gold = false } = {}) {
    const bg = gold ? GOLD_SOFT : PAPER;
    const border = gold ? '#F1DFA8' : LINE;
    const labelColor = gold ? GOLD_800 : SUBTLE;
    return `<div style="margin:18px 0 0;padding:14px 16px;border-radius:14px;background:${bg};border:1px solid ${border};">
            <p style="margin:0 0 6px;color:${labelColor};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">${escapeHtml(label)}</p>
            <p style="margin:0;color:${INK};font-size:13px;line-height:1.6;word-break:break-all;"><a href="${escapeHtml(url)}" style="color:${INK};text-decoration:underline;">${escapeHtml(url)}</a></p>
          </div>`;
}

/** Checklist of what is switched on. Gold ticks: paid meaning. */
function checklist(title, items) {
    if (!items.length) return '';
    return `<div style="margin:22px 0 0;padding:16px 18px;border-radius:16px;background:${PAPER};border:1px solid ${LINE};">
            <p style="margin:0 0 10px;color:${INK};font-size:14px;font-weight:700;">${escapeHtml(title)}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
              ${items.map((item) => `<tr>
                <td width="22" valign="top" style="padding:4px 0;color:${GOLD_600};font-size:14px;font-weight:800;line-height:1.5;">&#10003;</td>
                <td style="padding:4px 0;color:${MUTED};font-size:14px;line-height:1.5;">${escapeHtml(item)}</td>
              </tr>`).join('')}
            </table>
          </div>`;
}

/** Numbered next steps (Premiere setup). */
function steps(title, items) {
    if (!items.length) return '';
    return `<div style="margin:22px 0 0;">
            <p style="margin:0 0 10px;color:${INK};font-size:14px;font-weight:700;">${escapeHtml(title)}</p>
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
              ${items.map((item, i) => `<tr>
                <td width="34" valign="top" style="padding:6px 0;">
                  <span style="display:inline-block;width:24px;height:24px;border-radius:999px;background:${INK};color:#ffffff;font-size:12px;font-weight:700;line-height:24px;text-align:center;">${i + 1}</span>
                </td>
                <td style="padding:6px 0;color:${INK};font-size:14px;line-height:1.5;"><strong>${escapeHtml(item.title)}</strong><br><span style="color:${MUTED};">${escapeHtml(item.body)}</span></td>
              </tr>`).join('')}
            </table>
          </div>`;
}

function detailsTable(rows) {
    if (!rows.length) return '';
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;border-collapse:collapse;">
            ${rows.map(([label, value]) => `<tr>
              <td style="padding:9px 0;border-bottom:1px solid ${PAPER_2};color:${SUBTLE};font-size:13px;width:34%;">${escapeHtml(label)}</td>
              <td style="padding:9px 0;border-bottom:1px solid ${PAPER_2};color:${INK};font-size:13px;font-weight:600;word-break:break-word;">${escapeHtml(value)}</td>
            </tr>`).join('')}
          </table>`;
}

/**
 * Shared shell. `band` adds the velvet "candlelight" header with a gold plan
 * label for paid moments; otherwise a paper header with the vermilion ribbon.
 */
function layout({ preheader, body, footer, band = null }) {
    const header = band
        ? `<tr><td style="background:${VELVET};padding:22px 28px 20px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
              <td style="font-size:17px;font-weight:800;letter-spacing:-0.3px;color:${VELVET_INK};">${BRAND}</td>
              <td align="right" style="padding-left:12px;"><span style="display:inline-block;white-space:nowrap;padding:5px 11px;border-radius:999px;border:1px solid ${GOLD_600};color:${GOLD_300};font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">${escapeHtml(band)}</span></td>
            </tr></table>
          </td></tr>`
        : `<tr><td style="padding:22px 28px 0;">
            <span style="font-size:17px;font-weight:800;letter-spacing:-0.3px;color:${INK};">${BRAND}</span>
            <div style="margin:14px 0 0;height:2px;width:40px;background:${BRAND_600};line-height:2px;font-size:0;">&nbsp;</div>
          </td></tr>`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="x-apple-disable-message-reformatting">
  <meta name="color-scheme" content="light">
  <title>${escapeHtml(BRAND)}</title>
</head>
<body style="margin:0;padding:0;background:${PAPER};font-family:${FONT};color:${INK};">
  <div style="display:none;font-size:1px;color:${PAPER};line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER};padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid ${LINE};">
        ${header}
        <tr><td style="padding:26px 28px 30px;font-family:${FONT};">${body}</td></tr>
        <tr><td style="padding:18px 28px 22px;background:${PAPER};border-top:1px solid ${LINE};color:${SUBTLE};font-size:12px;line-height:1.6;">${footer}</td></tr>
      </table>
      <p style="margin:14px 0 0;color:${SUBTLE};font-size:12px;">${BRAND} · ${SITE_LABEL}</p>
    </td></tr>
  </table>
</body>
</html>`;
}

function supportFooter(lead, supportUrl, label = 'Need help? WhatsApp us') {
    return `
          <p style="margin:0 0 8px;">${escapeHtml(lead)}</p>
          ${supportUrl ? `<p style="margin:0;"><a href="${escapeHtml(supportUrl)}" style="color:${BRAND_600};font-weight:700;text-decoration:none;">${escapeHtml(label)}</a></p>` : ''}
        `;
}

const PREMIERE_STEPS = [
    { title: 'Set the 12:00 AM reveal', body: 'The link works now and counts down to midnight on their birthday.' },
    { title: 'Record your voice note', body: 'Up to 60 seconds. It plays when they open the card.' },
    { title: 'Add a secret gift', body: 'A line they scratch to reveal after the candles.' },
];

/**
 * Receipt copy per tier. Names are raw here and escaped at render. Subjects
 * never carry user-written text (a recipient name typed into a form): a
 * subject is the one part of the email a stranger could use to put their own
 * words in someone else's inbox from our domain.
 */
function receiptCopy({ tier, name, fromPlanName }) {
    const forName = name ? possessive(name) : 'your';
    const upgradeLine = fromPlanName ? ` You paid only the difference from ${fromPlanName}.` : '';
    switch (tier) {
        case 'card_premiere':
            return {
                subject: 'Premiere is on for your card',
                title: 'Premiere is on',
                preheader: 'Set the 12:00 AM reveal, record your voice note and add a secret gift.',
                intro: `Premiere is switched on for ${forName} card, on the same link you already shared.${upgradeLine} Three quick steps make it the midnight surprise.`,
                listTitle: 'Switched on now',
                list: PLANS.premiere.outcomes,
                cta: 'Set up Premiere',
            };
        case 'group_card':
            return {
                subject: 'Your group card is ready to sign',
                title: 'Your group card is live',
                preheader: 'Share the contributor link so everyone can sign one card.',
                intro: `${name ? `${possessive(name)} card` : 'Your card'} is now a group card.${upgradeLine} Share the contributor link with the gang: everyone adds a wish, and every Premiere feature is switched on too.`,
                listTitle: 'Switched on now',
                list: PLANS.group.outcomes.slice(0, 4),
                cta: 'Open the contributor page',
            };
        case 'universe':
            return {
                subject: 'Your Love Letter Universe is ready',
                title: 'Your love letter is ready',
                preheader: 'Your Love Letter Universe and its magic link are ready to share.',
                intro: 'Your Love Letter Universe is unlocked: the letter, the reasons and promises, the album, the film and the keepsake. Save the magic link below: it opens the letter on any phone, and it is theirs to keep.',
                listTitle: '',
                list: [],
                cta: 'Open your love letter',
            };
        case 'card_vip':
        default:
            return {
                subject: 'VIP is on for your card',
                title: 'VIP is on',
                preheader: 'Every look, every song and all your photos are switched on.',
                intro: `VIP is switched on for ${forName} card, on the same link you already shared.${upgradeLine} Every photo is showing now, and you can change the look or the song any time from the card.`,
                listTitle: 'Switched on now',
                list: PLANS.vip.outcomes,
                cta: 'Open the card',
            };
    }
}

/**
 * Payment confirmation. Deliberately not called a tax invoice: BirthdayGen
 * does not collect GST details, so this is a plain record of the payment.
 *
 * cardUrl: the card link (Premiere receipts pass /b/{id}?vip=1).
 * contributorUrl: /b/{id}/add for group cards.
 * editLink: the universe's owner edit link (magic link + &edit=1), for the
 *   buyer only: it reopens the studio for the same recipient on any device.
 * fromPlan: 'vip' | 'premiere' for pay-the-difference upgrades.
 */
export function renderReceiptEmail({
    tier = 'universe',
    recipientName = '',
    amount = 0,
    currency = 'INR',
    orderId = '',
    paymentId = '',
    paidAt = null,
    cardUrl = '',
    contributorUrl = '',
    magicLink = '',
    editLink = '',
    supportUrl = '',
    fromPlan = null,
} = {}) {
    const safeTier = TIERS[tier] ? tier : 'universe';
    const isCard = !!TIERS[safeTier].plan;
    const isGroup = safeTier === 'group_card';
    const ownerEdit = !isCard && magicLink && editLink ? editLink : '';
    const name = String(recipientName || '').trim();
    const money = formatMoney(amount, currency);
    // Rupee buyers pay in India: a 1:30 AM IST payment is dated that day, not
    // the UTC day before. Other currencies keep UTC.
    const date = formatDate(paidAt, { timeZone: String(currency).toUpperCase() === 'INR' ? 'Asia/Kolkata' : 'UTC' });
    const planName = planNameFor(safeTier);
    const fromPlanName = fromPlan && PLANS[fromPlan] ? PLANS[fromPlan].name : '';
    const copy = receiptCopy({ tier: safeTier, name, fromPlanName });

    const details = [
        ['Plan', fromPlanName ? `${planName} (upgrade from ${fromPlanName})` : planName],
        money ? ['Amount', `${money} · one-time`] : null,
        date ? ['Paid on', date] : null,
        orderId ? ['Order', orderId] : null,
        paymentId ? ['Payment', paymentId] : null,
    ].filter(Boolean);

    const primaryLink = isGroup ? (contributorUrl || cardUrl) : isCard ? cardUrl : magicLink;
    const cta = primaryLink ? `<p style="margin:26px 0 0;">${button(primaryLink, copy.cta)}</p>` : '';
    const secondary = isGroup && cardUrl && contributorUrl
        ? `<p style="margin:12px 0 0;">${button(cardUrl, 'Open the card', { secondary: true })}</p>`
        : '';

    const html = layout({
        band: safeTier === 'universe' ? 'Love Letter' : planName,
        preheader: copy.preheader,
        body: `
          ${eyebrow(fromPlanName ? `Upgrade from ${fromPlanName} · Paid` : 'Payment confirmed')}
          ${heading(copy.title)}
          ${paragraph(escapeHtml(copy.intro))}
          ${safeTier === 'card_premiere' ? steps('Make it the midnight surprise', PREMIERE_STEPS) : ''}
          ${cta}
          ${secondary}
          ${isGroup && contributorUrl ? linkBox('Contributor link · share with the group', contributorUrl) : ''}
          ${!isCard && magicLink ? linkBox('Your magic link', magicLink, { gold: true }) : ''}
          ${ownerEdit ? `<p style="margin:12px 0 0;">${button(ownerEdit, 'Edit your universe', { secondary: true })}</p>` : ''}
          ${ownerEdit ? paragraph('Keep the edit link for yourself: it reopens your studio on any phone. Send them the magic link above.', { size: 13, color: SUBTLE, top: 8 }) : ''}
          ${checklist(copy.listTitle, copy.list)}
          ${detailsTable(details)}
          ${paragraph('One-time payment. No subscription, no recurring charge, no account needed.', { size: 13, color: SUBTLE, top: 18 })}
        `,
        footer: supportFooter(
            'You are receiving this because you gave this email at checkout.',
            supportUrl,
            'Need help with your purchase? WhatsApp us'
        ),
    });

    const textLines = [
        fromPlanName ? `Payment confirmed · Upgrade from ${fromPlanName}` : 'Payment confirmed',
        '',
        copy.title,
        copy.intro,
        '',
    ];
    if (safeTier === 'card_premiere') {
        textLines.push('Make it the midnight surprise:');
        PREMIERE_STEPS.forEach((step, i) => textLines.push(`${i + 1}. ${step.title}: ${step.body}`));
        textLines.push('');
    }
    if (primaryLink) textLines.push(`${copy.cta}: ${primaryLink}`);
    if (isGroup && cardUrl && contributorUrl) textLines.push(`Open the card: ${cardUrl}`);
    if (!isCard && magicLink) textLines.push(`Magic link: ${magicLink}`);
    if (ownerEdit) textLines.push(`Edit your universe (keep this one for yourself): ${ownerEdit}`);
    if (copy.list.length) {
        textLines.push('', `${copy.listTitle}:`, ...copy.list.map((item) => `- ${item}`));
    }
    textLines.push(
        '',
        ...details.map(([label, value]) => `${label}: ${value}`),
        '',
        'One-time payment. No subscription, no recurring charge, no account needed.',
        supportUrl ? `Need help? ${supportUrl}` : ''
    );
    const text = textLines.join('\n').trim();

    return { subject: copy.subject, html, text };
}

/**
 * Annual reminder, sent inside a 7-day window before the next birthday.
 * Includes an unsubscribe link and a List-Unsubscribe header upstream.
 */
export function renderReminderEmail({
    recipientName = '',
    senderName = '',
    birthdayDate = null,
    daysUntil = 7,
    cardUrl = '',
    createUrl = '',
    unsubscribeUrl = '',
    supportUrl = '',
} = {}) {
    const name = String(recipientName || '').trim() || 'someone special';
    const from = String(senderName || '').trim();
    const date = formatDate(birthdayDate);
    const when = daysUntil <= 0
        ? 'today'
        : daysUntil === 1
            ? 'tomorrow'
            : `in ${daysUntil} days`;
    const subject = `${possessive(name)} birthday is ${when}`;

    const html = layout({
        preheader: `${possessive(name)} birthday is ${when}. Your card and photos are still saved.`,
        body: `
          ${eyebrow('Birthday reminder')}
          ${heading(`${possessive(name)} birthday is ${when}`)}
          ${paragraph(`${date ? `Their birthday is on <strong style="color:${INK};">${escapeHtml(date)}</strong>. ` : ''}You made a ${BRAND} card${from ? ` from ${escapeHtml(from)}` : ''} for ${escapeHtml(name)}, and it is still saved, photos and all.`)}
          ${paragraph('Open it again, share the same link, or make a fresh card for this year. Either way, you are already ahead of everyone who forgot.', { top: 14 })}
          <p style="margin:24px 0 0;">${button(cardUrl, 'Open the saved card')}</p>
          <p style="margin:12px 0 0;">${button(createUrl, 'Make a fresh card', { secondary: true })}</p>
        `,
        footer: `
          <p style="margin:0 0 8px;">You asked for this reminder when you created the card. One email a year for this card, nothing else.</p>
          <p style="margin:0;">${unsubscribeUrl ? `No more reminders? <a href="${escapeHtml(unsubscribeUrl)}" style="color:${BRAND_600};text-decoration:underline;">Unsubscribe</a>.` : 'Reply to this email to stop reminders.'}${supportUrl ? ` · <a href="${escapeHtml(supportUrl)}" style="color:${BRAND_600};text-decoration:none;">Need help?</a>` : ''}</p>
        `,
    });

    const text = [
        `${possessive(name)} birthday is ${when}`,
        '',
        date ? `Their birthday is on ${date}.` : '',
        `You made a ${BRAND} card for ${name}${from ? ` from ${from}` : ''}, and it is still saved, photos and all.`,
        '',
        `Open the saved card: ${cardUrl}`,
        `Make a fresh card: ${createUrl}`,
        '',
        'You asked for this reminder when you created the card. One email a year for this card, nothing else.',
        unsubscribeUrl ? `Unsubscribe: ${unsubscribeUrl}` : '',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ].join('\n').trim();

    return { subject, html, text };
}

/** Recovery copy per tier. Honest: what is saved, what it adds, no timers. Fixed subjects (no user text). */
function recoveryCopy({ tier, name, fromPlanName }) {
    const upgrade = fromPlanName ? ` (upgrade from ${fromPlanName})` : '';
    switch (tier) {
        case 'card_premiere':
            return {
                subject: 'Your Premiere upgrade is still waiting',
                what: name ? `The Premiere upgrade${upgrade} for ${possessive(name)} card` : `Your Premiere upgrade${upgrade}`,
                adds: 'Premiere opens the card at 12:00 AM on their birthday, plays your voice note and hides a secret gift for them to scratch.',
                list: PLANS.premiere.outcomes.slice(0, 3),
            };
        case 'group_card':
            return {
                subject: 'Your group card is still waiting',
                what: name ? `The group card${upgrade} for ${name}` : `Your group card${upgrade}`,
                adds: 'A group card gives everyone one link to sign, with their wishes on a wall inside the card.',
                list: PLANS.group.outcomes.slice(0, 3),
            };
        case 'universe':
            return {
                subject: 'Your Love Letter Universe is still waiting',
                what: name ? `The Love Letter Universe for ${name}` : 'Your Love Letter Universe',
                adds: 'It unlocks the letter, the reasons and promises, the album, the film and a magic link that is theirs to keep.',
                list: [],
            };
        case 'card_vip':
        default:
            return {
                subject: 'Your VIP card is still waiting',
                what: name ? `The VIP upgrade${upgrade} for ${possessive(name)} card` : `Your VIP upgrade${upgrade}`,
                adds: 'VIP switches on every look, every song and all your photos on the same link.',
                list: PLANS.vip.outcomes.slice(0, 3),
            };
    }
}

/**
 * Abandoned-checkout recovery. Sent once, a couple of hours after an order was
 * created and left unpaid. The link is signed (order id + poll token) so only
 * the buyer who received this email can resume the exact order, at the exact
 * amount they saw.
 */
export function renderRecoveryEmail({
    recipientName = '',
    tier = 'universe',
    amount = 0,
    currency = 'INR',
    resumeUrl = '',
    supportUrl = '',
    fromPlan = null,
} = {}) {
    const safeTier = TIERS[tier] ? tier : 'universe';
    const name = String(recipientName || '').trim();
    const money = formatMoney(amount, currency);
    const fromPlanName = fromPlan && PLANS[fromPlan] ? PLANS[fromPlan].name : '';
    const copy = recoveryCopy({ tier: safeTier, name, fromPlanName });
    const saved = `${copy.what} is saved${money ? `, and the ${money} checkout is still open` : ''}. Nothing was charged.`;

    const html = layout({
        preheader: `${copy.what} is saved. Pick up where you left off.`,
        body: `
          ${eyebrow('Still saved for you')}
          ${heading('You were one tap away')}
          ${paragraph(`${escapeHtml(saved)} If the payment window closed or your UPI app interrupted the flow, you can finish it here.`)}
          ${paragraph(escapeHtml(copy.adds), { top: 14 })}
          <p style="margin:24px 0 0;">${button(resumeUrl, 'Finish my checkout')}</p>
          ${checklist(copy.list.length ? 'What it switches on' : '', copy.list)}
          ${paragraph('This link is tied to your order. If you already completed the payment, you can ignore this email: your card unlocks automatically. One-time payment, no subscription.', { size: 13, color: SUBTLE, top: 18 })}
        `,
        footer: supportFooter('You are receiving this because someone started a BirthdayGen checkout with this email address. It is a one-off message: we send at most one per checkout. If it was not you, ignore it, nothing was charged.', supportUrl),
    });

    const text = [
        'You were one tap away',
        '',
        `${saved} If the payment window closed or your UPI app interrupted the flow, you can finish it here.`,
        copy.adds,
        '',
        `Finish my checkout: ${resumeUrl}`,
        '',
        'If you already completed the payment, you can ignore this email. One-time payment, no subscription.',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ].join('\n').trim();

    return { subject: copy.subject, html, text };
}

/**
 * Scheduled delivery to the recipient. This is the one email the recipient
 * gets from us, so it stays short: who it is from, one button, no upsell.
 */
export function renderDeliveryEmail({
    recipientName = '',
    senderName = '',
    cardUrl = '',
    supportUrl = '',
} = {}) {
    const name = String(recipientName || '').trim() || 'you';
    const from = String(senderName || '').trim();
    const subject = from ? `${from} sent you a birthday surprise` : 'Someone sent you a birthday surprise';

    const html = layout({
        preheader: `A birthday surprise for ${name}. Open it on your phone.`,
        body: `
          ${eyebrow('A birthday surprise')}
          ${heading(`Hey ${name}`)}
          ${paragraph(`${from ? `<strong style="color:${INK};">${escapeHtml(from)}</strong> made something special for your birthday. ` : 'Someone made something special for your birthday. '}Open it on your phone, turn the sound on, and blow out the candles.`)}
          <p style="margin:24px 0 0;">${button(cardUrl, 'Open your surprise')}</p>
          ${paragraph('No app, no signup. The link is yours to keep.', { size: 13, color: SUBTLE, top: 16 })}
        `,
        footer: supportFooter('You are receiving this because someone scheduled a BirthdayGen card for you.', supportUrl, 'Trouble opening it? WhatsApp us'),
    });

    const text = [
        `Hey ${name}`,
        '',
        `${from ? `${from} made` : 'Someone made'} something special for your birthday. Open it on your phone and blow out the candles.`,
        '',
        `Open your surprise: ${cardUrl}`,
        '',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ].join('\n').trim();

    return { subject, html, text };
}

/**
 * Delivery assist for the creator when we do not have the recipient's email.
 * No WhatsApp provider is connected, so the honest fallback is a ready-to-send
 * WhatsApp link plus the card URL — the creator sends it themselves.
 */
export function renderDeliveryAssistEmail({
    recipientName = '',
    cardUrl = '',
    whatsappUrl = '',
    scheduledLabel = '',
    supportUrl = '',
} = {}) {
    const name = String(recipientName || '').trim() || 'them';
    const subject = `Time to send ${possessive(name)} birthday card`;

    const html = layout({
        preheader: 'Your scheduled delivery is due. One tap to send it on WhatsApp.',
        body: `
          ${eyebrow('Scheduled delivery')}
          ${heading(`It’s time to send ${possessive(name)} card`)}
          ${paragraph(`You asked us to remind you${scheduledLabel ? ` on ${escapeHtml(scheduledLabel)}` : ''}. We do not have ${escapeHtml(possessive(name))} email, so here is the card and a WhatsApp message ready to go.`)}
          <p style="margin:24px 0 0;">${button(whatsappUrl, 'Send on WhatsApp')}</p>
          <p style="margin:12px 0 0;">${button(cardUrl, 'Open the card first', { secondary: true })}</p>
        `,
        footer: supportFooter('You scheduled this delivery on BirthdayGen.', supportUrl),
    });

    const text = [
        `It’s time to send ${possessive(name)} card`,
        '',
        `You asked us to remind you${scheduledLabel ? ` on ${scheduledLabel}` : ''}. We do not have ${possessive(name)} email, so here is the card and a WhatsApp message ready to go.`,
        '',
        `Send on WhatsApp: ${whatsappUrl}`,
        `Open the card first: ${cardUrl}`,
        '',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ].join('\n').trim();

    return { subject, html, text };
}

// ── Growth round: open alert + day-before nudge ──────────────────────────

/** A clock time such as '9:14 PM' in `timeZone` (the creator's own zone). '' for an invalid date. */
export function formatClock(value, timeZone = 'Asia/Kolkata') {
    if (!value) return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const options = { hour: 'numeric', minute: '2-digit', hour12: true };
    let label = '';
    try {
        label = new Intl.DateTimeFormat('en-US', { ...options, timeZone }).format(date);
    } catch {
        label = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'Asia/Kolkata' }).format(date);
    }
    // Newer ICU puts a narrow no-break space before PM; plain text wants a normal one.
    return label.replace(/[\u202f\u00a0]/g, ' ');
}

/** A name short enough for a subject line. */
function subjectName(value, fallback) {
    const name = String(value || '').replace(/\s+/g, ' ').trim();
    if (!name) return fallback;
    const chars = Array.from(name);
    return chars.length > 40 ? `${chars.slice(0, 40).join('').trim()}…` : name;
}

// The whole list of emails a creator can get about one card: the open alert, the
// day-before note and, if they asked for it, the recipient's reaction.
const GROWTH_PROMISE = 'You gave us this email on this card. We send one alert the first time it is opened, one note the day before the birthday, and their reaction if they record one for you. Nothing else.';

/** What every growth email tells the creator about why they got it, and how to stop. */
function growthFooter({ unsubscribeUrl, supportUrl }) {
    return `
          <p style="margin:0 0 8px;">${GROWTH_PROMISE}</p>
          <p style="margin:0;">${unsubscribeUrl ? `No more emails for this card? <a href="${escapeHtml(unsubscribeUrl)}" style="color:${BRAND_600};text-decoration:underline;">Unsubscribe</a>.` : 'Reply to this email to stop them.'}${supportUrl ? ` · <a href="${escapeHtml(supportUrl)}" style="color:${BRAND_600};text-decoration:none;">Need help?</a>` : ''}</p>
        `;
}

/**
 * "{name} just opened your birthday surprise": sent once, to the creator,
 * when the first counted recipient view lands (src/lib/openAlert.js).
 *
 * `upsell` ({ line, detail } | null) is for cards below Premiere only: one
 * honest line about adding a voice note on the same link. Premiere cards
 * pass null and get no pitch.
 */
export function renderOpenAlertEmail({
    recipientName = '',
    openedAtLabel = '',
    cardUrl = '',
    upsell = null,
    unsubscribeUrl = '',
    supportUrl = '',
} = {}) {
    const name = String(recipientName || '').trim() || 'They';
    const when = openedAtLabel ? ` at ${openedAtLabel}` : '';
    const subject = `${subjectName(recipientName, 'They')} just opened your birthday surprise`;

    const html = layout({
        preheader: `${name} opened it${when}. Your card is live.`,
        body: `
          ${eyebrow('Opened')}
          ${heading(`${name} opened it${when}`)}
          ${paragraph(`The birthday surprise you made for <strong style="color:${INK};">${escapeHtml(name)}</strong> was just opened. This is the first time, and the only time we will email you about it.`)}
          ${upsell ? paragraph(`<strong style="color:${INK};">${escapeHtml(upsell.line)}</strong>${upsell.detail ? ` <span>${escapeHtml(upsell.detail)}</span>` : ''}`, { top: 14 }) : ''}
          <p style="margin:24px 0 0;">${button(cardUrl, 'See your card')}</p>
        `,
        footer: growthFooter({ unsubscribeUrl, supportUrl }),
    });

    const text = [
        `${name} opened it${when}`,
        '',
        `The birthday surprise you made for ${name} was just opened. This is the first time, and the only time we will email you about it.`,
        upsell ? '' : null,
        upsell ? `${upsell.line}${upsell.detail ? ` ${upsell.detail}` : ''}` : null,
        '',
        `See your card: ${cardUrl}`,
        '',
        GROWTH_PROMISE,
        unsubscribeUrl ? `Unsubscribe: ${unsubscribeUrl}` : '',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ].filter((line) => line !== null).join('\n').trim();

    return { subject, html, text };
}

/**
 * Day-before nudge for a card below Premiere: "{name}'s birthday is tomorrow.
 * Make it open at exactly 12:00 AM · {price}" (src/lib/reminders.js).
 *
 * `priceLabel` is the exact upgradeQuote() figure for this card (already
 * '+₹50' for a VIP card paying the difference). `outcomes` are the Premiere
 * lines from pricing.js, so the email never promises more than the plan does.
 */
export function renderNudgeEmail({
    recipientName = '',
    priceLabel = '',
    upgradeNote = '',
    outcomes = [],
    cardUrl = '',
    unsubscribeUrl = '',
    supportUrl = '',
} = {}) {
    const name = String(recipientName || '').trim() || 'Someone special';
    const subject = `${possessive(subjectName(recipientName, 'Their'))} birthday is tomorrow. Make it open at exactly 12:00 AM${priceLabel ? ` · ${priceLabel}` : ''}`;

    const html = layout({
        band: 'Premiere',
        preheader: `Right now ${name}'s card opens whenever they tap the link. Premiere holds it until midnight.`,
        body: `
          ${eyebrow('Birthday tomorrow')}
          ${heading(`${possessive(name)} birthday is tomorrow`)}
          ${paragraph(`Right now the card you made opens whenever ${escapeHtml(name)} taps the link. With Premiere it stays sealed and opens at exactly 12:00 AM, your time, on their birthday.`)}
          ${checklist('What Premiere adds', outcomes)}
          ${priceLabel ? paragraph(`<strong style="color:${INK};">${escapeHtml(priceLabel)}</strong>${upgradeNote ? ` · ${escapeHtml(upgradeNote)}` : ''} · one-time, same link.`, { top: 16 }) : ''}
          <p style="margin:24px 0 0;">${button(cardUrl, 'Open the card')}</p>
          ${paragraph('Set up on your phone, before midnight tonight. If it is not for you, ignore this: the card works exactly as it is.', { size: 13, color: SUBTLE, top: 16 })}
        `,
        footer: growthFooter({ unsubscribeUrl, supportUrl }),
    });

    const text = [
        `${possessive(name)} birthday is tomorrow`,
        '',
        `Right now the card you made opens whenever ${name} taps the link. With Premiere it stays sealed and opens at exactly 12:00 AM, your time, on their birthday.`,
        '',
        'What Premiere adds:',
        ...outcomes.map((item) => `- ${item}`),
        '',
        priceLabel ? `${priceLabel}${upgradeNote ? ` · ${upgradeNote}` : ''} · one-time, same link.` : '',
        `Open the card: ${cardUrl}`,
        '',
        GROWTH_PROMISE,
        unsubscribeUrl ? `Unsubscribe: ${unsubscribeUrl}` : '',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ].join('\n').trim();

    return { subject, html, text };
}

/**
 * A /teams enquiry, sent to the owner (never to the person who filled the
 * form). All fields are untrusted form input and are escaped.
 */
export function renderTeamsLeadEmail({ name = '', email = '', company = '', teamSize = '', message = '' } = {}) {
    const who = company || name;
    const subject = `Teams enquiry: ${subjectName(who, 'new lead')}${teamSize ? ` (${teamSize} people)` : ''}`;
    const rows = [
        ['Name', name],
        ['Work email', email],
        company ? ['Company', company] : null,
        teamSize ? ['Team size', teamSize] : null,
    ].filter(Boolean);

    const html = layout({
        band: 'Teams',
        preheader: `${name} (${email}) asked about BirthdayGen for Teams.`,
        body: `
          ${eyebrow('BirthdayGen for Teams')}
          ${heading('New Teams enquiry')}
          ${detailsTable(rows)}
          ${message ? `<div style="margin:20px 0 0;padding:14px 16px;border-radius:14px;background:${PAPER};border:1px solid ${LINE};">
            <p style="margin:0 0 6px;color:${SUBTLE};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">Message</p>
            <p style="margin:0;color:${INK};font-size:14px;line-height:1.6;white-space:pre-wrap;word-break:break-word;">${escapeHtml(message)}</p>
          </div>` : ''}
          ${paragraph('Reply to this email to answer them directly: the reply goes to the address above.', { size: 13, color: SUBTLE, top: 18 })}
        `,
        footer: '<p style="margin:0;">Sent from the /teams form on BirthdayGen.</p>',
    });

    const text = [
        'New Teams enquiry',
        '',
        ...rows.map(([label, value]) => `${label}: ${value}`),
        message ? `\nMessage:\n${message}` : '',
        '',
        'Reply to this email to answer them directly.',
    ].join('\n').trim();

    return { subject, html, text };
}

// ── Reaction replay: ready and expiring ──────────────────────────────────

/**
 * "{Name}'s reaction to your card is ready": sent once to the creator when the
 * recipient chose to send the clip they recorded (src/lib/reactionAlert.js).
 * No pitch and no thumbnail: the video is only ever shown in the app.
 */
export function renderReactionReadyEmail({
    recipientName = '',
    expiresLabel = '',
    watchUrl = '',
    unsubscribeUrl = '',
    supportUrl = '',
} = {}) {
    const name = String(recipientName || '').trim() || 'They';
    const subject = `${possessive(subjectName(recipientName, 'Their'))} reaction to your card is ready`;
    const body = `${name} opened your card and chose to record a short video of the moment, just for you. Watch it on the phone you made the card on. It's deleted automatically on ${expiresLabel}, so download it if you'd like to keep it.`;
    const watchLabel = `Watch ${possessive(name)} reaction`;

    const html = layout({
        preheader: `${name} recorded a short video of opening your card. Only you can watch it.`,
        body: `
          ${eyebrow('Reaction')}
          ${heading(`${possessive(name)} reaction is ready`)}
          ${paragraph(escapeHtml(body))}
          <p style="margin:24px 0 0;">${button(watchUrl, watchLabel)}</p>
        `,
        footer: growthFooter({ unsubscribeUrl, supportUrl }),
    });

    const text = [
        `${possessive(name)} reaction is ready`,
        '',
        body,
        '',
        `${watchLabel}: ${watchUrl}`,
        '',
        GROWTH_PROMISE,
        unsubscribeUrl ? `Unsubscribe: ${unsubscribeUrl}` : '',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ].join('\n').trim();

    return { subject, html, text };
}

/** Day 23 of 30, only if the creator has not watched it yet. */
export function renderReactionExpiringEmail({
    recipientName = '',
    expiresLabel = '',
    watchUrl = '',
    unsubscribeUrl = '',
    supportUrl = '',
} = {}) {
    const name = String(recipientName || '').trim() || 'They';
    const subject = `${possessive(subjectName(recipientName, 'Their'))} reaction will be deleted on ${expiresLabel}`;
    const body = `You haven't watched it yet. Open the card on the phone you made it on to watch or download it. After ${expiresLabel} it's gone for good.`;
    const watchLabel = `Watch ${possessive(name)} reaction`;

    const html = layout({
        preheader: `Watch or download it before ${expiresLabel}.`,
        body: `
          ${eyebrow('Reaction')}
          ${heading(`${possessive(name)} reaction will be deleted on ${expiresLabel}`)}
          ${paragraph(escapeHtml(body))}
          <p style="margin:24px 0 0;">${button(watchUrl, watchLabel)}</p>
        `,
        footer: growthFooter({ unsubscribeUrl, supportUrl }),
    });

    const text = [
        `${possessive(name)} reaction will be deleted on ${expiresLabel}`,
        '',
        body,
        '',
        `${watchLabel}: ${watchUrl}`,
        '',
        GROWTH_PROMISE,
        unsubscribeUrl ? `Unsubscribe: ${unsubscribeUrl}` : '',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ].join('\n').trim();

    return { subject, html, text };
}
