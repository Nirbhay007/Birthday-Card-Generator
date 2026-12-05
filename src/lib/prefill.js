/**
 * Marketing → generator hand-off.
 *
 * Names never go in URLs (no PII in URLs or GA page_location). Surfaces that
 * collect a name or a plan before the generator (hero input, theme try-on,
 * pricing, hubs, sticky CTA) write it here; CreateForm consumes it.
 *
 * Every storage call is wrapped: Safari private mode and locked-down WebViews
 * throw on sessionStorage access.
 */
import { prefersReducedMotion } from './reducedMotion';

export const PREFILL_KEY = 'bgen-prefill'; // sessionStorage JSON
export const PREFILL_EVENT = 'bgen:prefill'; // window CustomEvent, detail = merged prefill object
export const PLAN_INTENT_KEY = 'bgen-intent-plan'; // sessionStorage 'vip' | 'premiere' | 'group'
export const CREATE_STARTED_KEY = 'bgen-create-started'; // sessionStorage '1'

const INTENT_PLANS = ['vip', 'premiere', 'group'];
// 'reply': the recipient's "Make {sender} a surprise back" (ReplyCard).
const SOURCES = ['hero', 'tryon', 'pricing', 'showcase', 'remix', 'hub', 'sticky', 'reply'];
const TEXT_FIELDS = { recipientName: 80, senderName: 80, relationship: 40, theme: 32 };

function storage() {
    try {
        if (typeof window === 'undefined') return null;
        return window.sessionStorage;
    } catch {
        return null;
    }
}

function getItem(key) {
    try {
        return storage()?.getItem(key) ?? null;
    } catch {
        return null;
    }
}

function setItem(key, value) {
    try {
        storage()?.setItem(key, value);
        return true;
    } catch {
        return false;
    }
}

function removeItem(key) {
    try {
        storage()?.removeItem(key);
    } catch { }
}

/** Object | null. */
export function readPrefill() {
    const raw = getItem(PREFILL_KEY);
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

/**
 * Merge `partial` into the stored prefill, store it, dispatch PREFILL_EVENT
 * with the merged object and, when partial.plan is set, record the plan intent.
 * partial: { recipientName?, senderName?, relationship?, theme?, plan?, source? }
 * (senderName is applied by CreateForm only for source 'remix' | 'reply')
 * A null value clears that key. Returns the merged object.
 */
export function writePrefill(partial) {
    const merged = { ...(readPrefill() || {}) };
    if (partial && typeof partial === 'object') {
        for (const [key, max] of Object.entries(TEXT_FIELDS)) {
            if (!(key in partial)) continue;
            const v = partial[key];
            if (v === null) delete merged[key];
            else if (typeof v === 'string') merged[key] = v.slice(0, max);
        }
        if ('plan' in partial) {
            if (partial.plan === null) delete merged.plan;
            else if (INTENT_PLANS.includes(partial.plan)) merged.plan = partial.plan;
        }
        if ('source' in partial) {
            if (partial.source === null) delete merged.source;
            else if (SOURCES.includes(partial.source)) merged.source = partial.source;
        }
    }

    setItem(PREFILL_KEY, JSON.stringify(merged));
    // Record the intent BEFORE dispatching: listeners run synchronously and may
    // call getPlanIntent() from their PREFILL_EVENT handler.
    if (partial && INTENT_PLANS.includes(partial.plan)) setPlanIntent(partial.plan);
    try {
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent(PREFILL_EVENT, { detail: merged }));
        }
    } catch { }
    return merged;
}

/** Read and clear (CreateForm calls this after applying the values). */
export function consumePrefill() {
    const value = readPrefill();
    removeItem(PREFILL_KEY);
    return value;
}

/** 'vip' | 'premiere' | 'group'; anything else (including null) clears the intent. */
export function setPlanIntent(plan) {
    if (INTENT_PLANS.includes(plan)) setItem(PLAN_INTENT_KEY, plan);
    else removeItem(PLAN_INTENT_KEY);
}

/** 'vip' | 'premiere' | 'group' | null. */
export function getPlanIntent() {
    const v = getItem(PLAN_INTENT_KEY);
    return INTENT_PLANS.includes(v) ? v : null;
}

export function clearPlanIntent() {
    removeItem(PLAN_INTENT_KEY);
}

export function markCreateStarted() {
    setItem(CREATE_STARTED_KEY, '1');
}

export function hasCreateStarted() {
    return getItem(CREATE_STARTED_KEY) === '1';
}

/**
 * Scroll #create into view (smooth unless reduced motion), then focus
 * #focusId when given. The generator loads lazily, so the field is retried
 * for up to ~2s. Focus uses preventScroll so the smooth scroll is not cut.
 * Returns false when #create is not on the page.
 */
export function scrollToCreate({ focusId } = {}) {
    if (typeof document === 'undefined') return false;
    const target = document.getElementById('create');
    if (!target) return false;
    try {
        target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    } catch {
        target.scrollIntoView();
    }
    if (focusId) {
        let tries = 0;
        const tryFocus = () => {
            const field = document.getElementById(focusId);
            if (field && typeof field.focus === 'function') {
                try {
                    field.focus({ preventScroll: true });
                } catch {
                    field.focus();
                }
                return;
            }
            if (tries++ < 20) setTimeout(tryFocus, 100);
        };
        tryFocus();
    }
    return true;
}
