'use client';

import { useEffect } from 'react';

/**
 * Sets <html lang> while a Hindi or Hinglish page is on screen. The server
 * renders the root layout with lang="en" and LangShell's inline script fixes it
 * before first paint on a hard load; this covers client-side navigation and
 * puts "en" back when the visitor leaves the language section.
 */
export default function HtmlLang({ lang }) {
    useEffect(() => {
        const root = document.documentElement;
        root.lang = lang;
        return () => {
            root.lang = 'en';
        };
    }, [lang]);
    return null;
}
