#!/usr/bin/env node

/**
 * Build src/lib/astronomy/starsData.js from the HYG star database.
 *
 *   node scripts/sky/build-stars.mjs <hyg_v4x.csv | hyg_v4x.csv.gz> [--out <file>] [--mag 5.0]
 *
 * Source: HYG v4.x (https://codeberg.org/astronexus/hyg), CC BY-SA 4.0. Download
 * the CSV yourself (data/hyg/CURRENT/hyg_v44.csv.gz is a git-LFS object: use
 * the /media/ URL, not /raw/) and pass its path. The output is a derived work
 * and stays CC BY-SA 4.0; the header the script writes carries the credit.
 *
 * Reads columns by header name (`id`, `ra`, `dec`, `mag`, `ci`, `proper`), so a
 * reordered or extended HYG release still works. `ra` is hours and `dec`
 * degrees, both J2000. The run is deterministic: same CSV, same bytes out.
 *
 * Packed layout (four columns, stars sorted brightest first, n = star count):
 *   ra   u16[n]  hours / 24 * 65536          (0.0055 degrees per step)
 *   dec  u16[n]  (degrees + 90) / 180 * 65535 (0.0027 degrees per step)
 *   mag  u8[n]   round((mag + 1.5) * 35)
 *   ci   u8[n]   round((B-V + 0.5) * 50), clamped; missing colour becomes 0.6
 * src/lib/astronomy/stars.js decodes it; keep the two files in step.
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NAMED_MAG = 1.6;
// Entries closer than this are one star to the eye (Capella's two entries,
// Alpha Centauri A and B): keep the brighter, drop the fainter.
const MERGE_DEG = 0.03;
const DEFAULT_CI = 0.6;

function parseArgs(argv) {
    const args = { input: null, out: path.join(root, 'src/lib/astronomy/starsData.js'), mag: 5.0 };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--out') args.out = path.resolve(argv[++i]);
        else if (a === '--mag') args.mag = Number(argv[++i]);
        else if (!a.startsWith('--') && !args.input) args.input = path.resolve(a);
        else throw new Error(`Unknown argument: ${a}`);
    }
    if (!args.input) throw new Error('Usage: node scripts/sky/build-stars.mjs <hyg.csv|hyg.csv.gz> [--out file] [--mag 5.0]');
    if (!Number.isFinite(args.mag) || args.mag < 0 || args.mag > 7) throw new Error('--mag must be between 0 and 7');
    return args;
}

// One CSV record per line (HYG has no embedded newlines); quoted fields may
// hold commas or doubled quotes.
function splitCsvLine(line) {
    const out = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
            if (ch === '"') {
                if (line[i + 1] === '"') {
                    cur += '"';
                    i++;
                } else quoted = false;
            } else cur += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') {
            out.push(cur);
            cur = '';
        } else cur += ch;
    }
    out.push(cur);
    return out;
}

function readStars(buffer, magLimit) {
    const text = (buffer[0] === 0x1f && buffer[1] === 0x8b ? gunzipSync(buffer) : buffer).toString('utf8');
    const lines = text.split(/\r?\n/).filter(Boolean);
    const header = splitCsvLine(lines[0]);
    const col = Object.fromEntries(header.map((name, i) => [name, i]));
    for (const need of ['id', 'ra', 'dec', 'mag', 'ci', 'proper']) {
        if (!(need in col)) throw new Error(`Column "${need}" missing from the CSV header`);
    }
    const stars = [];
    for (const line of lines.slice(1)) {
        const f = splitCsvLine(line);
        // id 0 is the Sun ("Sol", magnitude -26.7).
        if (f[col.id] === '0') continue;
        const ra = Number(f[col.ra]);
        const dec = Number(f[col.dec]);
        const mag = Number(f[col.mag]);
        if (f[col.ra] === '' || f[col.dec] === '' || f[col.mag] === '') continue;
        if (!Number.isFinite(ra) || !Number.isFinite(dec) || !Number.isFinite(mag) || mag > magLimit) continue;
        const ci = f[col.ci] === '' ? DEFAULT_CI : Number(f[col.ci]);
        stars.push({ id: Number(f[col.id]), ra, dec, mag, ci: Number.isFinite(ci) ? ci : DEFAULT_CI, name: f[col.proper].trim() });
    }
    return stars;
}

function unit(ra, dec) {
    const a = (ra * 15 * Math.PI) / 180;
    const d = (dec * Math.PI) / 180;
    return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

function mergeNeighbours(sorted) {
    const cosLimit = Math.cos((MERGE_DEG * Math.PI) / 180);
    const kept = [];
    for (const star of sorted) {
        const v = unit(star.ra, star.dec);
        star.v = v;
        const twin = kept.some((k) => k.v[0] * v[0] + k.v[1] * v[1] + k.v[2] * v[2] > cosLimit);
        if (!twin) kept.push(star);
    }
    return kept;
}

function pack(stars) {
    const n = stars.length;
    const bytes = new Uint8Array(n * 6);
    const view = new DataView(bytes.buffer);
    stars.forEach((s, i) => {
        view.setUint16(i * 2, Math.round((s.ra / 24) * 65536) % 65536, true);
        view.setUint16(n * 2 + i * 2, Math.round(((s.dec + 90) / 180) * 65535), true);
        bytes[n * 4 + i] = Math.max(0, Math.min(255, Math.round((s.mag + 1.5) * 35)));
        bytes[n * 5 + i] = Math.max(0, Math.min(255, Math.round((s.ci + 0.5) * 50)));
    });
    return Buffer.from(bytes);
}

function render({ stars, b64, sourceName, sourceHash, magLimit }) {
    const names = stars
        .map((s, i) => [i, s])
        .filter(([, s]) => s.name && (s.mag <= NAMED_MAG || s.name === 'Polaris'))
        .map(([i, s]) => `    [${i}, '${s.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'],`);
    const wrapped = b64.match(/.{1,120}/g).join('\n');
    return `/*
 * Derived from HYG v4.x (Astronexus), licensed CC BY-SA 4.0.
 *   Source:   https://codeberg.org/astronexus/hyg  (${sourceName}, sha256 ${sourceHash})
 *   Licence:  https://creativecommons.org/licenses/by-sa/4.0/
 *   Changes:  kept the ${stars.length} stars at magnitude ${magLimit} or brighter, merged entries closer than ${MERGE_DEG} degrees,
 *             rounded positions to about 0.005 degrees, and packed them as base64 (see scripts/sky/build-stars.mjs).
 * This file stays under CC BY-SA 4.0 (attribution, share-alike); the code that reads it does not.
 *
 * GENERATED FILE, do not edit: node scripts/sky/build-stars.mjs <hyg csv>
 */

