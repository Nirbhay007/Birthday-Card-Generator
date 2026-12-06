'use client';

/**
 * Gets a Cloudflare Turnstile token in the background (an invisible check that
 * only shows a prompt when Cloudflare is unsure). Resolves '' when no site key
 * is set or the widget cannot load: the server decides whether that is enough.
 */

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let scriptPromise = null;

function loadScript() {
    if (typeof window === 'undefined') return Promise.resolve(false);
    if (window.turnstile) return Promise.resolve(true);
    if (!scriptPromise) {
        scriptPromise = new Promise((resolve) => {
            const el = document.createElement('script');
            el.src = SCRIPT;
            el.async = true;
            el.onload = () => resolve(true);
            el.onerror = () => {
                scriptPromise = null;
                resolve(false);
            };
            document.head.appendChild(el);
        });
    }
    return scriptPromise;
}

export async function getTurnstileToken() {
    if (!SITE_KEY) return '';
    if (!(await loadScript()) || !window.turnstile) return '';
    return new Promise((resolve) => {
        const host = document.createElement('div');
        host.style.cssText = 'position:fixed;inset:auto 12px 12px auto;z-index:2147483000';
        document.body.appendChild(host);
        let widgetId = null;
        const done = (token) => {
            try {
                if (widgetId !== null) window.turnstile.remove(widgetId);
            } catch { }
            host.remove();
            resolve(token || '');
        };
        const timer = window.setTimeout(() => done(''), 20000);
        try {
            widgetId = window.turnstile.render(host, {
                sitekey: SITE_KEY,
                appearance: 'interaction-only',
                callback: (token) => { window.clearTimeout(timer); done(token); },
                'error-callback': () => { window.clearTimeout(timer); done(''); },
            });
        } catch {
            window.clearTimeout(timer);
            done('');
        }
    });
}
