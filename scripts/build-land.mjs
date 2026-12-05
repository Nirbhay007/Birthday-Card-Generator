#!/usr/bin/env node

/**
 * Builds public/editions/land.v1.json: the land shapes behind the Paper plane's
 * airmail map. No map API, no borders (so no boundary disputes), no dependency.
 *
 * Source (data, never executed): Natural Earth 1:50m "Land", public domain,
 *   https://naciscdn.org/naturalearth/50m/physical/ne_50m_land.zip
 * Unzip it and pass the .shp. Raw downloads stay outside the repo.
 *
 * Usage:
 *   node scripts/build-land.mjs <path/to/ne_50m_land.shp>
 *   node scripts/build-land.mjs <ne_50m_land.shp> --out file --scale 20 --tolerance 0.06 --min-area 0.02
 *
 * What it does: reads the polygons, drops everything south of 58 degrees S
 * (Antarctica; no card flies there) and specks of land, simplifies each ring
 * (Douglas-Peucker, tolerance in degrees of arc), snaps to 0.05 degree and
 * delta-codes. The defaults come from a size sweep against the 25 KB gzip
 * budget in plan E; change them only with the numbers the script prints.
 *
 * Output (UNPROJECTED longitude/latitude, so the card can centre any
 * projection on the route):
 *   { v: 1, s: 20, r: [ ring, ring, ... ] }
 *   ring = [lon0, lat0, dLon1, dLat1, dLon2, dLat2, ...]
 *     integers in 1/s degree (s = 20, so 0.05 degree): the first pair is
 *     absolute, every later pair is the step from the previous point. The ring closes itself (do not
 *     repeat the first point). Decode:
 *       let x = 0, y = 0; const pts = [];
 *       for (let i = 0; i < ring.length; i += 2) {
 *         x += ring[i]; y += ring[i + 1]; pts.push([x / s, y / s]);   // [lon, lat]
 *       }
 *   Longitude runs -180..180 as in Natural Earth: rings are already cut at the
 *   antimeridian (Chukotka, Fiji), so none crosses it. When you centre a map
 *   on another longitude, shift a ring's points by +-360 if needed to keep it
 *   continuous and clip to the canvas. Outer rings wind clockwise and holes
 *   (the Caspian) counter-clockwise; fill with the even-odd rule and it does
 *   not matter.
 * Resolution is about 0.1 degree (10 km): right for a route across a country
 * or a continent, too coarse to zoom into one city (keep the map at least
 * ~10 degrees wide).
 */

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = resolve(HERE, '../public/editions/land.v1.json');

const SOUTH_CUTOFF = -58;
const DEFAULTS = { scale: 20, tolerance: 0.06, minArea: 0.02 };
const RAD = Math.PI / 180;

function parseArgs(argv) {
    const args = { input: '', out: DEFAULT_OUT, ...DEFAULTS };
    for (let i = 0; i < argv.length; i += 1) {
        const a = argv[i];
        if (a === '--out') args.out = resolve(argv[++i] || '');
        else if (a === '--scale') args.scale = Number(argv[++i]);
        else if (a === '--tolerance') args.tolerance = Number(argv[++i]);
        else if (a === '--min-area') args.minArea = Number(argv[++i]);
        else if (!args.input) args.input = resolve(a);
    }
    if (!args.input || !(args.tolerance > 0) || !(args.minArea >= 0)) {
        console.error('Usage: node scripts/build-land.mjs <ne_50m_land.shp> [--out file] [--tolerance deg] [--min-area deg2]');
        process.exit(2);
    }
    return args;
}

/** ESRI shapefile (polygon type 5) → rings [[lon, lat], ...] (closing point dropped). */
function readRings(buf) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    if (dv.getInt32(0, false) !== 9994) throw new Error('Not a shapefile');
    if (dv.getInt32(32, true) !== 5) throw new Error('Expected a polygon shapefile');
    const rings = [];
    let offset = 100;
    while (offset + 8 <= buf.length) {
        const length = dv.getInt32(offset + 4, false) * 2;
        const body = offset + 8;
        if (dv.getInt32(body, true) === 5) {
            const parts = dv.getInt32(body + 36, true);
            const count = dv.getInt32(body + 40, true);
            const partsAt = body + 44;
            const pointsAt = partsAt + parts * 4;
            for (let p = 0; p < parts; p += 1) {
                const from = dv.getInt32(partsAt + p * 4, true);
                const to = p + 1 < parts ? dv.getInt32(partsAt + (p + 1) * 4, true) : count;
                const ring = [];
                for (let i = from; i < to; i += 1) {
                    ring.push([dv.getFloat64(pointsAt + i * 16, true), dv.getFloat64(pointsAt + i * 16 + 8, true)]);
                }
                const first = ring[0];
                const last = ring[ring.length - 1];
                if (ring.length > 1 && first[0] === last[0] && first[1] === last[1]) ring.pop();
                rings.push(ring);
            }
        }
        offset = body + length;
    }
    return rings;
}

