/**
 * In-app browser detection and the "open it in your browser" rescue.
 *
 * Most of our traffic arrives from a link tapped inside Instagram, Facebook,
 * Snapchat and similar apps, which open it in their own web view. Those web
 * views are the weak spot of a UPI checkout: they often cannot hand the buyer
 * to their UPI app, block Razorpay's pop-up, or lose the page when the buyer
 * comes back from the bank. The rescue is a polite hint with one tap to the
 * real browser. It NEVER blocks payment: the pay button works either way.
 *
 * Isomorphic and pure: the user agent is passed in (no window access here),
 * so it is testable in plain node.
 *
 *   detectInAppBrowser(ua) → { app, label, platform } | null
 *   chromeIntentUrl(href)  → an Android `intent://` link that opens Chrome (with a
 *                            fallback to the same page), or null
 *   hintCopy(info)         → { title, body, steps, browser }
 */

// Order matters: Messenger and Instagram also carry Facebook-ish tokens, so
// the specific apps come before the generic Facebook match.
const APPS = [
    { app: 'messenger', label: 'Messenger', test: /FB_IAB\/MESSENGER|MessengerForiOS|FBAN\/Messenger/i },
    { app: 'instagram', label: 'Instagram', test: /Instagram/i },
    { app: 'facebook', label: 'Facebook', test: /FBAN|FBAV|FB_IAB|FBIOS/i },
    { app: 'snapchat', label: 'Snapchat', test: /Snapchat/i },
    { app: 'linkedin', label: 'LinkedIn', test: /LinkedInApp/i },
    { app: 'twitter', label: 'X', test: /Twitter/i },
    { app: 'tiktok', label: 'TikTok', test: /musical_ly|BytedanceWebview|TikTok/i },
    { app: 'pinterest', label: 'Pinterest', test: /Pinterest/i },
    { app: 'line', label: 'LINE', test: /\bLine\//i },
    { app: 'wechat', label: 'WeChat', test: /MicroMessenger/i },
];

function platformOf(ua) {
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
    return 'other';
}

/**
 * → { app: 'instagram' | …  | 'webview', label: 'Instagram' | 'this app', platform: 'android' | 'ios' | 'other' } | null
 * null for a normal browser (Chrome, Safari, Firefox, Samsung Internet, desktop).
 */
export function detectInAppBrowser(userAgent) {
    const ua = typeof userAgent === 'string' ? userAgent : '';
    if (!ua) return null;
    const platform = platformOf(ua);
    for (const entry of APPS) {
        if (entry.test.test(ua)) return { app: entry.app, label: entry.label, platform };
    }
    // An unnamed app's own web view. Android marks it "; wv)" next to the
    // old "Version/x" token; iOS web views carry no "Safari/" token at all
    // (Chrome and Firefox on iOS do: CriOS / FxiOS plus Safari/).
    if (platform === 'android' && /; wv\)/.test(ua) && /Version\/\d/.test(ua)) {
        return { app: 'webview', label: 'this app', platform };
    }
    if (platform === 'ios' && /AppleWebKit/i.test(ua) && /Mobile\//.test(ua) && !/Safari\//.test(ua)) {
        return { app: 'webview', label: 'this app', platform };
    }
    return null;
}

/**
 * Android only: an intent link that opens `href` in Chrome. If Chrome is not
 * installed the same page loads where the buyer already is (S.browser_fallback_url),
 * so the tap can never strand anyone. iOS has no reliable equivalent: null.
 */
export function chromeIntentUrl(href) {
    let url;
    try {
        url = new URL(href);
    } catch {
        return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const scheme = url.protocol.slice(0, -1);
    const target = `${url.host}${url.pathname}${url.search}`;
    // The fragment is consumed by the intent syntax; drop it from the link.
    const fallback = encodeURIComponent(`${url.origin}${url.pathname}${url.search}`);
    return `intent://${target}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
}

/** What to tell the buyer. `steps` is the manual route when no one-tap link exists. */
export function hintCopy(info) {
    const platform = info?.platform || 'other';
    const label = info?.label || 'this app';
    const browser = platform === 'ios' ? 'Safari' : platform === 'android' ? 'Chrome' : 'your browser';
    let steps;
    if (info?.app === 'instagram') {
        steps = `Tap the ⋯ at the top right, then choose "Open in ${platform === 'ios' ? 'Safari' : 'browser'}".`;
    } else if (platform === 'ios') {
        steps = 'Tap the share or ⋯ icon, then choose "Open in Safari".';
    } else {
        steps = `Tap the ⋮ or ⋯ menu, then choose "Open in ${browser === 'Chrome' ? 'Chrome' : 'browser'}".`;
    }
    return {
        browser,
        title: `Pay in ${browser} for the smoothest checkout`,
        body: `You are viewing this inside ${label}. UPI and card pages sometimes do not open properly in here. Open it in ${browser} and pay there, or just try here.`,
        steps,
    };
}
