/**
 * "Save image": the sky as a 1080 x 1350 PNG, drawn by the same code as the
 * card (drawSky.js), so nothing external is loaded and the canvas is never
 * tainted. No logo and no watermark: it is their picture.
 */

import { drawBase, drawName, layoutSky, NIGHT_INK, placeName, SKY_FONT } from './drawSky';
import { firstWord, latinLetters, nameTiming } from './nameStars';

const WIDTH = 1080;
const HEIGHT = 1350;
const SKY_SIZE = 860;
const SKY_TOP = 222;

function wrapLines(ctx, text, maxWidth, maxLines) {
    const words = String(text).split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(next).width > maxWidth) {
            lines.push(line);
            line = word;
        } else {
            line = next;
        }
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
        lines.length = maxLines;
        lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[\s.,;:]+$/, '')}…`;
    }
    return lines;
}

/**
 * Paint the poster on `canvas` (resized to 1080 x 1350).
 * @param {HTMLCanvasElement} canvas
 * @param {{ sky: object, catalogue: object, layout: object | null,
 *           text: { title: string, subtitle: string, lines: string[] } }} scene
 */
export function drawPoster(canvas, { sky, catalogue, layout, text }) {
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    bg.addColorStop(0, '#0d1234');
    bg.addColorStop(0.5, '#080a1c');
    bg.addColorStop(1, NIGHT_INK);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#EDE9F7';
    ctx.font = `700 60px ${SKY_FONT}`;
    const title = wrapLines(ctx, text.title, WIDTH - 140, 2);
    title.forEach((line, i) => ctx.fillText(line, WIDTH / 2, 100 + i * 66));
    if (text.subtitle) {
        ctx.fillStyle = '#B8B2D4';
        ctx.font = `400 34px ${SKY_FONT}`;
        ctx.fillText(text.subtitle, WIDTH / 2, 100 + (title.length - 1) * 66 + 52);
    }

    ctx.save();
    ctx.translate((WIDTH - SKY_SIZE) / 2, SKY_TOP);
    const geo = layoutSky(sky, catalogue, SKY_SIZE);
    const name = layout ? placeName(geo, layout, nameTiming(layout.stars.length)) : null;
    drawBase(ctx, geo);
    if (name) drawName(ctx, geo, name, Infinity);
    ctx.restore();

    ctx.fillStyle = '#D9D4EE';
    ctx.font = `400 33px ${SKY_FONT}`;
    ctx.textAlign = 'center';
    let y = SKY_TOP + SKY_SIZE + 62;
    for (const fact of text.lines) {
        for (const line of wrapLines(ctx, fact, WIDTH - 160, 2)) {
            if (y > HEIGHT - 28) return;
            ctx.fillText(line, WIDTH / 2, y);
            y += 42;
        }
    }
}

/** The poster as a PNG Blob. Browser only. */
export function posterBlob(scene) {
    const canvas = document.createElement('canvas');
    drawPoster(canvas, scene);
    return new Promise((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not make the image'))), 'image/png');
    });
}

/** 'sky-aarav.png'; a name with no Latin letter becomes 'sky-birthday.png'. */
export function posterFileName(name) {
    const slug = latinLetters(firstWord(name)).toLowerCase().slice(0, 24);
    return `sky-${slug || 'birthday'}.png`;
}

/**
 * Hand the image over. On a phone that can share files it opens the share
 * sheet (WhatsApp, Photos, ...); everywhere else it downloads.
 * → 'shared' | 'downloaded' | 'cancelled'
 */
export async function saveImage(blob, filename, { title = '' } = {}) {
    const file = new File([blob], filename, { type: 'image/png' });
    const phone = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (phone && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({ files: [file], title });
            return 'shared';
        } catch (error) {
            if (error && error.name === 'AbortError') return 'cancelled';
        }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return 'downloaded';
}
