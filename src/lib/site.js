/**
 * The site's own address and name: the one place the host is spelled.
 *
 * NEXT_PUBLIC_SITE_URL wins everywhere, so a domain move is an env change plus
 * this fallback. Pure (no `@/` imports): scripts and specs can import it.
 */
export const DEFAULT_SITE_URL = 'https://birthday.nirbhay.online';
export const SITE_NAME = 'BirthdayGen';

function clean(value) {
    return String(value || '').trim().replace(/\/+$/, '');
}

export const SITE_URL = clean(process.env.NEXT_PUBLIC_SITE_URL) || DEFAULT_SITE_URL;

/** Absolute URL for a site path ('/wishes/mom' or 'wishes/mom'); absolute input is returned as is. */
export function absoluteUrl(path = '/') {
    const p = String(path || '/');
    if (/^https?:\/\//i.test(p)) return p;
    return `${SITE_URL}${p.startsWith('/') ? p : `/${p}`}`;
}
