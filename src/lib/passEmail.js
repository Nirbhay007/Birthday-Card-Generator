/**
 * "Your Birthday Pass" receipt email: the pass link (magic key) the buyer
 * keeps. Pure string builder, same look as emailTemplates.js ("Candlelight on
 * Paper": paper, ink, one vermilion action; a velvet band with champagne gold
 * for paid moments). No Resend and no database here: sendReceiptForOrder()
 * in lib/email.js claims `receiptSentAt` once per order and sends this with
 * the idempotency key `pass-receipt:<orderId>`, so /verify, the webhook and
 * the status poller all stay on the one receipt path.
 *
 * The layout helpers in emailTemplates.js are private to it, so the few that
 * this email needs are repeated here with the same tokens. Every dynamic
 * value goes through escapeHtml.
 */
import { PASS_CARD_LIMIT, PASS_DAYS } from '@/lib/pricing';
import { escapeHtml, formatDate, formatMoney } from '@/lib/emailTemplates';
import { SITE_URL } from '@/lib/site';

const BRAND = 'BirthdayGen';
const SITE_LABEL = SITE_URL.replace(/^https?:\/\//, '');

const PAPER = '#FAF9F7';
const PAPER_2 = '#F3EFE9';
const LINE = '#E9E3DC';
const INK = '#1C1917';
const MUTED = '#57534E';
const SUBTLE = '#78716C';
const BRAND_600 = '#C5401A';
const VELVET = '#120E0C';
const VELVET_INK = '#F6EFE6';
const GOLD_300 = '#F7DC9A';
const GOLD_600 = '#C8962B';
const GOLD_800 = '#6B4A0F';
const GOLD_SOFT = '#FBF3DC';
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const DAY_MS = 24 * 60 * 60 * 1000;

/** When a pass paid at `paidAt` ends. Same arithmetic as lib/pass.js. */
export function passExpiry(paidAt) {
    const t = paidAt instanceof Date ? paidAt.getTime() : new Date(paidAt).getTime();
    return Number.isFinite(t) ? new Date(t + PASS_DAYS * DAY_MS) : null;
}

const NEXT_STEPS = [
    { title: 'Open your pass link on the phone you make cards on', body: 'Once is enough. That phone then remembers your pass.' },
    { title: 'Make a card as usual', body: 'Cards are free to make. Photos, voice and the look come first.' },
    { title: 'Tap "Use your Birthday Pass"', body: 'It shows up when you upgrade a card. Premiere switches on, free.' },
];

function button(href, label) {
    return `<a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 24px;border-radius:999px;background:${BRAND_600};color:#ffffff;border:1px solid ${BRAND_600};font-family:${FONT};font-size:15px;font-weight:700;text-decoration:none;line-height:1.2;">${escapeHtml(label)}</a>`;
}

function eyebrow(text) {
    return `<p style="margin:0 0 10px;color:${BRAND_600};font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">${escapeHtml(text)}</p>`;
}

function paragraph(html, { size = 15, color = MUTED, top = 0 } = {}) {
    return `<p style="margin:${top}px 0 0;color:${color};font-size:${size}px;line-height:1.65;">${html}</p>`;
}

function linkBox(label, url) {
    return `<div style="margin:18px 0 0;padding:14px 16px;border-radius:14px;background:${GOLD_SOFT};border:1px solid #F1DFA8;">
            <p style="margin:0 0 6px;color:${GOLD_800};font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">${escapeHtml(label)}</p>
            <p style="margin:0;color:${INK};font-size:13px;line-height:1.6;word-break:break-all;"><a href="${escapeHtml(url)}" style="color:${INK};text-decoration:underline;">${escapeHtml(url)}</a></p>
          </div>`;
}

function checklist(title, items) {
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

function steps(title, items) {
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
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;border-collapse:collapse;">
            ${rows.map(([label, value]) => `<tr>
              <td style="padding:9px 0;border-bottom:1px solid ${PAPER_2};color:${SUBTLE};font-size:13px;width:34%;">${escapeHtml(label)}</td>
              <td style="padding:9px 0;border-bottom:1px solid ${PAPER_2};color:${INK};font-size:13px;font-weight:600;word-break:break-word;">${escapeHtml(value)}</td>
            </tr>`).join('')}
          </table>`;
}

function layout({ preheader, body, footer }) {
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
        <tr><td style="background:${VELVET};padding:22px 28px 20px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="font-size:17px;font-weight:800;letter-spacing:-0.3px;color:${VELVET_INK};">${BRAND}</td>
            <td align="right" style="padding-left:12px;"><span style="display:inline-block;white-space:nowrap;padding:5px 11px;border-radius:999px;border:1px solid ${GOLD_600};color:${GOLD_300};font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">Birthday Pass</span></td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:26px 28px 30px;font-family:${FONT};">${body}</td></tr>
        <tr><td style="padding:18px 28px 22px;background:${PAPER};border-top:1px solid ${LINE};color:${SUBTLE};font-size:12px;line-height:1.6;">${footer}</td></tr>
      </table>
      <p style="margin:14px 0 0;color:${SUBTLE};font-size:12px;">${BRAND} · ${SITE_LABEL}</p>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * renderPassEmail({ amount, currency, orderId, paymentId, paidAt, passLink, supportUrl })
 * → { subject, html, text }
 *   passLink  `${siteUrl()}/pass?key=<pass_…>` (the magic link; required)
 *   amount    minor units (paise / cents) straight from the order row
 */
export function renderPassEmail({
    amount = 0,
    currency = 'INR',
    orderId = '',
    paymentId = '',
    paidAt = null,
    passLink = '',
    supportUrl = '',
} = {}) {
    const money = formatMoney(amount, currency);
    const tz = String(currency).toUpperCase() === 'INR' ? 'Asia/Kolkata' : 'UTC';
    const paidDate = formatDate(paidAt, { timeZone: tz });
    const expires = passExpiry(paidAt);
    const until = expires ? formatDate(expires, { timeZone: tz }) : '';

    const included = [
        `Premiere on every card you make${until ? ` until ${until}` : ' for a year'}, up to ${PASS_CARD_LIMIT} cards`,
        'Upgrade any of them to Group by paying just the difference',
        'A calendar file of their birthdays for your phone, with a reminder 3 days before',
    ];
    const details = [
        ['Plan', 'Birthday Pass'],
        money ? ['Amount', `${money} · one-time`] : null,
        paidDate ? ['Paid on', paidDate] : null,
        until ? ['Valid until', until] : null,
        ['Cards', `Up to ${PASS_CARD_LIMIT}`],
        orderId ? ['Order', orderId] : null,
        paymentId ? ['Payment', paymentId] : null,
    ].filter(Boolean);

    const intro = until
        ? `Premiere is yours on up to ${PASS_CARD_LIMIT} cards until ${until}. This email holds your pass link: keep it.`
        : `Premiere is yours on up to ${PASS_CARD_LIMIT} cards for a year. This email holds your pass link: keep it.`;

    const html = layout({
        preheader: `Premiere on every card you make for a year. Your pass link is inside.`,
        body: `
          ${eyebrow('Payment confirmed')}
          <h1 style="margin:0 0 12px;font-size:26px;line-height:1.2;letter-spacing:-0.5px;font-weight:800;color:${INK};">Your Birthday Pass</h1>
          ${paragraph(escapeHtml(intro))}
          ${passLink ? `<p style="margin:26px 0 0;">${button(passLink, 'Open your pass')}</p>` : ''}
          ${passLink ? linkBox('Your pass link · keep it to yourself', passLink) : ''}
          ${paragraph('Anyone who has this link can use your pass, so do not post it. Your cards are not affected if the pass ends: they keep Premiere.', { size: 13, color: SUBTLE, top: 10 })}
          ${steps('How to use it', NEXT_STEPS)}
          ${checklist('What your pass includes', included)}
          ${detailsTable(details)}
          ${paragraph('One-time payment. No subscription, no recurring charge, no account needed.', { size: 13, color: SUBTLE, top: 18 })}
        `,
        footer: `
          <p style="margin:0 0 8px;">You are receiving this because you gave this email at checkout.</p>
          ${supportUrl ? `<p style="margin:0;"><a href="${escapeHtml(supportUrl)}" style="color:${BRAND_600};font-weight:700;text-decoration:none;">Need help with your purchase? WhatsApp us</a></p>` : ''}
        `,
    });

    const lines = [
        'Payment confirmed',
        '',
        'Your Birthday Pass',
        intro,
        '',
        passLink ? `Open your pass: ${passLink}` : '',
        'Anyone who has this link can use your pass, so do not post it.',
        'Your cards are not affected if the pass ends: they keep Premiere.',
        '',
        'How to use it:',
        ...NEXT_STEPS.map((step, i) => `${i + 1}. ${step.title}: ${step.body}`),
        '',
        'What your pass includes:',
        ...included.map((item) => `- ${item}`),
        '',
        ...details.map(([label, value]) => `${label}: ${value}`),
        '',
        'One-time payment. No subscription, no recurring charge, no account needed.',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ];

    return {
        subject: 'Your Birthday Pass is ready',
        html,
        text: lines.join('\n').trim(),
    };
}
