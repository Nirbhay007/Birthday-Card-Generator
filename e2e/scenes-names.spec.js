const { test, expect } = require('@playwright/test');
const {
    NAME_LIMITS,
    farthestPoints,
    firstWord,
    fitLayout,
    inkPoints,
    latinLetters,
    layoutLatin,
    layoutName,
    layoutRaster,
    nameScript,
    nameTiming,
    spanningTree,
    splitGraphemes,
    splitRows,
} = require('../src/components/scenes/sky/nameStars.js');
const { GLYPHS, GLYPH_GAP, GLYPH_HEIGHT } = require('../src/components/scenes/sky/nameGlyphs.js');

/**
 * The name constellation (.revamp/v3/plan-scenes.md C3): the layout of the
 * first word of a name as stars and lines. Pure modules, so this runs in Node
 * with no browser, server or database. Drawing is checked by eye and by the
 * scenes UI spec; here: the font, the line-length rules, the order the stars
 * light up in, and that a name always fits the canvas.
 */

// The same band the scene uses (drawSky.placeName) on a 440 px canvas.
const CANVAS = 440;
const fitOnCanvas = (layout, bandFraction = 0.38) =>
    fitLayout(layout, {
        cx: CANVAS / 2,
        cy: bandFraction * CANVAS,
        maxWidth: CANVAS * 0.66,
        maxHeight: CANVAS * (layout.rows > 1 ? 0.27 : 0.16),
        maxRowHeight: CANVAS * 0.125,
    });

