import { SONG_FILE_RE, getSongFile } from '@/lib/songs/storage';

/**
 * GET /api/songs/audio/<ms>-<48 hex>.<mp3|wav|json>   (public)
 *
 * Serves a stored song file from our own origin: the track, or its timing
 * document (the lyrics with their times). Same origin means no CORS (WebAudio
 * and the status-video export can read it) and relative URLs (no host baked
 * into the card). Range requests work (200 / 206 / 416) so a phone can seek
 * without downloading the whole track. The name carries 192 random bits and is
 * the only credential; any other shape is a 404 before storage is touched.
 *
 * `?dl=1` sends it as an attachment (the owner's "save the MP3").
 * Songs that are switched off still play: this route has no flag.
 */

const BASE_HEADERS = {
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
};

function notFound() {
    return new Response('Not Found', { status: 404, headers: { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' } });
}

export async function GET(request, { params }) {
    const { file } = await params;
    if (typeof file !== 'string' || !SONG_FILE_RE.test(file)) return notFound();

    let result;
    try {
        result = await getSongFile(`songs/${file}`, { rangeHeader: request.headers.get('range') });
    } catch (error) {
        console.error('Song audio read error:', error?.message || error);
        return new Response('Unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' } });
    }
    if (!result) return notFound();
    if (result.status === 416) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${result.size}`, 'Cache-Control': 'no-store' } });
    }

    const headers = new Headers(BASE_HEADERS);
    headers.set('Content-Type', result.contentType);
    headers.set('Content-Length', String(result.end - result.start + 1));
    if (result.status === 206) headers.set('Content-Range', `bytes ${result.start}-${result.end}/${result.size}`);
    if (new URL(request.url).searchParams.get('dl') === '1') {
        const ext = file.slice(file.lastIndexOf('.') + 1);
        headers.set('Content-Disposition', `attachment; filename="birthday-song.${ext}"`);
    }
    return new Response(result.body, { status: result.status, headers });
}
