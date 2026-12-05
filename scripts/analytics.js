#!/usr/bin/env node

/**
 * Birthday Generator Analytics CLI
 * 
 * Provides end-to-end operational insights:
 *  - Daily card creation and engagement trends (Today vs. Past N days)
 *  - Media and photo attach rates + storage provider health (R2 vs Blob)
 *  - Premium purchase intent vs paid conversion funnel + revenue
 *  - Support/tip funnel interactions
 *  - Today's hourly pulse and traffic sources
 *  - Monetization: paid orders by tier × currency, and the plan-ladder
 *    funnels (pricing room, post-create plan picker, photo cap, /premium
 *    paywall, Premiere engagement, recipient reply vs remix)
 *  - Birthday Pass: pass_view → pass_click → checkout → pass_success, passes
 *    paid and cards switched on with them, and how often the in-app browser
 *    rescue hint was shown and used
 *
 * Money units: PremiumOrder.amount and every SupportEvent row that carries a
 * `currency` hold MINOR units (paise / cents). SupportEvent rows written
 * before the currency column existed held whole currency units (and the
 * donation event pay_click still does), so amounts are summed per currency
 * and rows without a currency are never added to them.
 *
 * Every windowed section covers the past N days (--days, default 8) in IST,
 * except the theme table, which is always the past 7 days.
 *
 * Usage:
 *   node scripts/analytics.js
 *   pnpm analytics
 *   node scripts/analytics.js --days 14
 *   node scripts/analytics.js --json        (JSON only on stdout)
 *
 * Database: POSTGRES_URL from the environment or ../.env. Without one (or
 * when it is unreachable) the CLI prints a clear message and exits 1.
 */

const fs = require('fs');
const path = require('path');

// 1. Auto-load .env if not already populated
const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8');
    content.split('\n').forEach((line) => {
        line = line.trim();
        if (!line || line.startsWith('#')) return;
        const eq = line.indexOf('=');
        if (eq > 0) {
            const key = line.slice(0, eq).trim();
            let val = line.slice(eq + 1).trim();
            if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
                val = val.slice(1, -1);
            }
            if (!process.env[key]) {
                process.env[key] = val;
            }
        }
    });
}

// Parse CLI flags
const args = process.argv.slice(2);
const daysArgIdx = args.indexOf('--days');
const parsedDays = daysArgIdx !== -1 && args[daysArgIdx + 1] ? parseInt(args[daysArgIdx + 1], 10) : 8;
// Clamp to a sane window; a bad value falls back to the default.
const DAYS = Number.isFinite(parsedDays) && parsedDays >= 0 ? Math.min(parsedDays, 3650) : 8;
const OUTPUT_JSON = args.includes('--json');

const DB_ENV_KEYS = ['POSTGRES_URL'];

function noDatabase(reason) {
    const lines = [
        '',
        'BirthdayGen analytics needs a database and could not use one.',
        `  Reason: ${reason}`,
        '  Set POSTGRES_URL (the same value the app uses) in the environment or in .env, e.g.',
        '    POSTGRES_URL="postgresql://user:pass@host:5432/db" node scripts/analytics.js',
        '  Nothing was read and nothing was written.',
        '',
    ];
    console.error(lines.join('\n'));
    process.exitCode = 1;
}

/** True for errors that mean "no usable database" rather than a bug in a query. */
function isConnectionError(err) {
    const name = String(err?.name || '');
    const code = String(err?.errorCode || err?.code || '');
    const msg = String(err?.message || '');
    return (
        name === 'PrismaClientInitializationError' ||
        ['P1000', 'P1001', 'P1002', 'P1003', 'P1010', 'P1011', 'P1012', 'P1013', 'P1017'].includes(code) ||
        /Environment variable not found|Can't reach database|Connection refused|ECONNREFUSED|ENOTFOUND|getaddrinfo/i.test(msg)
    );
}

/** Ordered funnel: count per step, % of the first step and % of the previous step. */
function funnel(counts, steps) {
    const first = counts[steps[0]] || 0;
    return steps.map((event, i) => {
        const count = counts[event] || 0;
        const prev = i === 0 ? null : counts[steps[i - 1]] || 0;
        return {
            step: event,
            count,
            pctOfFirst: i === 0 ? (first ? 100 : null) : first ? +((count / first) * 100).toFixed(1) : null,
            pctOfPrevious: i === 0 ? null : prev ? +((count / prev) * 100).toFixed(1) : null,
        };
    });
}

function pct(value) {
    return value === null || value === undefined ? '—' : `${value}%`;
}

const LOCAL_IPS = ['::1', '127.0.0.1', 'localhost'];

function formatIST(date) {
    if (!date) return 'N/A';
    const d = new Date(date);
    return new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' IST';
}

function formatCurrency(amountPaise, currency = 'INR') {
    if (currency === 'INR') {
        return `₹${(amountPaise / 100).toFixed(0)}`;
    }
    return `$${(amountPaise / 100).toFixed(2)}`;
}

