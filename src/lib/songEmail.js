/**
 * "Their song" emails: receipt, ready and trouble. Pure string builders in the
 * same look as passEmail.js ("Candlelight on Paper": paper, ink, one vermilion
 * action, a velvet band with champagne gold for paid moments). No Resend and
 * no database here: lib/email.js sendReceiptForOrder() claims the receipt once
 * per order, lib/songs/notify.js sends the other two once per song / take.
 *
 * Links are passed in (siteUrl() lives in email.js, which imports this file).
 * Every dynamic value goes through escapeHtml. These go to the buyer only: the
 * recipient never gets a price or a sales line.
 */
import { SONG } from '@/lib/pricing';
import { escapeHtml, formatDate, formatMoney } from '@/lib/emailTemplates';

const BRAND = 'BirthdayGen';
const SITE_LABEL = 'birthday.nirbhay.online';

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

const AI_NOTE = 'The lyrics and the music are made with AI, and the card says so.';

function button(href, label) {
    return `<a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 24px;border-radius:999px;background:${BRAND_600};color:#ffffff;border:1px solid ${BRAND_600};font-family:${FONT};font-size:15px;font-weight:700;text-decoration:none;line-height:1.2;">${escapeHtml(label)}</a>`;
}

function eyebrow(text) {
    return `<p style="margin:0 0 10px;color:${BRAND_600};font-size:12px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">${escapeHtml(text)}</p>`;
}

function paragraph(html, { size = 15, color = MUTED, top = 0 } = {}) {
    return `<p style="margin:${top}px 0 0;color:${color};font-size:${size}px;line-height:1.65;">${html}</p>`;
}