export const STAR_COUNT = ${stars.length};

// Stars brighter than magnitude ${NAMED_MAG}, plus Polaris, as [index into the packed list, IAU proper name].
export const STAR_NAMES = [
${names.join('\n')}
];

export const STARS_B64 = \`
${wrapped}
\`;
`;
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    const buffer = readFileSync(args.input);
    const sourceHash = createHash('sha256').update(buffer).digest('hex');
    const all = readStars(buffer, args.mag);
    all.sort((a, b) => a.mag - b.mag || a.ra - b.ra || a.id - b.id);
    const stars = mergeNeighbours(all);
    const packed = pack(stars);
    const b64 = packed.toString('base64');
    const output = render({ stars, b64, sourceName: path.basename(args.input), sourceHash, magLimit: args.mag.toFixed(1) });
    writeFileSync(args.out, output);
    const named = stars.filter((s) => s.name && (s.mag <= NAMED_MAG || s.name === 'Polaris')).length;
    console.log(
        `${stars.length} stars (${all.length - stars.length} merged), ${named} named, ` +
            `${packed.length} bytes packed, ${gzipSync(Buffer.from(b64)).length} bytes gzipped as base64, ` +
            `file ${output.length} bytes (${gzipSync(Buffer.from(output)).length} gz) -> ${path.relative(root, args.out)}`
    );
}

try {
    main();
} catch (err) {
    console.error(err.message);
    process.exit(1);
}
