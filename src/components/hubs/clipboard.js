/**
 * Copy text to the clipboard. Resolves true when it worked.
 *
 * Browser-only (called from click handlers). Falls back to a hidden textarea
 * for WebViews without the async clipboard API (older WhatsApp and Instagram
 * in-app browsers).
 */
export async function copyText(text) {
    try {
        if (navigator?.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch { }
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
    } catch {
        return false;
    }
}
