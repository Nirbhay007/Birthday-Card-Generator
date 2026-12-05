'use client';

import { useRef, useState } from 'react';
import { Share2 } from 'lucide-react';
import { track } from '@/lib/track';

const SIZE = 1080;
const PAPER = '#FAF9F7';
const INK = '#1C1917';
const MUTED = '#57534E';
const BRAND = '#C5401A';

function families() {
    const root = getComputedStyle(document.documentElement);
    const pick = (name) => root.getPropertyValue(name).trim();
    const display = pick('--font-bricolage');
    const body = pick('--font-geist');
    return {
        display: `${display ? `${display}, ` : ''}system-ui, sans-serif`,
        body: `${body ? `${body}, ` : ''}system-ui, sans-serif`,
    };
}

/** Greedy word wrap by measured width. */
function wrapLines(ctx, text, maxWidth) {
    const lines = [];
    let line = '';
    for (const word of String(text).split(/\s+/)) {
        const test = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(test).width > maxWidth) {
            lines.push(line);
            line = word;
        } else {
            line = test;
        }
    }
    if (line) lines.push(line);
    return lines;
}

/** Paints the result as a square card (the same paper and ink as the site) and returns a PNG blob. */
async function paint({ kicker, headline, rows }) {
    const fam = families();
    try {
        // A short wait so the headline face is ready; the system face is the fallback.
        await Promise.race([
            document.fonts.load(`800 72px ${fam.display}`),
            new Promise((resolve) => setTimeout(resolve, 1200)),
        ]);
    } catch { }

    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');

    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.strokeStyle = 'rgba(28,25,23,0.14)';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, SIZE - 96, SIZE - 96);

    const left = 112;
    const width = SIZE - left * 2;
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = BRAND;
    ctx.font = `600 28px ${fam.body}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '4px';
    ctx.fillText(String(kicker).toUpperCase(), left, 176);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';

    ctx.fillStyle = BRAND;
    ctx.fillRect(left, 208, 88, 6);

    // Headline: the largest size (up to 96px) that fits in three lines.
    ctx.fillStyle = INK;
    let size = 96;
    let lines = [];
    for (; size >= 52; size -= 4) {
        ctx.font = `800 ${size}px ${fam.display}`;
        lines = wrapLines(ctx, headline, width);
        if (lines.length <= 3) break;
    }
    let y = 320;
    for (const line of lines.slice(0, 3)) {
        ctx.fillText(line, left, y);
        y += size * 1.08;
    }

    y = Math.max(y + 40, 560);
    for (const row of rows.slice(0, 3)) {
        ctx.fillStyle = MUTED;
        ctx.font = `500 30px ${fam.body}`;
        ctx.fillText(row.label, left, y);
        ctx.fillStyle = INK;
        ctx.font = `700 44px ${fam.display}`;
        const valueLines = wrapLines(ctx, row.value, width).slice(0, 2);
        valueLines.forEach((valueLine, i) => ctx.fillText(valueLine, left, y + 56 + i * 52));
        y += 56 + valueLines.length * 52 + 36;
    }

    ctx.fillStyle = INK;
    ctx.font = `800 34px ${fam.display}`;
    ctx.fillText('BirthdayGen', left, SIZE - 112);
    ctx.fillStyle = MUTED;
    ctx.font = `500 26px ${fam.body}`;
    ctx.fillText(window.location.host, left, SIZE - 74);

    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('blob'))), 'image/png');
    });
}

/**
 * ShareResultImage({ kind, kicker, headline, rows, filename, shareTitle, className })
 *
 * "Share as image": the result is drawn on a canvas on the device (a server
 * image would put dates in URLs), then handed to the phone's share sheet or,
 * where files cannot be shared, downloaded. Loaded only after a result exists
 * (next/dynamic from the tool), and the canvas code runs only on the tap.
 * Records tool_share with label `${kind}:image`; never the content.
 *   rows: [{ label, value }] up to 3
 */
export default function ShareResultImage({ kind, kicker, headline, rows, filename = 'birthdaygen-result.png', shareTitle, className }) {
    const [state, setState] = useState('idle');
    const busy = useRef(false);

    const onClick = async () => {
        if (busy.current) return;
        busy.current = true;
        setState('working');
        track('tool_share', { label: `${kind}:image` });
        try {
            const blob = await paint({ kicker, headline, rows });
            const file = new File([blob], filename, { type: 'image/png' });
            if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
                try {
                    await navigator.share({ files: [file], title: shareTitle });
                    setState('idle');
                    return;
                } catch (error) {
                    // Closing the share sheet is not an error; any other failure falls back to a download.
                    if (error?.name === 'AbortError') {
                        setState('idle');
                        return;
                    }
                }
            }
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
            setState('saved');
        } catch {
            setState('error');
        } finally {
            busy.current = false;
        }
    };

    return (
        <div className={className}>
            <button
                type="button"
                onClick={onClick}
                disabled={state === 'working'}
                className="press inline-flex min-h-[48px] items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-5 text-[15px] font-semibold text-ink hover:bg-paper-2 disabled:opacity-60"
            >
                <Share2 size={18} strokeWidth={1.75} aria-hidden="true" />
                {state === 'working' ? 'Making the image' : 'Share as image'}
            </button>
            <p className="mt-2 min-h-[20px] text-sm text-muted" role="status">
                {state === 'saved' ? 'Saved as an image on this device.' : state === 'error' ? 'This browser could not make the image.' : ''}
            </p>
        </div>
    );
}

export { ShareResultImage };