/** Signed area in square degrees, longitude scaled by cos(latitude). Negative = clockwise. */
function area(ring) {
    let sum = 0;
    for (let i = 0; i < ring.length; i += 1) {
        const [x1, y1] = ring[i];
        const [x2, y2] = ring[(i + 1) % ring.length];
        const k = Math.cos(((y1 + y2) / 2) * RAD);
        sum += x1 * k * y2 - x2 * k * y1;
    }
    return sum / 2;
}

// Planar distance in "degrees of arc": longitude is shrunk by cos(latitude), so
// the Arctic is not over-detailed.
const flat = (p) => [p[0] * Math.cos(p[1] * RAD), p[1]];

function pointSegment(p, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function douglasPeucker(points, tolerance) {
    const keep = new Uint8Array(points.length);
    keep[0] = 1;
    keep[points.length - 1] = 1;
    const stack = [[0, points.length - 1]];
    while (stack.length) {
        const [lo, hi] = stack.pop();
        let worst = -1;
        let at = -1;
        for (let i = lo + 1; i < hi; i += 1) {
            const d = pointSegment(points[i], points[lo], points[hi]);
            if (d > worst) {
                worst = d;
                at = i;
            }
        }
        if (worst > tolerance) {
            keep[at] = 1;
            stack.push([lo, at], [at, hi]);
        }
    }
    return keep;
}

/** Simplify a closed ring: split it at the two points farthest apart, simplify both halves. */
function simplifyRing(ring, tolerance) {
    const pts = ring.map(flat);
    let far = 1;
    let best = -1;
    for (let i = 1; i < pts.length; i += 1) {
        const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
        if (d > best) {
            best = d;
            far = i;
        }
    }
    const first = pts.slice(0, far + 1);
    const second = pts.slice(far).concat([pts[0]]);
    const keepA = douglasPeucker(first, tolerance);
    const keepB = douglasPeucker(second, tolerance);
    const out = [];
    for (let i = 0; i <= far; i += 1) if (keepA[i]) out.push(ring[i]);
    for (let i = 1; i < second.length - 1; i += 1) if (keepB[i]) out.push(ring[far + i]);
    return out;
}

function encode(rings, scale) {
    return rings.map((ring) => {
        const out = [];
        let x = 0;
        let y = 0;
        for (const [lon, lat] of ring) {
            const qx = Math.round(lon * scale);
            const qy = Math.round(lat * scale);
            out.push(qx - x, qy - y);
            x = qx;
            y = qy;
        }
        return out;
    });
}

function main() {
    const { input, out, scale, tolerance, minArea } = parseArgs(process.argv.slice(2));
    const raw = readFileSync(input);
    const all = readRings(raw);

    let polygons = 0;
    let holes = 0;
    const kept = [];
    let sourcePoints = 0;
    for (const ring of all) {
        sourcePoints += ring.length;
        const a = area(ring);
        const maxLat = Math.max(...ring.map((p) => p[1]));
        if (maxLat < SOUTH_CUTOFF) continue; // Antarctica
        if (Math.abs(a) < minArea) continue; // specks and tiny lakes
        const simple = simplifyRing(ring, tolerance);
        // Snap, then drop repeats the snapping created.
        const snapped = [];
        for (const [lon, lat] of simple) {
            const p = [Math.round(lon * scale) / scale, Math.round(lat * scale) / scale];
            const prev = snapped[snapped.length - 1];
            if (!prev || prev[0] !== p[0] || prev[1] !== p[1]) snapped.push(p);
        }
        const first = snapped[0];
        const last = snapped[snapped.length - 1];
        if (snapped.length > 1 && first[0] === last[0] && first[1] === last[1]) snapped.pop();
        if (snapped.length < 3 || Math.abs(area(snapped)) < minArea / 2) continue;
        kept.push({ ring: snapped, area: area(snapped) });
        if (a < 0) polygons += 1;
        else holes += 1;
    }
    // Biggest first: the card can stop early or draw the continents first.
    kept.sort((p, q) => Math.abs(q.area) - Math.abs(p.area));

    const data = { v: 1, s: scale, r: encode(kept.map((k) => k.ring), scale) };
    const json = JSON.stringify(data);
    writeFileSync(out, `${json}\n`);

    const points = kept.reduce((n, k) => n + k.ring.length, 0);
    const gz = gzipSync(json, { level: 9 }).length;
    console.log(`input sha256   ${createHash('sha256').update(raw).digest('hex')}`);
    console.log(`source         ${all.length} rings, ${sourcePoints} points`);
    console.log(`kept           ${kept.length} rings (${polygons} land, ${holes} holes), ${points} points`);
    console.log(`scale          1/${scale} deg, tolerance ${tolerance} deg, min area ${minArea} deg2`);
    console.log(`written        ${out}`);
    console.log(`size           ${(json.length / 1024).toFixed(1)} KB raw, ${(gz / 1024).toFixed(1)} KB gzip -9`);
}

main();