function note(text) {
    return `<div style="margin:18px 0 0;padding:14px 16px;border-radius:14px;background:${GOLD_SOFT};border:1px solid #F1DFA8;color:${GOLD_800};font-size:13px;line-height:1.6;">${escapeHtml(text)}</div>`;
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
            <td align="right" style="padding-left:12px;"><span style="display:inline-block;white-space:nowrap;padding:5px 11px;border-radius:999px;border:1px solid ${GOLD_600};color:${GOLD_300};font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">Their song</span></td>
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

function supportFooter(supportUrl, why) {
    return `
          <p style="margin:0 0 8px;">${escapeHtml(why)}</p>
          ${supportUrl ? `<p style="margin:0;"><a href="${escapeHtml(supportUrl)}" style="color:${BRAND_600};font-weight:700;text-decoration:none;">Need help with your song? WhatsApp us</a></p>` : ''}
        `;
}

function possessive(name) {
    const n = String(name || '').trim();
    if (!n) return 'Their';
    return /s$/i.test(n) ? `${n}'` : `${n}'s`;
}

function forName(name) {
    const n = String(name || '').trim();
    return n ? `for ${n}` : 'for them';
}

/**
 * renderSongReceiptEmail({ recipientName, amount, currency, orderId, paymentId, paidAt, studioUrl, cardUrl, supportUrl })
 * → { subject, html, text }   amount: minor units straight from the order row
 */
export function renderSongReceiptEmail({
    recipientName = '',
    amount = 0,
    currency = 'INR',
    orderId = '',
    paymentId = '',
    paidAt = null,
    studioUrl = '',
    cardUrl = '',
    supportUrl = '',
} = {}) {
    const money = formatMoney(amount, currency);
    const tz = String(currency).toUpperCase() === 'INR' ? 'Asia/Kolkata' : 'UTC';
    const paidDate = formatDate(paidAt, { timeZone: tz });
    const title = `${possessive(recipientName)} song`;

    const next = [
        { title: 'Take 1 is being recorded', body: 'It is usually ready in a couple of minutes. It goes on the card by itself and plays when they open it.' },
        { title: 'Listen, then keep it or record again', body: `You have ${SONG.takes} takes. If a name sounded off, fix the lyrics and record take 2.` },
        { title: 'Share the card as usual', body: 'Their song replaces the background music. Nothing else on the card changes.' },
    ];
    const details = [
        ['Add-on', 'Their song'],
        recipientName ? ['Song for', recipientName] : null,
        money ? ['Amount', `${money} · one-time`] : null,
        paidDate ? ['Paid on', paidDate] : null,
        ['Takes', String(SONG.takes)],
        orderId ? ['Order', orderId] : null,
        paymentId ? ['Payment', paymentId] : null,
    ].filter(Boolean);

    const html = layout({
        preheader: `Payment received. We are recording ${title} now.`,
        body: `
          ${eyebrow('Payment confirmed')}
          <h1 style="margin:0 0 12px;font-size:26px;line-height:1.2;letter-spacing:-0.5px;font-weight:800;color:${INK};">Recording ${escapeHtml(title)}</h1>
          ${paragraph('Thank you. Your song is being recorded now. We will email you again when take 1 is ready, so you can close this and come back.')}
          ${studioUrl ? `<p style="margin:26px 0 0;">${button(studioUrl, 'Open the song studio')}</p>` : ''}
          ${paragraph('The studio opens on the phone you made the card on. If you are on another device, open the card there first.', { size: 13, color: SUBTLE, top: 10 })}
          ${steps('What happens next', next)}
          ${detailsTable(details)}
          ${note(`${AI_NOTE} ${SONG.refundLine}`)}
          ${cardUrl ? paragraph(`Your card: <a href="${escapeHtml(cardUrl)}" style="color:${INK};">${escapeHtml(cardUrl)}</a>`, { size: 13, color: SUBTLE, top: 18 }) : ''}
        `,
        footer: supportFooter(supportUrl, 'You are receiving this because you gave this email at checkout.'),
    });

    const lines = [
        'Payment confirmed',
        '',
        `Recording ${title}`,
        'Thank you. Your song is being recorded now. We will email you again when take 1 is ready.',
        '',
        studioUrl ? `Open the song studio: ${studioUrl}` : '',
        'The studio opens on the phone you made the card on.',
        '',
        'What happens next:',
        ...next.map((step, i) => `${i + 1}. ${step.title}: ${step.body}`),
        '',
        ...details.map(([label, value]) => `${label}: ${value}`),
        '',
        AI_NOTE,
        SONG.refundLine,
        cardUrl ? `Your card: ${cardUrl}` : '',
        supportUrl ? `Need help? ${supportUrl}` : '',
    ];

    return { subject: `We are recording ${title}`, html, text: lines.join('\n').trim() };
}

/**
 * renderSongReadyEmail({ recipientName, studioUrl, cardUrl, supportUrl })
 * → { subject, html, text }
 */
export function renderSongReadyEmail({ recipientName = '', studioUrl = '', cardUrl = '', supportUrl = '' } = {}) {
    const title = `${possessive(recipientName)} song`;
    const html = layout({
        preheader: `Take 1 is on the card. Listen and sing along.`,
        body: `
          ${eyebrow('Your song is ready')}
          <h1 style="margin:0 0 12px;font-size:26px;line-height:1.2;letter-spacing:-0.5px;font-weight:800;color:${INK};">${escapeHtml(title)} is ready</h1>
          ${paragraph('Take 1 is already on the card: it plays when they open it. Open the studio to listen, sing along, or record take 2.')}
          ${studioUrl ? `<p style="margin:26px 0 0;">${button(studioUrl, 'Listen to the song')}</p>` : ''}
          ${paragraph('The studio opens on the phone you made the card on.', { size: 13, color: SUBTLE, top: 10 })}
          ${cardUrl ? paragraph(`Your card: <a href="${escapeHtml(cardUrl)}" style="color:${INK};">${escapeHtml(cardUrl)}</a>`, { size: 13, color: SUBTLE, top: 14 }) : ''}
          ${note(AI_NOTE)}
        `,
        footer: supportFooter(supportUrl, 'You are receiving this because you bought a song and gave this email at checkout.'),
    });
    const text = [
        `${title} is ready`,
        `Take 1 is already on the card. Open the studio to listen, sing along, or record take 2.`,
        studioUrl ? `Listen to the song: ${studioUrl}` : '',
        'The studio opens on the phone you made the card on.',
        cardUrl ? `Your card: ${cardUrl}` : '',
        AI_NOTE,
        supportUrl ? `Need help? ${supportUrl}` : '',
    ].filter(Boolean).join('\n');
    return { subject: `${title} is ready`, html, text };
}

/**
 * renderSongTroubleEmail({ recipientName, studioUrl, supportUrl })
 * → { subject, html, text }
 */
export function renderSongTroubleEmail({ recipientName = '', studioUrl = '', supportUrl = '' } = {}) {
    const html = layout({
        preheader: 'We could not finish the recording. Nothing is lost.',
        body: `
          ${eyebrow('We hit a problem')}
          <h1 style="margin:0 0 12px;font-size:26px;line-height:1.2;letter-spacing:-0.5px;font-weight:800;color:${INK};">We could not finish the song ${escapeHtml(forName(recipientName))}</h1>
          ${paragraph('We are sorry. The recording did not come through, and a failed take never uses up one of yours. Message us and we will either record it again for you or refund you in full.')}
          ${supportUrl ? `<p style="margin:26px 0 0;">${button(supportUrl, 'WhatsApp us')}</p>` : ''}
          ${studioUrl ? paragraph(`You can also try again yourself from the studio: <a href="${escapeHtml(studioUrl)}" style="color:${INK};">open the studio</a>.`, { size: 14, top: 18 }) : ''}
          ${note(SONG.refundLine)}
        `,
        footer: supportFooter('', 'You are receiving this because you bought a song and gave this email at checkout.'),
    });
    const text = [
        `We could not finish the song ${forName(recipientName)}`,
        'We are sorry. The recording did not come through, and a failed take never uses up one of yours. Message us and we will either record it again or refund you in full.',
        supportUrl ? `WhatsApp us: ${supportUrl}` : '',
        studioUrl ? `Or try again from the studio: ${studioUrl}` : '',
        SONG.refundLine,
    ].filter(Boolean).join('\n');
    return { subject: `We could not finish the song ${forName(recipientName)}`, html, text };
}
