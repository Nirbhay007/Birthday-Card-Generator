#!/usr/bin/env node

/**
 * Builds src/data/places.v1.json: the one city list used site-wide (the
 * paper-plane route and the birthplace of the night-sky scene).
 *
 * Source (data, never executed): GeoNames cities15000.txt, CC BY 4.0,
 *   https://download.geonames.org/export/dump/cities15000.zip
 * Credit lives in the picker ("City list: GeoNames (CC BY 4.0)") and the
 * privacy page. Raw downloads stay outside the repo; only this output is
 * committed.
 *
 * Usage:
 *   node scripts/build-places.mjs <path/to/cities15000.txt>
 *   node scripts/build-places.mjs <path/to/cities15000.txt> --out /tmp/places.json
 *
 * Selection (keeps the picker small and "nearest big city" honest):
 *   - India: population >= 50,000. Everywhere else: >= 200,000. Every capital
 *     (PPLC) whatever its size.
 *   - Never a "section of populated place" (PPLX: boroughs, wards, suburbs).
 *   - New York's five boroughs are folded into New York City as search aliases.
 *   - Two rows with the same name in one country: the larger wins, except in
 *     the US where both stay and carry their state ("Columbus, OH").
 *
 * Output, columnar so it gzips well (rows sorted by GeoNames id; every array
 * has one entry per city):
 *   { v: 1, src,
 *     tz: ['Asia/Kolkata', ...],      time-zone table
 *     id: [..],                       geoname ids, DELTA-coded (first is absolute)
 *     n:  'Mumbai|Delhi|...',         display names joined by '|'
 *     cc: 'ININUS...',                ISO country codes, two letters each
 *     lat: [..], lng: [..],           degrees x 10 (0.1 degree, about 11 km)
 *     z:  [..],                       index into tz
 *     k:  [..],                       size class, round(log10(population) * 4)
 *     x:  { '<row>': { a?: ['Bombay'], r?: 'OH' } } }   sparse: a = search
 *                                     aliases, r = region (US duplicates only)
 * Display name: GeoNames `name` while it stays within Latin-1 (Zurich, Sao
 * Paulo keep their accents), else `asciiname` (Nagarpur, Lodz). Coordinates are
 * deliberately city-level: 0.1 degree is plenty for a flight path, a rounded
 * distance and a sky, and it is all a place snapshot reveals.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = resolve(HERE, '../src/data/places.v1.json');

const INDIA_MIN_POP = 50_000;
const WORLD_MIN_POP = 200_000;

// Search aliases people actually type. Keyed 'CC:asciiname'. Every alias must
// already be one of GeoNames' own alternate names for that city (checked
// below), so nothing here is invented.
const ALIASES = {
    'IN:Mumbai': ['Bombay'],
    'IN:Bengaluru': ['Bangalore'],
    'IN:Kolkata': ['Calcutta'],
    'IN:Chennai': ['Madras'],
    'IN:Gurugram': ['Gurgaon'],
    'IN:Pune': ['Poona'],
    'IN:Thiruvananthapuram': ['Trivandrum'],
    'IN:Varanasi': ['Benares', 'Banaras'],
    'IN:Kochi': ['Cochin'],
    'IN:Mysuru': ['Mysore'],
    'IN:Vadodara': ['Baroda'],
    'IN:Visakhapatnam': ['Vizag'],
    'IN:Prayagraj': ['Allahabad'],
    'IN:Puducherry': ['Pondicherry'],
    'IN:Shimla': ['Simla'],
    'IN:Kanpur': ['Cawnpore'],
    'IN:Tiruchirappalli': ['Trichy'],
    'IN:Hubballi': ['Hubli'],
    'IN:Belagavi': ['Belgaum'],
    'IN:Mangaluru': ['Mangalore'],
    'IN:Kozhikode': ['Calicut'],
    'IN:Thrissur': ['Trichur'],
    'IN:Guwahati': ['Gauhati'],
    'IN:Jabalpur': ['Jubbulpore'],
    'CN:Beijing': ['Peking'],
    'CN:Guangzhou': ['Canton'],
    'TR:Istanbul': ['Constantinople'],
    'UA:Kyiv': ['Kiev'],
    'RU:Saint Petersburg': ['St Petersburg', 'Leningrad'],
    'US:Washington': ['Washington DC', 'Washington D.C.'],
    'VN:Ho Chi Minh City': ['Saigon'],
    'MM:Yangon': ['Rangoon'],
    'BD:Dhaka': ['Dacca'],
    'DE:Koeln': ['Cologne'],
    'ES:Sevilla': ['Seville'],
    'US:New York City': ['NYC'],
};

// Rows that are really part of a bigger city: dropped as rows, searchable as
// aliases of the city that absorbs them. 'CC:asciiname' → asciinames.
const FOLD_INTO = {
    'US:New York City': ['Manhattan', 'Brooklyn', 'Queens', 'The Bronx', 'Staten Island'],
};

const fold = (s) =>
    s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function parseArgs(argv) {
    const args = { input: '', out: DEFAULT_OUT };
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--out') args.out = resolve(argv[++i] || '');
        else if (!args.input) args.input = resolve(argv[i]);
    }
    if (!args.input) {
        console.error('Usage: node scripts/build-places.mjs <path/to/cities15000.txt> [--out file]');
        process.exit(2);
    }
    return args;
}

function readRows(file) {
    const buf = readFileSync(file);
    const rows = buf
        .toString('utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => {
            const c = line.split('\t');
            return {
                id: Number(c[0]),
                name: c[1],
                ascii: c[2],
                alts: c[3] ? c[3].split(',') : [],
                lat: Number(c[4]),
                lng: Number(c[5]),
                fcode: c[7],
                cc: c[8],
                admin1: c[10],
                pop: Number(c[14]) || 0,
                tz: c[17],
            };
        });
    return { rows, sha256: createHash('sha256').update(buf).digest('hex') };
}

function main() {
    const { input, out } = parseArgs(process.argv.slice(2));
    const { rows, sha256 } = readRows(input);

    const key = (r) => `${r.cc}:${r.ascii}`;
    const byKey = new Map();
    for (const r of rows) {
        const k = key(r);
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(r);
    }
    const pickOne = (k) => {
        const hits = (byKey.get(k) || []).slice().sort((a, b) => b.pop - a.pop);
        if (!hits.length) throw new Error(`No GeoNames row for ${k}`);
        return hits[0];
    };

    // 1. Select.
    let kept = rows.filter((r) => {
        if (r.fcode === 'PPLX' || !r.tz || !r.ascii) return false;
        if (r.fcode === 'PPLC') return true;
        return r.pop >= (r.cc === 'IN' ? INDIA_MIN_POP : WORLD_MIN_POP);
    });
    for (const [target, names] of Object.entries(FOLD_INTO)) {
        const cc = target.split(':')[0];
        const absorbed = new Set(names.map((n) => `${cc}:${n}`));
        kept = kept.filter((r) => !absorbed.has(key(r)));
    }

    // 2. Same name twice in a country: the bigger one wins (US keeps both, with state).
    const regions = new Map();
    const byName = new Map();
    for (const r of kept) {
        const k = `${r.cc}:${r.ascii}`;
        if (!byName.has(k)) byName.set(k, []);
        byName.get(k).push(r);
    }
    const dropped = [];
    const droppedIds = new Set();
    for (const group of byName.values()) {
        if (group.length < 2) continue;
        group.sort((a, b) => b.pop - a.pop);
        if (group[0].cc === 'US' && group.every((r) => /^[A-Z]{2}$/.test(r.admin1))) {
            for (const r of group) regions.set(r.id, r.admin1);
        } else {
            for (const r of group.slice(1)) {
                droppedIds.add(r.id);
                dropped.push(`${r.ascii} (${r.cc}, ${r.pop})`);
            }
        }
    }
    kept = kept.filter((r) => !droppedIds.has(r.id));

    // 3. Aliases, each verified against GeoNames' own alternate names.
    const latin1 = /^[\x20-\x7e\u00c0-\u00ff]+$/;
    const displayName = (r) => (latin1.test(r.name) ? r.name : r.ascii);
    const aliasesById = new Map();
    const addAlias = (r, alias) => {
        const f = fold(alias);
        if (!f || f === fold(displayName(r))) return;
        const list = aliasesById.get(r.id) || [];
        if (!list.some((a) => fold(a) === f)) list.push(alias);
        aliasesById.set(r.id, list);
    };
    for (const [k, list] of Object.entries(ALIASES)) {
        const row = pickOne(k);
        if (!kept.some((r) => r.id === row.id)) throw new Error(`${k} is not in the selection`);
        const known = new Set(row.alts.map(fold));
        for (const alias of list) {
            if (!known.has(fold(alias))) throw new Error(`"${alias}" is not a GeoNames alternate name of ${k}`);
            addAlias(row, alias);
        }
    }
    for (const [target, names] of Object.entries(FOLD_INTO)) {
        const cc = target.split(':')[0];
        const row = pickOne(target);
        for (const n of names) addAlias(row, pickOne(`${cc}:${n}`).ascii);
    }
    // A city whose shown name differs from its plain-ASCII name stays findable by the latter.
    for (const r of kept) addAlias(r, r.ascii);

    // 4. Shape.
    kept.sort((a, b) => a.id - b.id);
    const tz = [...new Set(kept.map((r) => r.tz))].sort();
    for (const zone of tz) new Intl.DateTimeFormat('en', { timeZone: zone }); // throws on an unknown zone
    const tzIndex = new Map(tz.map((z, i) => [z, i]));
    const tenth = (n) => Math.round(n * 10);

    const names = kept.map(displayName);
    if (names.some((n) => n.includes('|'))) throw new Error("A name contains '|'");
    let previousId = 0;
    const id = kept.map((r) => {
        const delta = r.id - previousId;
        previousId = r.id;
        return delta;
    });
    const x = {};
    kept.forEach((r, i) => {
        const extras = {};
        const aliases = aliasesById.get(r.id);
        if (aliases && aliases.length) extras.a = aliases;
        if (regions.has(r.id)) extras.r = regions.get(r.id);
        if (Object.keys(extras).length) x[i] = extras;
    });

    const ids = new Set(kept.map((r) => r.id));
    if (ids.size !== kept.length) throw new Error('Duplicate geoname ids');
    for (const must of [1275339, 6167865]) if (!ids.has(must)) throw new Error(`Missing g${must}`);
    if (kept.some((r) => !/^[A-Z]{2}$/.test(r.cc))) throw new Error('Bad country code');

    const data = {
        v: 1,
        src: 'GeoNames cities15000 (CC BY 4.0), https://www.geonames.org/',
        tz,
        id,
        n: names.join('|'),
        cc: kept.map((r) => r.cc).join(''),
        lat: kept.map((r) => tenth(r.lat)),
        lng: kept.map((r) => tenth(r.lng)),
        z: kept.map((r) => tzIndex.get(r.tz)),
        k: kept.map((r) => Math.round(Math.log10(Math.max(r.pop, 1)) * 4)),
        x,
    };
    const json = JSON.stringify(data);
    writeFileSync(out, `${json}\n`);

    const gz = gzipSync(json, { level: 9 }).length;
    console.log(`input sha256   ${sha256}`);
    console.log(`rows           ${kept.length} (India ${kept.filter((r) => r.cc === 'IN').length})`);
    console.log(`time zones     ${tz.length}`);
    console.log(`aliases        ${[...aliasesById.values()].reduce((n, l) => n + l.length, 0)}`);
    console.log(`same-name drop ${dropped.length}: ${dropped.join(', ')}`);
    console.log(`written        ${out}`);
    console.log(`size           ${(json.length / 1024).toFixed(1)} KB raw, ${(gz / 1024).toFixed(1)} KB gzip -9`);
}

main();
