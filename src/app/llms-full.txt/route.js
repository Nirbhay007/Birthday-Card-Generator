import { buildLlmsFullTxt } from '@/lib/llmsText';

// Built once at build time from pricing.js and the content registries.
export const dynamic = 'force-static';

export function GET() {
    return new Response(buildLlmsFullTxt(), {
        headers: {
            'content-type': 'text/plain; charset=utf-8',
            'cache-control': 'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800',
        },
    });
}
