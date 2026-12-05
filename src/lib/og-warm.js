import { after } from 'next/server';
import prisma from '@/lib/prisma';
import { uploadFileToR2 } from '@/lib/r2';
import { buildOgPath, normalizeOgInput, ogStorageKey } from '@/lib/og';
import { getEntitlements, resolveActiveTheme } from '@/lib/entitlements';

/**
 * Pre-render a card's social preview and store it in R2.
 *
 * /api/og then redirects to the stored PNG, so unfurls from any region are
 * served by Cloudflare's CDN instead of booting Satori + resvg on a cold edge
 * isolate. Measured cost of a cold render was ~1.2s of CPU, which made it the
 * single largest line item in the project's Fluid Active CPU usage.
 *
 * Runs after the response has been sent. Every failure is swallowed on
 * purpose: if the image is not stored, /api/og falls back to the generic
 * default preview exactly as it did before this optimisation existed.
 *
 * The fetch must never follow a redirect. /api/og answers ordinary callers
 * with a 302 (to the stored PNG, or to the default one), and following one
 * would upload that generic image under the card's own immutable key. The
 * `warm=1` + Bearer secret pair is what makes the route render instead.
 *
 * Kept out of `@/lib/og` because it pulls in the AWS SDK, and that module is
 * imported by the edge-runtime OG route.
 */
export function warmOgImage(request, page) {
    // Exactly the path the card page emits (src/app/b/[id]/page.js): the
    // look the card really opens in, plus the plan frame for paid cards.
    // Anything else warms a key no unfurl ever asks for.
    const ent = getEntitlements(page);
    const ogPath = buildOgPath({
        recipientName: page.recipientName,
        age: page.age,
        theme: resolveActiveTheme(page, ent),
        senderName: page.senderName,
        plan: ent.paid ? ent.plan : undefined,
        occasion: page.occasion,
    });

    after(async () => {
        try {
            const secret = (process.env.CRON_SECRET || '').trim();
            if (!secret) return;

            const origin = new URL(request.url).origin;
            const absoluteUrl = `${origin}${ogPath}`;
            const warmUrl = `${absoluteUrl}${absoluteUrl.includes('?') ? '&' : '?'}warm=1`;

            const response = await fetch(warmUrl, {
                redirect: 'manual',
                headers: { authorization: `Bearer ${secret}` },
            });
            if (response.status !== 200) return;
            if (!(response.headers.get('content-type') || '').startsWith('image/png')) return;

            const buffer = Buffer.from(await response.arrayBuffer());
            const key = ogStorageKey(normalizeOgInput(new URL(absoluteUrl).searchParams));
            await uploadFileToR2({ buffer, key, contentType: 'image/png' });
        } catch (error) {
            console.warn('OG pre-render skipped:', error?.message || error);
        }
    });
}

/**
 * After a plan change (upgrade grant), the card's preview gains the plan
 * frame and may switch look. Loads the card and warms its new image.
 * Never throws.
 */
export async function warmOgImageForPage(request, pageId) {
    if (!pageId) return;
    try {
        const page = await prisma.birthdayPage.findUnique({
            where: { id: String(pageId) },
            select: { recipientName: true, age: true, theme: true, senderName: true, plan: true, isVip: true, isVipPro: true, isGroup: true, occasion: true },
        });
        if (page) warmOgImage(request, page);
    } catch (error) {
        console.warn('OG pre-render skipped:', error?.message || error);
    }
}
