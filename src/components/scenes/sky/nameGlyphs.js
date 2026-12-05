/**
 * Single-stroke capital letters for the name constellation. Every vertex is a
 * star and every polyline segment a line, so a letter reads as a small
 * constellation rather than as type.
 *
 * Each glyph sits in a 4 x 6 box (x 0-4 left to right, y 0-6 top to bottom)
 * on whole-number points. The compact form is one string per letter: strokes
 * split by '|', points by spaces, each point as two digits "xy". A point
 * shared by two strokes (the join of a B's bowls) is one star.
 *
 * Pure data, no imports: the e2e specs load this file directly in Node.
 */

export const GLYPH_HEIGHT = 6;
/** Space between two letters, in glyph units. */
export const GLYPH_GAP = 1.5;

const SHAPES = {
    A: '06 02 20 42 46 | 04 44',
    B: '06 00 30 41 42 33 03 | 33 44 45 36 06',
    C: '41 30 10 01 05 16 36 45',
    D: '00 06 36 45 41 30 00',
    E: '40 00 06 46 | 03 33',
    F: '40 00 06 | 03 33',
    G: '41 30 10 01 05 16 36 45 43 23',
    H: '00 06 | 40 46 | 03 43',
    I: '10 30 | 20 26 | 16 36',
    J: '40 45 36 16 05',
    K: '00 06 | 40 03 46',
    L: '00 06 46',
    M: '06 00 23 40 46',
    N: '06 00 46 40',
    O: '10 30 41 45 36 16 05 01 10',
    P: '06 00 30 41 42 33 03',
    Q: '10 30 41 45 36 16 05 01 10 | 24 46',
    R: '06 00 30 41 42 33 03 | 23 46',
    S: '41 30 10 01 02 13 33 44 45 36 16 05',
    T: '00 40 | 20 26',
    U: '00 05 16 36 45 40',
    V: '00 26 40',
    W: '00 16 23 36 40',
    X: '00 23 46 | 40 23 06',
    Y: '00 23 40 | 23 26',
    Z: '00 40 06 46',
};

function parse(shape) {
    const strokes = shape.split('|').map((stroke) =>
        stroke
            .trim()
            .split(/\s+/)
            .map((p) => [Number(p[0]), Number(p[1])]),
    );
    const minX = Math.min(...strokes.flat().map((p) => p[0]));
    const maxX = Math.max(...strokes.flat().map((p) => p[0]));
    // Shift so every glyph starts at x = 0 (an I is only two units wide).
    return { width: maxX - minX, strokes: strokes.map((s) => s.map(([x, y]) => [x - minX, y])) };
}

/** { A: { width, strokes: [[ [x, y], ... ], ...] }, ... } for A-Z. */
export const GLYPHS = Object.fromEntries(Object.entries(SHAPES).map(([letter, shape]) => [letter, parse(shape)]));
