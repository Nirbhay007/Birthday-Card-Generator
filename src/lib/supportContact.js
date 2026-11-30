/**
 * Support contact, from env only (never invented).
 *
 * NEXT_PUBLIC_SUPPORT_WHATSAPP holds digits. wa.me needs the country code, so
 * a bare 10-digit Indian mobile (the wrangler value today) gets 91 in front.
 * Every surface that links to WhatsApp support (contact and refund pages,
 * SupportCard, emails) goes through this, so they can never disagree.
 *
 * Next inlines NEXT_PUBLIC_* at build time: the variable must be present in
 * the build environment, not only in the runtime vars.
 */
export function supportWhatsAppNumber() {
    const digits = String(process.env.NEXT_PUBLIC_SUPPORT_WHATSAPP || '').replace(/\D/g, '');
    if (!digits) return '';
    return digits.length === 10 ? `91${digits}` : digits;
}

/** https://wa.me/<number>[?text=…], or '' when no number is configured. */
export function supportWhatsAppUrl(text = '') {
    const number = supportWhatsAppNumber();
    if (!number) return '';
    return `https://wa.me/${number}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}