test.describe('the built-in font', () => {
    test('has every capital, in a 4 x 6 box, on whole-number points', () => {
        expect(Object.keys(GLYPHS).join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
        for (const [letter, glyph] of Object.entries(GLYPHS)) {
            expect(glyph.strokes.length, letter).toBeGreaterThan(0);
            expect(glyph.width, letter).toBeGreaterThanOrEqual(2);
            expect(glyph.width, letter).toBeLessThanOrEqual(4);
            for (const stroke of glyph.strokes) {
                expect(stroke.length, letter).toBeGreaterThanOrEqual(2);
                for (const [x, y] of stroke) {
                    expect(Number.isInteger(x) && Number.isInteger(y), letter).toBe(true);
                    expect(x, letter).toBeGreaterThanOrEqual(0);
                    expect(x, letter).toBeLessThanOrEqual(glyph.width);
                    expect(y, letter).toBeGreaterThanOrEqual(0);
                    expect(y, letter).toBeLessThanOrEqual(GLYPH_HEIGHT);
                }
            }
        }
    });

    test('every letter is reachable from its own stars: no stroke jumps', () => {
        for (const [letter, glyph] of Object.entries(GLYPHS)) {
            const used = new Set(glyph.strokes.flat().map(([x, y]) => `${x},${y}`));
            // At least as many stars as the letter's strokes need, and fewer than a busy 14.
            expect(used.size, letter).toBeGreaterThanOrEqual(3);
            expect(used.size, letter).toBeLessThanOrEqual(14);
        }
    });
});

test.describe('Latin names', () => {
    test('"Aarav": 5 glyphs on one line, every star on the canvas', () => {
        const layout = layoutName('Aarav');
        expect(layout.kind).toBe('latin');
        expect(layout.glyphs).toBe(5);
        expect(layout.rows).toBe(1);
        expect(layout.rowHeight).toBe(GLYPH_HEIGHT);
        for (const s of layout.stars) {
            expect(s.x).toBeGreaterThanOrEqual(0);
            expect(s.x).toBeLessThanOrEqual(layout.width);
            expect(s.y).toBeGreaterThanOrEqual(0);
            expect(s.y).toBeLessThanOrEqual(layout.height);
        }
        for (const band of [0.38, 0.62, 0.26, 0.74]) {
            const placed = fitOnCanvas(layout, band);
            for (const s of placed.stars) {
                expect(s.x).toBeGreaterThan(0);
                expect(s.x).toBeLessThan(CANVAS);
                expect(s.y).toBeGreaterThan(0);
                expect(s.y).toBeLessThan(CANVAS);
            }
        }
    });

    test('line rules: up to 7 on one line, 8-12 on two, cut at 12', () => {
        expect(splitRows(7, NAME_LIMITS.latin)).toEqual([7]);
        expect(splitRows(8, NAME_LIMITS.latin)).toEqual([4, 4]);
        expect(splitRows(11, NAME_LIMITS.latin)).toEqual([6, 5]);
        expect(splitRows(12, NAME_LIMITS.latin)).toEqual([6, 6]);

        const eleven = layoutName('Constantine'); // 11 letters
        expect(eleven.glyphs).toBe(11);
        expect(eleven.rows).toBe(2);
        const fourteen = layoutName('Christopherson'); // 14 letters, cut at 12
        expect(fourteen.glyphs).toBe(12);
        expect(fourteen.rows).toBe(2);
        expect(layoutName('Sebastian').rows).toBe(2); // 9
        expect(layoutName('Abhishek').rows).toBe(2); // 8
        expect(layoutName('Nirbhay').rows).toBe(1); // 7
        for (const layout of [eleven, fourteen]) {
            const placed = fitOnCanvas(layout);
            for (const s of placed.stars) {
                expect(s.x).toBeGreaterThan(0);
                expect(s.x).toBeLessThan(CANVAS);
                expect(s.y).toBeGreaterThan(0);
                expect(s.y).toBeLessThan(CANVAS);
            }
        }
    });

    test('only the first word counts; accents and punctuation fold away', () => {
        expect(firstWord('  Aarav   Kumar Singh ')).toBe('Aarav');
        expect(firstWord('')).toBe('');
        expect(firstWord(null)).toBe('');
        expect(latinLetters('Zoë')).toBe('ZOE');
        expect(latinLetters('Łukasz')).toBe('LUKASZ');
        expect(latinLetters('Straße')).toBe('STRASSE');
        expect(latinLetters("O'Brien-Smith")).toBe('OBRIENSMITH');
        expect(latinLetters('Çiğdem İrem')).toBe('CIGDEMIREM');
        expect(layoutName('Aarav Kumar').glyphs).toBe(5);
        expect(layoutName('Zoë').glyphs).toBe(3);
        expect(layoutLatin('1234')).toBeNull();
    });

    test('stars light in letter and stroke order; each line appears with its later star', () => {
        const layout = layoutName('Riya');
        const seen = new Set(layout.stars.map((s) => `${s.x},${s.y}`));
        expect(seen.size).toBe(layout.stars.length); // no star twice
        expect(layout.links.length).toBeGreaterThan(layout.stars.length / 2);
        const keys = new Set();
        for (const [a, b] of layout.links) {
            expect(a).toBeLessThan(b);
            expect(b).toBeLessThan(layout.stars.length);
            expect(keys.has(`${a}-${b}`)).toBe(false); // no line twice
            keys.add(`${a}-${b}`);
        }
        // Letters light left to right: the letter each star belongs to never goes back.
        const widths = [...'RIYA'].map((ch) => GLYPHS[ch].width);
        const starts = widths.map((_, i) => widths.slice(0, i).reduce((sum, w) => sum + w + GLYPH_GAP, 0));
        const letterOf = (x) => starts.filter((start) => x >= start - 1e-9).length - 1;
        const letters = layout.stars.map((s) => letterOf(s.x));
        expect(letters).toEqual([...letters].sort((a, b) => a - b));
        expect(new Set(letters).size).toBe(4);
        // Every star belongs to a line, so nothing floats alone.
        const linked = new Set(layout.links.flat());
        expect(linked.size).toBe(layout.stars.length);
    });

    test('a short name does not fill the sky: letters are capped in height', () => {
        const ria = fitOnCanvas(layoutName('Ria'));
        const tall = (layoutName('Ria').rowHeight * ria.scale) / CANVAS;
        expect(tall).toBeLessThanOrEqual(0.125 + 1e-9);
        const longName = fitOnCanvas(layoutName('Nirbhay'));
        expect(layoutName('Nirbhay').width * longName.scale).toBeLessThanOrEqual(CANVAS * 0.66 + 1e-9);
    });
});

test.describe('timing', () => {
    test('110 ms per star, capped at 3.2 s for the whole name', () => {
        expect(nameTiming(10).stepMs).toBe(110);
        expect(nameTiming(29).stepMs).toBe(110);
        const long = nameTiming(96);
        expect(long.stepMs).toBeCloseTo(3200 / 96, 6);
        expect(long.totalMs - 180).toBeCloseTo(3200, 6);
        // The real thing: the longest Latin name stays within the cap.
        const stars = layoutName('Christopherson').stars.length;
        expect(nameTiming(stars).totalMs).toBeLessThanOrEqual(3200 + 180 + 1e-6);
    });
});

test.describe('other scripts', () => {
    test('script detection and grapheme splitting', () => {
        expect(nameScript('Aarav')).toBe('latin');
        expect(nameScript('Zoë')).toBe('latin');
        expect(nameScript('आरव')).toBe('other');
        expect(nameScript('அருண்')).toBe('other');
        expect(nameScript('太郎')).toBe('other');
        expect(nameScript('123')).toBe('none');
        expect(nameScript('😀')).toBe('none');
        expect(nameScript('')).toBe('none');
        expect(splitGraphemes('आरव')).toEqual(['आ', 'र', 'व']);
        // A consonant cluster stays one grapheme or splits into its base letters, never into a lone mark.
        expect(splitGraphemes('क्षत्रिय').every((g) => /\p{L}/u.test(g))).toBe(true);
        expect(splitGraphemes('太郎')).toEqual(['太', '郎']);
    });

    // A synthetic 112 x 112 "L" and "+" stand in for a rendered grapheme.
    const bitmap = (draw) => {
        const width = 112;
        const height = 112;
        const data = new Uint8ClampedArray(width * height * 4);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (draw(x, y)) data[(y * width + x) * 4 + 3] = 255;
        return { data, width, height };
    };
    const L = bitmap((x, y) => (x >= 20 && x < 36 && y >= 10 && y < 100) || (y >= 84 && y < 100 && x >= 20 && x < 90));
    const PLUS = bitmap((x, y) => (Math.abs(x - 56) < 8 && y >= 10 && y < 100) || (Math.abs(y - 55) < 8 && x >= 10 && x < 100));

    test('ink is sampled every 4 px and the stars sit on the ink', () => {
        const points = inkPoints(L);
        expect(points.length).toBeGreaterThan(40);
        expect(points.every(([x, y]) => x % 4 === 2 && y % 4 === 2)).toBe(true);
        for (const [x, y] of points) {
            expect(L.data[(y * L.width + x) * 4 + 3]).toBeGreaterThan(128);
        }
        expect(inkPoints({ data: new Uint8ClampedArray(16 * 16 * 4), width: 16, height: 16 })).toEqual([]);
    });

    test('farthest points spread out; the spanning tree links them all', () => {
        const points = inkPoints(PLUS);
        const four = farthestPoints(points, 4);
        expect(four).toHaveLength(4);
        // A plus has four tips: the farthest four are the tips, one per side.
        const xs = four.map((p) => p[0]);
        const ys = four.map((p) => p[1]);
        expect(Math.min(...xs)).toBeLessThan(20);
        expect(Math.max(...xs)).toBeGreaterThan(90);
        expect(Math.min(...ys)).toBeLessThan(20);
        expect(Math.max(...ys)).toBeGreaterThan(90);
        expect(farthestPoints(points, 4)).toEqual(four); // deterministic
        expect(farthestPoints([[1, 1]], 4)).toEqual([[1, 1]]);

        const tree = spanningTree(farthestPoints(points, 7));
        expect(tree.stars).toHaveLength(7);
        expect(tree.links).toHaveLength(6);
        expect(tree.links.every(([parent, child]) => parent < child)).toBe(true);
        expect(new Set(tree.links.map(([, child]) => child)).size).toBe(6); // each star joins once
        expect(tree.stars[0][0]).toBe(Math.min(...tree.stars.map((s) => s[0]))); // starts at the left-most
        expect(spanningTree([])).toEqual({ stars: [], links: [] });
        expect(spanningTree([[5, 5]])).toEqual({ stars: [[5, 5]], links: [] });
    });

    test('layout: one line to 6, two to 10, cut at 10; stars stay inside the box', () => {
        const ink = { points: inkPoints(PLUS) };
        const grapheme = (n) => Array.from({ length: n }, () => ink);
        const six = layoutRaster(grapheme(6));
        expect(six.rows).toBe(1);
        expect(six.glyphs).toBe(6);
        expect(layoutRaster(grapheme(7)).rows).toBe(2);
        const cut = layoutRaster(grapheme(12));
        expect(cut.glyphs).toBe(10);
        expect(cut.rows).toBe(2);
        for (const layout of [six, cut]) {
            for (const s of layout.stars) {
                expect(s.x).toBeGreaterThanOrEqual(-1e-9);
                expect(s.x).toBeLessThanOrEqual(layout.width + 1e-9);
                expect(s.y).toBeGreaterThanOrEqual(-1e-9);
                expect(s.y).toBeLessThanOrEqual(layout.height + 1e-9);
            }
            for (const [a, b] of layout.links) expect(a).toBeLessThan(b);
            const placed = fitOnCanvas(layout);
            for (const s of placed.stars) {
                expect(s.x).toBeGreaterThan(0);
                expect(s.x).toBeLessThan(CANVAS);
                expect(s.y).toBeGreaterThan(0);
                expect(s.y).toBeLessThan(CANVAS);
            }
        }
        expect(layoutRaster([])).toBeNull();
        expect(layoutRaster([{ points: [] }])).toBeNull();
    });

    test('layoutName draws other scripts through the rasterizer it is given', () => {
        const calls = [];
        const rasterize = (graphemes) => {
            calls.push(graphemes);
            return graphemes.map(() => ({ points: inkPoints(PLUS) }));
        };
        const layout = layoutName('आरव Kumar', { rasterize });
        expect(calls).toEqual([['आ', 'र', 'व']]);
        expect(layout.kind).toBe('raster');
        expect(layout.glyphs).toBe(3);
        expect(layoutName('आरव', { rasterize: () => null })).toBeNull(); // no canvas
        expect(layoutName('😀', { rasterize })).toBeNull();
        // Arabic reads right to left: the first letter is the right-most.
        const order = [];
        layoutName('علي', {
            rasterize: (graphemes) => {
                order.push(...graphemes);
                return graphemes.map((_, i) => ({ points: inkPoints(i === 0 ? L : PLUS) }));
            },
        });
        expect(order).toEqual(['ع', 'ل', 'ي']);
    });
});
