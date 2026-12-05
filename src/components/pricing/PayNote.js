import Link from 'next/link';
import { Lock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { REFUND_LIVE, REFUND_POLICY, TRUST } from '@/lib/pricing';
import { supportWhatsAppUrl } from '@/lib/supportContact';

const TONES = {
    velvet: {
        text: 'text-velvet-muted',
        strong: 'text-velvet-ink',
        link: 'decoration-velvet-muted/60 hover:text-velvet-ink hover:decoration-velvet-ink',
        icon: 'text-gold-300',
    },
    paper: {
        text: 'text-muted',
        strong: 'text-ink',
        link: 'decoration-ink/30 hover:text-ink hover:decoration-ink',
        icon: 'text-success',
    },
};

// The ::before widens the tap target to 44px without changing the line's height.
const LINK_BASE = "relative whitespace-nowrap underline underline-offset-4 before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']";

/**
 * PayNote({ region, tone = 'velvet'|'paper', align = 'center'|'left', oneTime = false, topic, className })
 *
 * The reassurance line that sits right under a pay button, where a buyer
 * hesitates: who handles the money (Razorpay: card details never touch our
 * servers), how it pays (UPI is not promised to a buyer paying in dollars),
 * and where a person answers. `oneTime` adds "One-time · No subscription ·
 * No account" for products whose own copy has not said it yet. The refund
 * line only appears once the owner has confirmed the refund policy
 * (REFUND_LIVE), exactly like TrustRow.
 *
 * Hook-free and server-compatible: the caller passes `region`. Help goes to
 * WhatsApp when a number is configured, else to /contact; it never invents a
 * channel.
 */
export default function PayNote({ region = 'IN', tone = 'velvet', align = 'center', oneTime = false, topic = 'upgrading my BirthdayGen card', className }) {
    const t = TONES[tone] || TONES.velvet;
    const help = supportWhatsAppUrl(`Hi! I have a question about ${topic}.`);
    const method = region === 'INTL' ? 'Cards accepted' : 'UPI in seconds';
    const linkClass = cn(LINK_BASE, t.link);

    return (
        <p className={cn('mt-2.5 text-sm leading-snug', align === 'left' ? 'text-left' : 'text-center', t.text, className)}>
            <span className="inline-flex items-center gap-1.5 align-middle">
                <Lock size={13} strokeWidth={1.75} aria-hidden="true" className={t.icon} />
                <span>{TRUST.secured} · {method}</span>
            </span>
            <span aria-hidden="true"> · </span>
            {help ? (
                <a href={help} target="_blank" rel="noopener noreferrer" className={linkClass}>
                    Help on WhatsApp
                </a>
            ) : (
                <Link href="/contact" className={linkClass}>
                    Need help?
                </Link>
            )}
            {oneTime ? <span className="mt-1 block">{TRUST.oneTime}</span> : null}
            {REFUND_LIVE ? <span className="mt-1 block">{REFUND_POLICY.line}</span> : null}
        </p>
    );
}

export { PayNote };
