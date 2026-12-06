import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { secretsMatch } from '@/lib/secretCompare';

/**
 * Private growth dashboard (READ-ONLY — zero writes, zero schema changes).
 * Usage: GET /api/stats   with   Authorization: Bearer YOUR_STATS_TOKEN
 * (the deprecated ?token=YOUR_STATS_TOKEN form still works for one release,
 * but URLs end up in access logs, so prefer the header).
 * Set STATS_TOKEN in .env / Vercel env. Unset token = endpoint disabled (404).
 */
// The route is dynamic because it reads the request URL, so this revalidate
// hint does not cache it. The response header below does: stats are
// token-gated and per-URL, so a short private browser cache is safe and
// stops repeated dashboard loads from re-running the full query set.
export const revalidate = 300;

function providedToken(request) {
    const auth = request.headers.get('authorization') || '';
    const bearer = /^Bearer\s+(.+)$/i.exec(auth);
    if (bearer) return bearer[1].trim();
    return new URL(request.url).searchParams.get('token') || '';
}

export async function GET(request) {
    const expected = (process.env.STATS_TOKEN || '').trim();
    if (!secretsMatch(expected, providedToken(request))) {
        return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    }

    try {
        const since = new Date(Date.now() - 14 * 24 * 3600 * 1000);

        const [pages, photos, sums, reminders, trackedShares, perDay, byTheme, byRelationship, byMusic, bySource] = await Promise.all([
            prisma.birthdayPage.count(),
            prisma.photo.count(),
            prisma.birthdayPage.aggregate({
                _sum: { viewCount: true, loves: true, shares: true },
            }),
            prisma.birthdayPage.count({ where: { reminderEmail: { not: null } } }),
            // ShareEvent is the accurate source (one deduped row per real
            // share action). Null means it hasn't been migrated yet.
            prisma.shareEvent.count().catch((err) => {
                console.error('Share stats unavailable (pending migration?):', err?.message || err);
                return null;
            }),
            prisma.$queryRaw`
                SELECT DATE("createdAt")::text AS day, COUNT(*)::int AS pages,
                       COALESCE(SUM("viewCount"), 0)::int AS views
                FROM "BirthdayPage"
                WHERE "createdAt" >= ${since}
                GROUP BY DATE("createdAt")
                ORDER BY day ASC
            `,
            prisma.birthdayPage.groupBy({
                by: ['theme'],
                _count: { theme: true },
                orderBy: { _count: { theme: 'desc' } },
                take: 8,
            }),
            prisma.birthdayPage.groupBy({
                by: ['relationship'],
                _count: { relationship: true },
                orderBy: { _count: { relationship: 'desc' } },
                take: 8,
            }),
            prisma.birthdayPage.groupBy({
                by: ['music'],
                _count: { music: true },
                orderBy: { _count: { music: 'desc' } },
                take: 8,
            }),
            prisma.birthdayPage.groupBy({
                by: ['source'],
                _count: { source: true },
                orderBy: { _count: { source: 'desc' } },
                take: 12,
            }),
        ]);

        // BigInt-safe serialization (counts can exceed Number range in theory)
        const json = JSON.parse(JSON.stringify({ perDay }, (_, v) => (typeof v === 'bigint' ? Number(v) : v)));

        // Donation funnel (isolated try/catch: stats must keep working even if
        // the SupportEvent table hasn't been migrated yet — then support: null).
        let support = null;
        try {
            const [byEvent, payByAmount, supportByDayRaw] = await Promise.all([
                prisma.supportEvent.groupBy({
                    by: ['event'],
                    _count: { event: true },
                }),
                prisma.supportEvent.groupBy({
                    by: ['amount'],
                    _count: { amount: true },
                    where: { event: 'pay_click', amount: { not: null } },
                    orderBy: { _count: { amount: 'desc' } },
                    take: 10,
                }),
                prisma.$queryRaw`
                    SELECT DATE("createdAt")::text AS day, "event" AS event, COUNT(*)::int AS clicks
                    FROM "SupportEvent"
                    WHERE "createdAt" >= ${since}
                    GROUP BY DATE("createdAt"), "event"
                    ORDER BY day ASC
                `,
            ]);
            const supportJson = JSON.parse(JSON.stringify({ supportByDayRaw }, (_, v) => (typeof v === 'bigint' ? Number(v) : v)));
            const counts = Object.fromEntries(byEvent.map((r) => [r.event, r._count.event]));
            // Revenue truth lives in PremiumOrder (paid rows only). Isolated so
            // a missing table can never break the rest of stats.
            // byTier: [{ tier, currency, paidOrders, minor }] — paid orders per
            // product, so the Premiere / Group / VIP mix can be measured.
            let revenue = { paidOrders: 0, inrPaise: 0, usdCents: 0, byTier: [] };
            try {
                const paid = await prisma.premiumOrder.groupBy({
                    by: ['tier', 'currency'],
                    _count: { _all: true },
                    _sum: { amount: true },
                    where: { status: 'paid' },
                });
                for (const row of paid) {
                    const count = row._count._all || 0;
                    const minor = row._sum.amount || 0;
                    if (row.currency === 'INR') {
                        revenue.paidOrders += count;
                        revenue.inrPaise += minor;
                    } else if (row.currency === 'USD') {
                        revenue.paidOrders += count;
                        revenue.usdCents += minor;
                    }
                    // Rows written before the tier column default count as the universe.
                    const tier = row.tier || 'universe';
                    const hit = revenue.byTier.find((r) => r.tier === tier && r.currency === row.currency);
                    if (hit) {
                        hit.paidOrders += count;
                        hit.minor += minor;
                    } else {
                        revenue.byTier.push({ tier, currency: row.currency, paidOrders: count, minor });
                    }
                }
                const TIER_ORDER = ['card_vip', 'card_premiere', 'group_card', 'universe'];
                const rank = (tier) => (TIER_ORDER.includes(tier) ? TIER_ORDER.indexOf(tier) : TIER_ORDER.length);
                revenue.byTier.sort((a, b) => rank(a.tier) - rank(b.tier) || String(a.currency).localeCompare(String(b.currency)));
            } catch (revenueError) {
                console.error('Revenue stats unavailable:', revenueError?.message || revenueError);
            }
            support = {
                modalOpens: counts.modal_open || 0,
                payClicks: counts.pay_click || 0,
                upiCopies: counts.copy_upi || 0,
                // pay_click measures UPI *intent* — UPI provides no success callback.
                payClicksByAmount: payByAmount.map((r) => ({ amount: r.amount, clicks: r._count.amount })),
                last14Days: supportJson.supportByDayRaw,
                revenue,
            };
        } catch (supportError) {
            console.error('Support stats unavailable (pending migration?):', supportError?.message || supportError);
        }

        // Their song: spend, caps, outcomes and the funnel. Isolated like the
        // support block, so stats keep working before the songs migration.
        let songs = null;
        try {
            const [usage, takes, sold, funnel, spend] = await Promise.all([
                prisma.songUsage.findMany({ orderBy: { day: 'desc' }, take: 14 }),
                prisma.songTake.groupBy({ by: ['status'], _count: { _all: true }, where: { createdAt: { gte: since } } }),
                prisma.song.count({ where: { status: { in: ['paid', 'published'] }, createdAt: { gte: since } } }),
                prisma.supportEvent.groupBy({ by: ['event'], _count: { event: true }, where: { event: { startsWith: 'song_' }, createdAt: { gte: since } } }),
                prisma.songTake.aggregate({ _sum: { costMicros: true }, where: { createdAt: { gte: since } } }),
            ]);
            songs = {
                last14Days: usage.map((u) => ({
                    day: u.day,
                    drafts: u.drafts,
                    orders: u.orders,
                    musicMinutes: +(u.musicMs / 60000).toFixed(1),
                    lyricsUsd: +(u.llmMicros / 1e6).toFixed(3),
                })),
                takesByStatus: Object.fromEntries(takes.map((t) => [t.status, t._count._all])),
                songsSold: sold,
                musicSpendUsd: +((spend._sum.costMicros || 0) / 1e6).toFixed(2),
                funnel: Object.fromEntries(funnel.map((f) => [f.event, f._count.event])),
            };
        } catch (songsError) {
            console.error('Song stats unavailable (pending migration?):', songsError?.message || songsError);
        }

        return NextResponse.json(
            {
                success: true,
                generatedAt: new Date().toISOString(),
                totals: {
                    pages,
                    photos,
                    avgPhotosPerPage: pages ? +(photos / pages).toFixed(2) : 0,
                    views: sums._sum.viewCount || 0,
                    loves: sums._sum.loves || 0,
                    // Event-truth shares (deduped). Falls back to the legacy
                    // counter only when ShareEvent hasn't been migrated.
                    shares: trackedShares ?? (sums._sum.shares || 0),
                    legacyShareClicks: sums._sum.shares || 0,
                    reminderOptIns: reminders,
                    reminderRate: pages ? +((reminders / pages) * 100).toFixed(1) : 0,
                },
                last14Days: json.perDay,
                topThemes: byTheme.map((t) => ({ theme: t.theme, pages: t._count.theme })),
                topRelationships: byRelationship
                    .filter((r) => r.relationship)
                    .map((r) => ({ relationship: r.relationship, pages: r._count.relationship })),
                topMusic: byMusic
                    .filter((m) => m.music)
                    .map((m) => ({ music: m.music, pages: m._count.music })),
                creationsBySource: bySource
                    .filter((s) => s.source)
                    .map((s) => ({ source: s.source, pages: s._count.source })),
                support,
                songs,
            },
            {
                headers: {
                    'Cache-Control': 'private, max-age=60, stale-while-revalidate=60',
                },
            }
        );
    } catch (error) {
        console.error('Stats error:', error?.message || error);
        return NextResponse.json({ success: false, error: 'Stats unavailable' }, { status: 500 });
    }
}
