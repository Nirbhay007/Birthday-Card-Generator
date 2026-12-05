#!/usr/bin/env node

/**
 * Backfill PremiumOrder.boundTo for universe orders that were stored without a
 * recipient binding.
 *
 * Why: a universe unlock key is bound to the (normalised) recipient name it was
 * bought for. A paid order with boundTo = null opens EVERY universe, so the
 * verify route now refuses such a key unless the order is older than the
 * revamp cutoff. This script derives the missing value from the `to` of the
 * order's stored snapshotUrl (a /premium link), with the same normalisation the
 * order route uses (src/lib/razorpayOrders.js normalizeBoundTo, loaded from the
 * source so the two can never drift).
 *
 * Effect to know about: after the backfill a key opens /premium?to=<that name>
 * only. A legacy buyer who changed the name after paying will be refused until
 * the owner re-binds the row by hand. Use --since to limit the blast radius.
 *
 * Usage:
 *   node scripts/backfill-boundto.js                    dry run (default): reads, prints, writes nothing
 *   node scripts/backfill-boundto.js --apply            write boundTo
 *   node scripts/backfill-boundto.js --all              include unpaid rows (default: paid only)
 *   node scripts/backfill-boundto.js --since 2026-11-01 only orders created on/after this date (IST midnight)
 *   node scripts/backfill-boundto.js --json             machine-readable report
 *   node scripts/backfill-boundto.js --apply --production-ok
 *                                                       required to WRITE to a non-local database
 *
 * Database: POSTGRES_URL from the environment, else ../.env.local, else ../.env.
 * Writes are conditional (`WHERE boundTo IS NULL`), so a re-run or a race with a
 * live order can never overwrite a binding.
 */

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');

function loadEnvFile(file) {
    if (!fs.existsSync(file)) return;
    for (let line of fs.readFileSync(file, 'utf8').split('\n')) {
        line = line.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq <= 0) continue;
        const key = line.slice(0, eq).trim();
        let val = line.slice(eq + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
        if (!process.env[key]) process.env[key] = val;
    }
}
loadEnvFile(path.join(root, '.env.local'));
loadEnvFile(path.join(root, '.env'));

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const ALL = args.includes('--all');
const JSON_OUT = args.includes('--json');
const PRODUCTION_OK = args.includes('--production-ok');
const sinceIdx = args.indexOf('--since');
const SINCE = sinceIdx !== -1 ? args[sinceIdx + 1] : null;

function fail(message) {
    console.error(`\nbackfill-boundto: ${message}\n`);
    process.exitCode = 1;
}

/**
 * The two pure helpers, taken from the app's own source: the script is plain
 * CommonJS and razorpayOrders.js is an ES module with path-alias imports, so it
 * cannot be required directly.
 */
function loadHelpers() {
    const source = fs.readFileSync(path.join(root, 'src/lib/razorpayOrders.js'), 'utf8');
    const pick = (name) => {
        const start = source.indexOf(`function ${name}(`);
        if (start === -1) throw new Error(`${name} not found in src/lib/razorpayOrders.js`);
        const end = source.indexOf('\n}\n', start);
        if (end === -1) throw new Error(`end of ${name} not found`);
        return source.slice(start, end + 2);
    };
    const body = ['normalizeBoundTo', 'parseSnapshot', 'boundToFromSnapshot'].map(pick).join('\n');
    return new Function(`${body}\nreturn { normalizeBoundTo, boundToFromSnapshot };`)();
}

function describeTarget(url) {
    try {
        const u = new URL(url);
        return { host: u.hostname, label: `${u.hostname}:${u.port || '5432'}${u.pathname}` };
    } catch {
        return { host: '', label: '(unparseable URL)' };
    }
}

const isLocalHost = (host) => ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host);

