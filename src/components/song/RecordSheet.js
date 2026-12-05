'use client';

import { useId } from 'react';
import Link from 'next/link';
import { Check, LoaderCircle } from 'lucide-react';
import SongSheet from './SongSheet';
import { fmt } from '@/lib/songs/copy';
import { REFUND_LIVE, SONG } from '@/lib/pricing';
import './song.css';

/**
 * RecordSheet({ copy, open, onClose, name, minor, priceLabel, region, onRegion, checkout,
 *               consent, onConsent, consentError, email, onEmail, onPay, notice })
 *
 * The pay step, a sheet over the lyric sheet: what the price includes, the
 * consent line (guardian wording when the birthday person is under 18), an
 * optional email for the "your song is ready" note, and the Record button.
 *   priceLabel  the price in the buyer's region, from pricing.js ('₹199')
 *   region      'IN' | 'INTL' and onRegion(next): the small "Show USD" switch
 *   checkout    useSongCheckout() → state, error, notice, paymentId, emailError, locked, busy
 *   consent / onConsent(boolean), consentError: the tick box and its refusal
 *   email / onEmail(string)
 *   onPay       the Record button (Studio saves the consent first, then checkout.start())
 *   notice      an API refusal from the step before checkout (consent save), or ''
 * The sheet cannot be dismissed while a payment is open. The refund line is
 * shown only while REFUND_LIVE; before that, a plain "message us".
 */
export default function RecordSheet({
    copy,
    open,
    onClose,
    name,
    minor,
    priceLabel,
    region,
    onRegion,
    checkout,
    consent,
    onConsent,
    consentError = false,
    email,
    onEmail,
    onPay,
    notice = '',
}) {
    const c = copy.record;
    const titleId = useId();
    const emailId = useId();
    const { state } = checkout;
    const failedCode = checkout.error?.code;
    const failedText = state === 'failed' && checkout.error
        ? (failedCode && copy.errors[failedCode]) || fmt(c.failed, { reason: `${checkout.error.reason}.` })
        : '';

    let label = fmt(c.pay, { price: priceLabel });
    if (state === 'creating') label = c.working;
    else if (state === 'checkout') label = checkout.returnWait ? c.returnWait : c.waiting;
    else if (state === 'verifying' || state === 'pending' || state === 'stuck' || state === 'success') label = c.confirming;

    let message = '';
    if (state === 'pending') message = c.pendingCopy;
    else if (state === 'stuck') message = checkout.paymentId ? fmt(c.stuck, { id: checkout.paymentId }) : c.stuckNoId;
    else if (failedText) message = failedText;
    else if (checkout.notice === 'dismissed') message = c.dismissed;
    else if (notice) message = notice;

    return (
        <SongSheet
            open={open}
            onClose={onClose}
            labelledBy={titleId}
            dismissible={!checkout.locked}
            closeLabel={copy.close}
            footer={(
                <div className="sg-pay">
                    <button
                        type="button"
                        className="sg-btn sg-btn-pay sg-btn-block"
                        disabled={checkout.locked}
                        aria-busy={checkout.locked || undefined}
                        onClick={onPay}
                        data-song-pay=""
                    >
                        {checkout.locked ? <LoaderCircle size={18} strokeWidth={2} aria-hidden="true" className="sg-spin" /> : null}
                        {label}
                    </button>
                    <p className="sg-pay-note">{c.payNote}</p>
                </div>
            )}
        >
            <h2 id={titleId} className="sg-sheet-title">{name ? fmt(c.title, { name }) : c.titlePlain}</h2>

            <ul className="sg-includes">
                {c.includes.map((line) => (
                    <li key={line}>
                        <Check size={16} strokeWidth={2} aria-hidden="true" />
                        <span>{fmt(line, { name: name || '…' })}</span>
                    </li>
                ))}
            </ul>

            <p className="sg-price" data-song-price="">
                <span className="sg-price-amount">{priceLabel}</span>
                <button type="button" className="sg-linkbtn" onClick={() => onRegion(region === 'INTL' ? 'IN' : 'INTL')}>
                    {region === 'INTL' ? c.regionIn : c.regionIntl}
                </button>
            </p>

            <label className="sg-check" data-invalid={consentError ? 'true' : undefined}>
                <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => onConsent(e.target.checked)}
                    aria-labelledby={`${titleId}-consent-text`}
                    aria-describedby={consentError ? `${titleId}-consent` : undefined}
                    aria-invalid={consentError ? 'true' : undefined}
                    data-song-consent=""
                />
                <span id={`${titleId}-consent-text`}>{minor ? c.consentMinor : c.consent}</span>
            </label>
            {consentError ? <p id={`${titleId}-consent`} className="sg-error" role="alert">{c.consentMissing}</p> : null}

            <div className="sg-field">
                <label htmlFor={emailId} className="sg-label">{c.emailLabel}</label>
                <input
                    id={emailId}
                    className="sg-input"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                        onEmail(e.target.value);
                        checkout.clearEmailError();
                    }}
                    aria-invalid={checkout.emailError ? 'true' : undefined}
                    aria-describedby={`${emailId}-hint`}
                />
                <p id={`${emailId}-hint`} className="sg-hint">{checkout.emailError ? <span className="sg-error-text">{c.emailInvalid}</span> : c.emailHint}</p>
            </div>

            <div aria-live="polite">
                {message ? (
                    <p className={`sg-banner${state === 'failed' || state === 'stuck' || notice ? ' sg-banner-warn' : ''}`} role={state === 'failed' || notice ? 'alert' : 'status'}>
                        {message}
                    </p>
                ) : null}
                {state === 'stuck' ? <Link href="/contact" className="sg-linkbtn">{c.contactSupport}</Link> : null}
            </div>

            <p className="sg-fine">{REFUND_LIVE ? SONG.refundLine : c.refundFallback}</p>
            <p className="sg-fine">{c.ai}</p>
        </SongSheet>
    );
}

export { RecordSheet };
