/**
 * Every provider failure is reduced to one of six codes so the runner never
 * has to know which vendor it was talking to.
 *
 *   rejected  the provider refused the content: never retry, never counted
 *   quota     out of credit / plan limit: pause sales, alert the owner
 *   auth      bad or missing key, plan without music: critical alert
 *   busy      rate limit or capacity: retry later
 *   timeout   no answer in time: retry
 *   failed    anything else; `retryable` says whether another attempt can help
 *
 * `message` is safe to log (no lyrics, no names); `detail` is the vendor's own
 * short status string when it gave one.
 */
export const PROVIDER_ERROR_CODES = ['rejected', 'quota', 'auth', 'busy', 'timeout', 'failed'];

const DEFAULT_RETRYABLE = { rejected: false, quota: false, auth: false, busy: true, timeout: true, failed: true };

export class SongProviderError extends Error {
    constructor(code, message, { retryable, status = null, detail = null, cause } = {}) {
        super(message, cause ? { cause } : undefined);
        this.name = 'SongProviderError';
        this.code = PROVIDER_ERROR_CODES.includes(code) ? code : 'failed';
        this.retryable = typeof retryable === 'boolean' ? retryable : DEFAULT_RETRYABLE[this.code];
        this.status = status;
        this.detail = detail;
    }
}

export function isSongProviderError(error) {
    return !!error && error.name === 'SongProviderError';
}