async function run() {
    const url = (process.env.POSTGRES_URL || '').trim();
    if (!url) return fail('POSTGRES_URL is not set (environment, .env.local or .env). Nothing was read or written.');

    let sinceDate = null;
    if (SINCE) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) return fail('--since needs a date like 2026-11-01.');
        sinceDate = new Date(`${SINCE}T00:00:00+05:30`);
    }

    const target = describeTarget(url);
    const local = isLocalHost(target.host);
    if (APPLY && !local && !PRODUCTION_OK) {
        return fail(`refusing to WRITE to ${target.label}: it is not a local database. Re-run with --production-ok once you have read the dry run.`);
    }

    let helpers;
    try {
        helpers = loadHelpers();
    } catch (err) {
        return fail(`could not load the normaliser: ${err.message}`);
    }

    let PrismaClient;
    try {
        ({ PrismaClient } = require('@prisma/client'));
    } catch (err) {
        return fail(`the Prisma client is not generated (${String(err.message).split('\n')[0]}). Run: npx prisma generate`);
    }
    const prisma = new PrismaClient();

    try {
        const where = {
            boundTo: null,
            OR: [{ tier: null }, { tier: 'universe' }],
            ...(ALL ? {} : { status: 'paid' }),
            ...(sinceDate ? { createdAt: { gte: sinceDate } } : {}),
        };
        const rows = await prisma.premiumOrder.findMany({
            where,
            orderBy: { createdAt: 'asc' },
            select: { id: true, orderId: true, status: true, createdAt: true, snapshotUrl: true },
        });

        const derivable = [];
        const underivable = [];
        for (const row of rows) {
            const value = helpers.boundToFromSnapshot(row.snapshotUrl);
            if (value) derivable.push({ ...row, boundTo: value });
            else underivable.push(row);
        }

        let written = 0;
        let lostRace = 0;
        if (APPLY) {
            for (const row of derivable) {
                const res = await prisma.premiumOrder.updateMany({
                    where: { id: row.id, boundTo: null },
                    data: { boundTo: row.boundTo },
                });
                if (res.count) written += 1;
                else lostRace += 1;
            }
        }

        const report = {
            database: target.label,
            mode: APPLY ? 'apply' : 'dry-run',
            scope: { status: ALL ? 'any' : 'paid', since: SINCE || null },
            candidates: rows.length,
            derivable: derivable.length,
            written,
            skippedBecauseAlreadyBound: lostRace,
            underivable: underivable.map((r) => ({
                orderId: r.orderId,
                status: r.status,
                createdAt: r.createdAt.toISOString(),
                reason: r.snapshotUrl ? 'snapshotUrl has no recipient (to)' : 'no snapshotUrl',
            })),
            sample: derivable.slice(0, 10).map((r) => ({ orderId: r.orderId, status: r.status, boundTo: r.boundTo })),
        };

        if (JSON_OUT) {
            console.log(JSON.stringify(report, null, 2));
            return;
        }

        console.log(`\nDatabase: ${report.database}   Mode: ${report.mode}   Scope: ${report.scope.status} orders${SINCE ? `, since ${SINCE}` : ''}`);
        console.log(`Universe orders with no boundTo: ${report.candidates}`);
        console.log(`  can be bound from their snapshot:  ${report.derivable}`);
        console.log(`  cannot be derived (need a hand):   ${report.underivable.length}`);
        if (report.sample.length) {
            console.log('\nSample of what would be written (orderId -> boundTo):');
            for (const s of report.sample) console.log(`  ${s.orderId}  [${s.status}]  ->  ${JSON.stringify(s.boundTo)}`);
        }
        if (report.underivable.length) {
            console.log('\nCannot be derived (the buyer must tell you the name, or leave the row legacy-unbound if it predates the cutoff):');
            for (const r of report.underivable) console.log(`  ${r.orderId}  [${r.status}]  ${r.createdAt}  ${r.reason}`);
        }
        if (APPLY) {
            console.log(`\nWrote boundTo on ${written} order(s)${lostRace ? `; ${lostRace} were bound by someone else first and left alone` : ''}.\n`);
        } else {
            console.log('\nDry run: nothing was written. Re-run with --apply to write.\n');
        }
    } catch (err) {
        fail(String(err?.message || err).split('\n').filter(Boolean).slice(0, 3).join(' | '));
    } finally {
        await prisma.$disconnect().catch(() => { });
    }
}

run();