async function run() {
    if (!DB_ENV_KEYS.some((key) => (process.env[key] || '').trim())) {
        noDatabase('POSTGRES_URL is not set.');
        return;
    }

    let PrismaClient;
    try {
        ({ PrismaClient } = require('@prisma/client'));
    } catch (err) {
        noDatabase(`the Prisma client is not generated (${String(err?.message || err).split('\n')[0]}). Run: npx prisma generate`);
        return;
    }
    const prisma = new PrismaClient();

    try {
        const now = new Date();
        const currentIST = formatIST(now);
        const todayLabel = new Intl.DateTimeFormat('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit',
            month: 'short',
        })
            .format(now)
            .toUpperCase();

        // 1. Daily Card Creation & Engagement Metrics
        const dailyCardStats = await prisma.$queryRaw`
            SELECT 
                TO_CHAR(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD (Dy)') AS date_ist,
                COUNT(*)::int AS cards_created,
                COUNT(DISTINCT "ipAddress")::int AS unique_creators,
                COALESCE(SUM("viewCount"), 0)::int AS views,
                COALESCE(SUM("loves"), 0)::int AS loves,
                COUNT(CASE WHEN "isVip" = true OR "isVipPro" = true THEN 1 END)::int AS vip_cards
            FROM "BirthdayPage"
            WHERE ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
              AND ("ipAddress" IS NULL OR "ipAddress" NOT IN ('::1', '127.0.0.1', 'localhost'))
            GROUP BY date_ist
            ORDER BY date_ist DESC
        `;

        // 1b. Share intents by EVENT day (not by the card's creation day).
        // Deduping happens when the row is written, so every row here is a
        // distinct share action on a distinct channel within a session.
        const dailyShareStats = await prisma.$queryRaw`
            SELECT
                TO_CHAR(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD (Dy)') AS date_ist,
                COUNT(*)::int AS shares,
                COUNT(CASE WHEN "source" = 'post_creation' THEN 1 END)::int AS creator_modal_shares,
                COUNT(DISTINCT "pageId")::int AS cards_shared
            FROM "ShareEvent"
            WHERE ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY date_ist
            ORDER BY date_ist DESC
        `;

        const shareMap = new Map();
        dailyShareStats.forEach((r) => shareMap.set(r.date_ist, r));

        // 2. Daily Photos Attached
        const dailyPhotoStats = await prisma.$queryRaw`
            SELECT 
                TO_CHAR((bp."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD (Dy)') AS date_ist,
                COUNT(DISTINCT bp.id)::int AS total_cards,
                COUNT(DISTINCT CASE WHEN p.id IS NOT NULL THEN bp.id END)::int AS cards_with_photos,
                COUNT(p.id)::int AS total_photos
            FROM "BirthdayPage" bp
            LEFT JOIN "Photo" p ON p."pageId" = bp.id
            WHERE (bp."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
              AND (bp."ipAddress" IS NULL OR bp."ipAddress" NOT IN ('::1', '127.0.0.1', 'localhost'))
            GROUP BY date_ist
            ORDER BY date_ist DESC
        `;

        const photoMap = new Map();
        dailyPhotoStats.forEach((r) => photoMap.set(r.date_ist, r));

        // 3. Premium Orders & Intent by Day
        const dailyPremiumOrders = await prisma.$queryRaw`
            SELECT 
                TO_CHAR(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD (Dy)') AS date_ist,
                COUNT(*)::int AS intent_orders,
                COUNT(CASE WHEN "status" = 'paid' THEN 1 END)::int AS paid_orders,
                COUNT(CASE WHEN "status" = 'failed' THEN 1 END)::int AS failed_orders,
                COUNT(CASE WHEN COALESCE("tier", 'universe') = 'universe' THEN 1 END)::int AS universe_intent,
                COUNT(CASE WHEN "tier" = 'card_vip' THEN 1 END)::int AS vip_intent,
                COUNT(CASE WHEN "tier" = 'card_premiere' THEN 1 END)::int AS premiere_intent,
                COUNT(CASE WHEN "tier" = 'group_card' THEN 1 END)::int AS group_intent,
                COUNT(CASE WHEN "tier" = 'pass' THEN 1 END)::int AS pass_intent,
                COALESCE(SUM(CASE WHEN "status" = 'paid' AND "currency" = 'INR' THEN "amount" ELSE 0 END), 0)::bigint AS inr_revenue_paise,
                COALESCE(SUM(CASE WHEN "status" = 'paid' AND "currency" = 'USD' THEN "amount" ELSE 0 END), 0)::bigint AS usd_revenue_cents
            FROM "PremiumOrder"
            WHERE ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY date_ist
            ORDER BY date_ist DESC
        `;

        const premiumMap = new Map();
        dailyPremiumOrders.forEach((r) => premiumMap.set(r.date_ist, r));

        // Combined Daily Table: every day with new cards, shares OR premium
        // activity (a day with an upgrade or a share but no new card still
        // belongs in the table).
        const cardMap = new Map();
        dailyCardStats.forEach((r) => cardMap.set(r.date_ist, r));
        const allDates = [...new Set([...cardMap.keys(), ...shareMap.keys(), ...premiumMap.keys()])].sort().reverse();
        const combinedDaily = allDates.map((date) => {
            const c = cardMap.get(date) || {
                date_ist: date,
                cards_created: 0,
                unique_creators: 0,
                views: 0,
                loves: 0,
                vip_cards: 0,
            };
            const p = photoMap.get(c.date_ist) || { cards_with_photos: 0, total_photos: 0 };
            const shares = shareMap.get(c.date_ist) || { shares: 0, creator_modal_shares: 0, cards_shared: 0 };
            const prem = premiumMap.get(c.date_ist) || {
                intent_orders: 0,
                paid_orders: 0,
                inr_revenue_paise: 0n,
                usd_revenue_cents: 0n,
            };

            const attachPct = c.cards_created > 0 ? ((p.cards_with_photos / c.cards_created) * 100).toFixed(0) + '%' : '0%';
            const convPct = prem.intent_orders > 0 ? ((prem.paid_orders / prem.intent_orders) * 100).toFixed(0) + '%' : '0%';
            const inrRevenue = `₹${(Number(prem.inr_revenue_paise) / 100).toFixed(0)}`;
            const usdRevenue = `$${(Number(prem.usd_revenue_cents || 0) / 100).toFixed(2)}`;
            const shareRate = c.cards_created > 0 ? ((shares.shares / c.cards_created) * 100).toFixed(0) + '%' : '0%';

            return {
                Date: c.date_ist,
                Cards: c.cards_created,
                Creators: c.unique_creators,
                'Photos Attach': `${p.cards_with_photos}/${c.cards_created} (${attachPct})`,
                Photos: p.total_photos,
                Views: c.views,
                Loves: c.loves,
                'Shares (events)': shares.shares,
                'Shares / New Card': shareRate,
                'Prem Intent': prem.intent_orders,
                'Intent V/P/G/U/Pass': `${prem.vip_intent || 0}/${prem.premiere_intent || 0}/${prem.group_intent || 0}/${prem.universe_intent || 0}/${prem.pass_intent || 0}`,
                'Prem Paid': `${prem.paid_orders} (${convPct})`,
                Revenue: inrRevenue,
                'Revenue USD': usdRevenue,
            };
        });

        // 1c. Share intents by channel + page location (past N days).
        // This is the honest "where did shares come from?" table: the
        // post-creation modal is the creator's first send; the card footer
        // (and creator notice copy) is every later share.
        const shareChannelStats = await prisma.$queryRaw`
            SELECT
                "channel",
                "source",
                COUNT(*)::int AS shares,
                COUNT(DISTINCT "pageId")::int AS cards,
                COUNT(CASE WHEN (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date THEN 1 END)::int AS today
            FROM "ShareEvent"
            WHERE ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY "channel", "source"
            ORDER BY shares DESC
        `;

        // Lifetime legacy counter, shown only for reconciliation. It includes
        // pre-fix repeat clicks and is deliberately excluded from the table.
        const legacyShareCounter = await prisma.birthdayPage.aggregate({
            _sum: { shares: true },
        });

        // 4. Today's Hourly Breakdown (IST)
        const todayHourly = await prisma.$queryRaw`
            SELECT 
                TO_CHAR(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'HH24:00') AS hour_ist,
                COUNT(*)::int AS cards_created,
                COALESCE(SUM("viewCount"), 0)::int AS views
            FROM "BirthdayPage"
            WHERE (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date
              AND ("ipAddress" IS NULL OR "ipAddress" NOT IN ('::1', '127.0.0.1', 'localhost'))
            GROUP BY hour_ist
            ORDER BY hour_ist ASC
        `;

        // 5. Today's Detailed Photo & Storage Health (IST midnight as UTC)
        const istMidnightUtc = new Date();
        istMidnightUtc.setUTCHours(18, 30, 0, 0); // 18:30 UTC previous day = 00:00 IST today
        if (now.getUTCHours() < 18 || (now.getUTCHours() === 18 && now.getUTCMinutes() < 30)) {
            istMidnightUtc.setUTCDate(istMidnightUtc.getUTCDate() - 1);
        }

        const todayCards = await prisma.birthdayPage.findMany({
            where: {
                createdAt: { gte: istMidnightUtc },
                ipAddress: { notIn: LOCAL_IPS },
            },
            include: { photos: true },
        });

        const allTodayUrls = todayCards.flatMap((c) => c.photos.map((ph) => ph.url));
        const r2Photos = allTodayUrls.filter((u) => u.includes('r2.dev') || u.includes('r2.cloudflarestorage')).length;
        const blobPhotos = allTodayUrls.filter((u) => u.includes('blob.vercel-storage') || u.includes('vercel-storage')).length;
        const otherPhotos = allTodayUrls.length - r2Photos - blobPhotos;

        // 6. Recent Premium Orders (Last 5 with details)
        const recentOrders = await prisma.premiumOrder.findMany({
            take: 6,
            orderBy: { createdAt: 'desc' },
            select: {
                id: true,
                createdAt: true,
                status: true,
                tier: true,
                amount: true,
                currency: true,
                buyerContact: true,
                snapshotUrl: true,
                paidAt: true,
                failureCode: true,
                failureReason: true,
                failureMethod: true,
                failedAt: true,
            },
        });

        // 7. Support Funnel Events (past N days, same window as --days)
        const supportEvents = await prisma.$queryRaw`
            SELECT 
                "event",
                COUNT(*)::int AS count,
                COUNT(CASE WHEN ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date THEN 1 END)::int AS today_count
            FROM "SupportEvent"
            WHERE ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY "event"
            ORDER BY count DESC
        `;

        // 7b. Creator funnel + recipient loop (same window).
        // Funnel events are written by CreateForm, BirthdayExperience and the
        // card-page CTA. Step-to-step rates make drop-off obvious.
        const eventCounts = Object.fromEntries(supportEvents.map((r) => [r.event, r.count]));
        const creatorFunnelEvents = ['create_start', 'create_step_1', 'create_step_2', 'create_step_3', 'create_submit', 'card_created'];
        const creatorFunnel = creatorFunnelEvents.map((event, i) => {
            const count = eventCounts[event] || 0;
            const prev = i === 0 ? null : eventCounts[creatorFunnelEvents[i - 1]] || 0;
            return {
                step: event,
                count,
                conversionFromPrevious: prev ? +((count / prev) * 100).toFixed(1) : null,
            };
        });
        const recipientLoop = {
            candleBlown: eventCounts.candle_blown || 0,
            createClicks: eventCounts.recipient_create_click || 0,
        };

        // 7c. Monetization (same window). Paid orders are bucketed by the day
        // they were paid; legacy rows without a tier were universe orders.
        const paidByTier = await prisma.$queryRaw`
            SELECT
                COALESCE("tier", 'universe') AS tier,
                "currency" AS currency,
                COUNT(*)::int AS paid_orders,
                COALESCE(SUM("amount"), 0)::bigint AS minor
            FROM "PremiumOrder"
            WHERE "status" = 'paid'
              AND ((COALESCE("paidAt", "createdAt") AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata') >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY 1, 2
            ORDER BY minor DESC, paid_orders DESC
        `;
        const tierIntent = await prisma.$queryRaw`
            SELECT
                COALESCE("tier", 'universe') AS tier,
                COUNT(*)::int AS orders,
                COUNT(CASE WHEN "status" = 'paid' THEN 1 END)::int AS paid,
                COUNT(CASE WHEN "status" = 'failed' THEN 1 END)::int AS failed
            FROM "PremiumOrder"
            WHERE ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY 1
            ORDER BY orders DESC
        `;
        // Plan-specific card events carry '/b/[id]#vip|#premiere|#group'.
        const planEvents = await prisma.$queryRaw`
            SELECT
                "event",
                NULLIF(split_part(COALESCE("path", ''), '#', 2), '') AS plan,
                COUNT(*)::int AS count
            FROM "SupportEvent"
            WHERE "event" IN ('plan_view', 'plan_select', 'upgrade_click', 'upgrade_success')
              AND ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY 1, 2
            ORDER BY 1, 2
        `;

        // Money on events: only rows with a currency are minor units (see the
        // header), so this never mixes them with older whole-unit amounts.
        const eventAmountRows = await prisma.$queryRaw`
            SELECT
                "event",
                "currency",
                COUNT(*)::int AS count,
                COALESCE(SUM("amount"), 0)::bigint AS minor
            FROM "SupportEvent"
            WHERE "currency" IS NOT NULL
              AND "amount" IS NOT NULL
              AND ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY 1, 2
            ORDER BY 1, 2
        `;
        // How checkouts ended. `label` is the decline code / failure reason;
        // upgrade_order_failed is the old catch-all kept for one release, so
        // it is listed but is not the sum of the specific outcomes.
        const checkoutOutcomeRows = await prisma.$queryRaw`
            SELECT
                "event",
                COALESCE("label", '') AS label,
                COUNT(*)::int AS count,
                COUNT(DISTINCT "sessionId")::int AS sessions
            FROM "SupportEvent"
            WHERE "event" IN ('checkout_open', 'checkout_dismiss', 'payment_failed', 'order_failed', 'grant_stuck', 'upgrade_order_failed')
              AND ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY 1, 2
            ORDER BY 1, count DESC
        `;
        // Distinct browser tabs per step (sessionId), so one person tapping
        // five times counts once. Older events have no sessionId.
        const sessionStepRows = await prisma.$queryRaw`
            SELECT "event", COUNT(DISTINCT "sessionId")::int AS sessions
            FROM "SupportEvent"
            WHERE "sessionId" IS NOT NULL
              AND "event" IN ('plan_view', 'plan_select', 'upgrade_click', 'checkout_start', 'checkout_open', 'checkout_dismiss', 'payment_failed', 'order_failed', 'grant_stuck', 'upgrade_success', 'premium_unlock', 'pass_view', 'pass_click', 'pass_success')
              AND ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY 1
        `;
        // Of the sessions that opened Razorpay, how many went on to an unlock.
        const checkoutSessionRows = await prisma.$queryRaw`
            WITH opened AS (
                SELECT "sessionId", MIN("createdAt") AS first_open
                FROM "SupportEvent"
                WHERE "event" = 'checkout_open'
                  AND "sessionId" IS NOT NULL
                  AND ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
                GROUP BY 1
            )
            SELECT
                COUNT(*)::int AS opened_sessions,
                COUNT(*) FILTER (WHERE EXISTS (
                    SELECT 1 FROM "SupportEvent" s
                    WHERE s."sessionId" = o."sessionId"
                      AND s."event" IN ('upgrade_success', 'premium_unlock', 'pass_success')
                      AND s."createdAt" >= o.first_open
                ))::int AS converted_sessions
            FROM opened o
        `;
        // Server-side premium_paid events (tier in label, card in cardId) next
        // to paid orders: a gap means a missed event, not a missed payment.
        const paidEventRows = await prisma.$queryRaw`
            SELECT
                COALESCE("label", 'unknown') AS tier,
                "currency",
                COUNT(*)::int AS events,
                COUNT(DISTINCT "cardId")::int AS cards,
                COALESCE(SUM("amount"), 0)::bigint AS minor
            FROM "SupportEvent"
            WHERE "event" = 'premium_paid'
              AND ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY 1, 2
            ORDER BY minor DESC, events DESC
        `;

        // Birthday Pass. The pass page's own checkout events carry path '/pass'
        // (its failure labels are decline codes, so the path marks them, not the
        // label); view events say where they were seen in `label`
        // (page | holder | sheet | sheet_use | activation); the in-app rescue
        // labels are '<app>' (hint shown) and '<app>:open|copy' (tapped).
        const passEventRows = await prisma.$queryRaw`
            SELECT
                "event",
                COALESCE("label", '') AS label,
                COUNT(*)::int AS count,
                COUNT(DISTINCT "sessionId")::int AS sessions
            FROM "SupportEvent"
            WHERE ("event" IN ('pass_view', 'pass_click', 'pass_success', 'inapp_hint_shown', 'inapp_open_browser_click')
                   OR ("path" = '/pass' AND "event" IN ('checkout_open', 'checkout_dismiss', 'payment_failed', 'order_failed', 'grant_stuck', 'checkout_return_wait')))
              AND ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
            GROUP BY 1, 2
            ORDER BY 1, count DESC
        `;
        // Cards a pass switched on (the table is authoritative; null if it is not migrated yet).
        const passRedeemRows = await prisma.$queryRaw`
            SELECT
                COUNT(*)::int AS redemptions,
                COUNT(DISTINCT "orderId")::int AS passes_used,
                COUNT(DISTINCT "pageId")::int AS cards
            FROM "PassRedemption"
            WHERE ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - (${DAYS}::text || ' days')::interval
        `.catch(() => null);

        const paidOrders = paidByTier.map((r) => ({
            tier: r.tier,
            currency: r.currency,
            paidOrders: r.paid_orders,
            minor: Number(r.minor),
            label: formatCurrency(Number(r.minor), r.currency),
        }));
        const revenueByCurrency = {};
        for (const r of paidOrders) revenueByCurrency[r.currency] = (revenueByCurrency[r.currency] || 0) + r.minor;
        const upgradeByPlan = {};
        for (const r of planEvents) {
            const plan = r.plan || 'unknown';
            upgradeByPlan[plan] = upgradeByPlan[plan] || { plan_view: 0, plan_select: 0, upgrade_click: 0, upgrade_success: 0 };
            upgradeByPlan[plan][r.event] = r.count;
        }
        const eventAmounts = eventAmountRows.map((r) => ({
            event: r.event,
            currency: r.currency,
            count: r.count,
            minor: Number(r.minor),
            label: formatCurrency(Number(r.minor), r.currency),
        }));
        const checkoutOutcomes = checkoutOutcomeRows.map((r) => ({
            event: r.event,
            reason: r.label || null,
            count: r.count,
            sessions: r.sessions,
        }));
        const sessionsByStep = Object.fromEntries(sessionStepRows.map((r) => [r.event, r.sessions]));
        const checkoutSessions = {
            opened: checkoutSessionRows[0]?.opened_sessions || 0,
            converted: checkoutSessionRows[0]?.converted_sessions || 0,
        };
        checkoutSessions.pctConverted = checkoutSessions.opened
            ? +((checkoutSessions.converted / checkoutSessions.opened) * 100).toFixed(1)
            : null;
        const paidEvents = paidEventRows.map((r) => ({
            tier: r.tier,
            currency: r.currency || null,
            events: r.events,
            cards: r.cards,
            // Rows from before the currency column carry no usable amount.
            minor: r.currency ? Number(r.minor) : null,
        }));
        // Paid orders vs premium_paid events, per tier. Events without a
        // currency (older rows) still count toward the tier.
        const eventsByTier = {};
        for (const r of paidEvents) eventsByTier[r.tier] = (eventsByTier[r.tier] || 0) + r.events;
        const ordersByTier = {};
        for (const r of paidOrders) ordersByTier[r.tier] = (ordersByTier[r.tier] || 0) + r.paidOrders;
        const paidReconciliation = [...new Set([...Object.keys(ordersByTier), ...Object.keys(eventsByTier)])].sort().map((tier) => ({
            tier,
            paidOrders: ordersByTier[tier] || 0,
            paidEvents: eventsByTier[tier] || 0,
        }));
        const passTotals = {};
        for (const r of passEventRows) passTotals[r.event] = (passTotals[r.event] || 0) + r.count;
        const pass = {
            funnel: funnel(passTotals, ['pass_view', 'pass_click', 'checkout_open', 'pass_success']),
            viewsBySurface: passEventRows.filter((r) => r.event === 'pass_view').map((r) => ({ surface: r.label || 'unknown', count: r.count, sessions: r.sessions })),
            checkoutOutcomes: passEventRows
                .filter((r) => ['checkout_dismiss', 'payment_failed', 'order_failed', 'grant_stuck', 'checkout_return_wait'].includes(r.event))
                .map((r) => ({ event: r.event, reason: r.label || null, count: r.count, sessions: r.sessions })),
            paid: paidOrders.filter((r) => r.tier === 'pass'),
            redeemed: passRedeemRows && passRedeemRows[0]
                ? { cards: passRedeemRows[0].redemptions, passesUsed: passRedeemRows[0].passes_used }
                : null,
            inAppRescue: passEventRows
                .filter((r) => r.event === 'inapp_hint_shown' || r.event === 'inapp_open_browser_click')
                .map((r) => ({ event: r.event, app: r.label || 'unknown', count: r.count, sessions: r.sessions })),
        };
        const engagementBase = eventCounts.reveal_gate_view || 0;
        const premiereEngagement = ['reveal_gate_view', 'voice_note_play', 'film_open', 'secret_gift_reveal'].map((event) => {
            const count = eventCounts[event] || 0;
            return {
                event,
                count,
                pctOfRevealGate: event === 'reveal_gate_view' || !engagementBase ? null : +((count / engagementBase) * 100).toFixed(1),
            };
        });
        const replies = eventCounts.recipient_reply_click || 0;
        const remixes = eventCounts.recipient_remix_click || 0;
        const monetization = {
            windowDays: DAYS,
            paidOrders,
            revenueByCurrency,
            tierIntent,
            funnels: {
                pricing: funnel(eventCounts, ['pricing_view', 'pricing_tier_click', 'card_created']),
                upgrade: funnel(eventCounts, ['plan_view', 'plan_select', 'upgrade_click', 'upgrade_success']),
                photoCap: funnel(eventCounts, ['photo_cap_hit', 'photo_cap_upsell_click']),
                paywall: funnel(eventCounts, ['paywall_view', 'paywall_cta_click', 'checkout_start', 'premium_unlock']),
            },
            upgradeByPlan,
            eventAmounts,
            checkoutOutcomes,
            sessionsByStep,
            checkoutSessions,
            paidEvents,
            paidReconciliation,
            pass,
            premiereEngagement,
            recipientCtas: {
                reply: replies,
                remix: remixes,
                replyShare: replies + remixes ? +((replies / (replies + remixes)) * 100).toFixed(1) : null,
            },
        };

        // 8. Top Themes Today & Past 7 Days
        const topThemes = await prisma.$queryRaw`
            SELECT 
                "theme",
                COUNT(*)::int AS past_week_cards,
                COUNT(CASE WHEN ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date THEN 1 END)::int AS today_cards
            FROM "BirthdayPage"
            WHERE ("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata' >= (NOW() AT TIME ZONE 'Asia/Kolkata')::date - INTERVAL '7 days'
              AND ("ipAddress" IS NULL OR "ipAddress" NOT IN ('::1', '127.0.0.1', 'localhost'))
            GROUP BY "theme"
            ORDER BY past_week_cards DESC
        `;

        if (OUTPUT_JSON) {
            console.log(
                JSON.stringify(
                    {
                        generatedAt: currentIST,
                        daily: combinedDaily,
                        shareEvents: {
                            daily: dailyShareStats,
                            byChannel: shareChannelStats,
                        },
                        legacyShareCounter: legacyShareCounter._sum.shares || 0,
                        todayHourly,
                        storage: { total: allTodayUrls.length, r2: r2Photos, blob: blobPhotos, other: otherPhotos },
                        recentOrders,
                        supportEvents,
                        creatorFunnel,
                        recipientLoop,
                        topThemes,
                        monetization,
                    },
                    null,
                    2
                )
            );
            return;
        }

        // ================= PRETTY CLI OUTPUT =================
        console.log('\n========================================================================================');
        console.log(`🎂 BIRTHDAY GENERATOR — OPERATIONAL & REVENUE ANALYTICS`);
        console.log(`📅 Current IST: ${currentIST} | Range: Past ${DAYS} Days`);
        console.log('========================================================================================\n');

        console.log('📊 1. DAILY CREATION, ENGAGEMENT & MONETIZATION FUNNEL (IST)');
        console.table(combinedDaily);
        console.log('   ↳ Shares = deduplicated share intents recorded at event time.');
        console.log('     Not lifetime clicks on cards that happened to be created that day.\n');

        console.log(`🔗 2. SHARE INTENTS BY CHANNEL & SOURCE (PAST ${DAYS} DAYS)`);
        if (shareChannelStats.length > 0) {
            console.table(
                shareChannelStats.map((r) => ({
                    Channel: r.channel,
                    Source: r.source,
                    Shares: r.shares,
                    Cards: r.cards,
                    Today: r.today,
                }))
            );
        } else {
            console.log('No share events recorded yet.\n');
        }
        console.log(
            `   ↳ Legacy BirthdayPage.shares counter: ${legacyShareCounter._sum.shares || 0} clicks (all time).`
        );
        console.log('     Includes pre-fix repeat clicks, so it is not used in the tables above.\n');

        console.log(`⚡ 3. TODAY'S HOURLY ACTIVITY (${todayLabel} IST)`);
        if (todayHourly.length > 0) {
            console.table(todayHourly);
        } else {
            console.log('No cards recorded yet today.\n');
        }

        console.log('🖼️ 4. MEDIA & STORAGE HEALTH (TODAY)');
        const todayTotalCards = todayCards.length;
        const todayCardsWithPhotos = todayCards.filter((c) => c.photos.length > 0).length;
        const todayPhotoCount = allTodayUrls.length;
        console.log(` • Cards Created Today:  ${todayTotalCards}`);
        console.log(
            ` • Photo Attach Rate:    ${todayCardsWithPhotos}/${todayTotalCards} (${todayTotalCards ? ((todayCardsWithPhotos / todayTotalCards) * 100).toFixed(1) : 0}%)`
        );
        console.log(` • Total Photos Uploaded: ${todayPhotoCount}`);
        console.log(` • Storage Target:       Cloudflare R2 = ${r2Photos} | Vercel Blob = ${blobPhotos} | Other = ${otherPhotos}`);
        console.log(` • Storage Status:       ${blobPhotos === 0 && otherPhotos === 0 ? '🟢 100% Direct R2 (Optimal)' : '🟡 Fallback Active'}\n`);

        console.log('💎 5. PREMIUM INTENT & RECENT CHECKOUTS');
        const formattedOrders = recentOrders.map((o) => {
            let targetName = 'N/A';
            if (o.snapshotUrl) {
                try {
                    const u = new URL(o.snapshotUrl);
                    targetName = u.searchParams.get('to') || 'Custom Cinema';
                } catch {
                    targetName = 'Cinema Link';
                }
            }
            return {
                Time: formatIST(o.createdAt),
                Status: o.status === 'paid' ? '✅ PAID' : o.status === 'created' ? '⏳ INTENT' : '❌ FAILED',
                Tier: o.tier || 'universe',
                Amount: formatCurrency(o.amount, o.currency),
                Buyer: o.buyerContact || 'Anonymous',
                Target: targetName,
                Why: o.status === 'failed'
                    ? ([o.failureCode, o.failureMethod, o.failureReason].filter(Boolean).join(' · ').slice(0, 64) || '—')
                    : '—',
            };
        });
        console.table(formattedOrders);

        console.log(`💖 6. SUPPORT & DONATION FUNNEL (PAST ${DAYS} DAYS)`);
        console.table(supportEvents);

        console.log(`🚀 7. CREATOR FUNNEL & RECIPIENT LOOP (PAST ${DAYS} DAYS)`);
        console.table(
            creatorFunnel.map((r) => ({
                Step: r.step,
                Count: r.count,
                'vs Previous': r.conversionFromPrevious === null ? '—' : `${r.conversionFromPrevious}%`,
            }))
        );
        console.log(
            `   ↳ Recipient loop: ${recipientLoop.candleBlown} candle blows · ${recipientLoop.createClicks} "create your own" clicks.\n`
        );

        console.log(`💰 8. MONETIZATION (PAST ${DAYS} DAYS)`);
        if (paidOrders.length > 0) {
            console.table(
                paidOrders.map((r) => ({ Tier: r.tier, Currency: r.currency, 'Paid orders': r.paidOrders, Revenue: r.label }))
            );
        } else {
            console.log('No paid orders in this window.\n');
        }
        if (tierIntent.length > 0) {
            console.table(
                tierIntent.map((r) => ({
                    Tier: r.tier,
                    Orders: r.orders,
                    Paid: r.paid,
                    Failed: r.failed,
                    'Paid %': pct(r.orders ? +((r.paid / r.orders) * 100).toFixed(1) : null),
                }))
            );
        }
        const funnelTitles = {
            pricing: 'Pricing room → card',
            upgrade: 'Plan picker → paid upgrade',
            photoCap: 'Photo cap upsell',
            paywall: '/premium paywall',
        };
        for (const [key, rows] of Object.entries(monetization.funnels)) {
            console.log(`   ${funnelTitles[key]}`);
            console.table(
                rows.map((r) => ({ Step: r.step, Count: r.count, 'vs First': pct(r.pctOfFirst), 'vs Previous': pct(r.pctOfPrevious) }))
            );
        }
        if (Object.keys(upgradeByPlan).length > 0) {
            console.log('   Upgrade steps by plan');
            console.table(upgradeByPlan);
        }
        if (eventAmounts.length > 0) {
            console.log('   Money on events (minor units summed per currency)');
            console.table(
                eventAmounts.map((r) => ({ Event: r.event, Currency: r.currency, Count: r.count, Amount: r.label }))
            );
        }
        if (checkoutOutcomes.length > 0) {
            console.log('   Checkout outcomes (why people did not pay)');
            console.table(
                checkoutOutcomes.map((r) => ({ Event: r.event, Reason: r.reason || '—', Count: r.count, Sessions: r.sessions }))
            );
        }
        if (Object.keys(sessionsByStep).length > 0) {
            console.log('   Distinct sessions per step');
            console.table(sessionsByStep);
            console.log(
                `   ↳ ${checkoutSessions.converted}/${checkoutSessions.opened} sessions that opened checkout went on to unlock (${pct(checkoutSessions.pctConverted)}).`
            );
        }
        if (paidReconciliation.length > 0) {
            console.log('   Paid orders vs premium_paid events');
            console.table(paidReconciliation.map((r) => ({ Tier: r.tier, 'Paid orders': r.paidOrders, 'Paid events': r.paidEvents })));
        }
        console.log('   Birthday Pass: pass_view → pass_click → checkout → pass_success');
        console.table(
            pass.funnel.map((r) => ({ Step: r.step, Count: r.count, 'vs First': pct(r.pctOfFirst), 'vs Previous': pct(r.pctOfPrevious) }))
        );
        if (pass.viewsBySurface.length > 0) {
            console.table(pass.viewsBySurface.map((r) => ({ 'Seen on': r.surface, Count: r.count, Sessions: r.sessions })));
        }
        if (pass.checkoutOutcomes.length > 0) {
            console.table(pass.checkoutOutcomes.map((r) => ({ Event: r.event, Reason: r.reason || '—', Count: r.count, Sessions: r.sessions })));
        }
        console.log(
            `   ↳ ${pass.paid.reduce((n, r) => n + r.paidOrders, 0)} passes paid${pass.paid.length ? ` (${pass.paid.map((r) => `${r.label}`).join(' + ')})` : ''}` +
            (pass.redeemed ? ` · ${pass.redeemed.cards} cards switched on across ${pass.redeemed.passesUsed} passes.` : ' · card redemptions not available (PassRedemption not migrated).')
        );
        if (pass.inAppRescue.length > 0) {
            console.log('   In-app browser rescue (hint shown / "Open in browser" or "Copy link" tapped, by app)');
            console.table(pass.inAppRescue.map((r) => ({ Event: r.event, App: r.app, Count: r.count, Sessions: r.sessions })));
        }
        console.log('');
        console.log('   Premiere engagement (recipients)');
        console.table(
            premiereEngagement.map((r) => ({ Event: r.event, Count: r.count, 'vs Reveal gate': pct(r.pctOfRevealGate) }))
        );
        console.log(
            `   ↳ Recipient CTAs: ${replies} reply · ${remixes} remix (${pct(monetization.recipientCtas.replyShare)} replies).\n`
        );

        console.log('🎨 9. THEME POPULARITY (PAST 7 DAYS)');
        console.table(topThemes);

        console.log('========================================================================================\n');
    } catch (err) {
        if (isConnectionError(err)) {
            const lines = String(err?.message || err).split('\n').map((l) => l.trim()).filter(Boolean);
            noDatabase(lines.find((l) => /can't reach|environment variable|authentication|does not exist|refused/i.test(l)) || lines.pop());
        } else {
            console.error('Error generating analytics report:', err);
            process.exitCode = 1;
        }
    } finally {
        await prisma.$disconnect().catch(() => {});
    }
}

run();
