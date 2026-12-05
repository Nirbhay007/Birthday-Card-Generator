/**
 * The five paper layers of the pop-up card, as inline SVG in one shared
 * 200 x 250 box (so they stack exactly). Colours come from the look through
 * classes in popup.css (--confetti-*, --cake-*, --candle-*); nothing here
 * reads the page except the name. Everything is aria-hidden: the heading
 * carries the words.
 *
 * Back to front: bunting on the wall, balloons, the cake, the name banner (a
 * letter per flag), confetti. LAYERS holds how each one rises and how deep it
 * sits (parallax, shadow length).
 */

import { hashSeed, mulberry32 } from '@/lib/editions/toolkit';

const DEG = 180 / Math.PI;
const f1 = (n) => Number(n.toFixed(1));

function Svg({ children }) {
    return (
        <svg className="pu-svg" viewBox="0 0 200 250" focusable="false" aria-hidden="true">
            {children}
        </svg>
    );
}

/** A string of pennants along the top of the wall (a quadratic sag, flags turned to its slope). */
function Bunting() {
    const flags = [];
    for (let i = 0; i < 9; i += 1) {
        const t = (i + 0.5) / 9;
        const x = -2 + 204 * t;
        const y = 10 + 72 * t * (1 - t);
        const turn = Math.atan2(72 * (1 - 2 * t), 204) * DEG;
        flags.push(<path key={i} className={`pu-p pu-${(i % 5) + 1}`} d="M-8 0h16l-8 22z" transform={`translate(${f1(x)} ${f1(y)}) rotate(${f1(turn)})`} />);
    }
    return (
        <Svg>
            <path className="pu-str" d="M-2 10Q100 46 202 10" />
            {flags}
        </Svg>
    );
}

// x, y, scale, confetti colour, how far the string bows
const BALLOONS = [[24, 104, 0.95, 1, -6], [46, 138, 0.85, 3, 5], [176, 100, 0.95, 2, 6], [154, 136, 0.85, 5, -5]];

function Balloons() {
    return (
        <Svg>
            {BALLOONS.map(([x, y, s, c, bow], i) => {
                const knot = y + 19 * s;
                const anchor = x < 100 ? 36 : 164;
                return (
                    <g key={i}>
                        <path className="pu-str" d={`M${x} ${f1(knot)}Q${x + bow} ${f1((knot + 206) / 2)} ${anchor} 206`} />
                        <g className="pu-p">
                            <ellipse className={`pu-${c}`} cx={x} cy={y} rx={f1(15 * s)} ry={f1(19 * s)} />
                            <path className={`pu-${c}`} d="M-3.5 0h7l-3.5 5z" transform={`translate(${x} ${f1(knot - 1)})`} />
                        </g>
                        <ellipse className="pu-hl" cx={f1(x - 5.5 * s)} cy={f1(y - 7 * s)} rx={f1(2.6 * s)} ry={f1(5 * s)} transform={`rotate(24 ${f1(x - 5.5 * s)} ${f1(y - 7 * s)})`} />
                    </g>
                );
            })}
            <circle className="pu-wt" cx="36" cy="207" r="3.2" />
            <circle className="pu-wt" cx="164" cy="207" r="3.2" />
        </Svg>
    );
}

function Cake() {
    return (
        <Svg>
            <g className="pu-p">
                <ellipse className="pu-plate" cx="100" cy="221" rx="64" ry="5" />
                <rect className="pu-cb" x="48" y="180" width="104" height="38" rx="6" />
                <rect className="pu-cb" x="68" y="148" width="64" height="33" rx="5" />
            </g>
            <rect className="pu-cd" x="48" y="204" width="104" height="6" />
            <rect className="pu-cd" x="68" y="168" width="64" height="5" />
            <g className="pu-p">
                <rect className="pu-cf" x="46" y="175" width="108" height="13" rx="6.5" />
                <rect className="pu-cf" x="66" y="143" width="68" height="11" rx="5.5" />
                {[[54, 14], [78, 10], [104, 16], [128, 11], [141, 8]].map(([x, h]) => (
                    <rect key={x} className="pu-cf" x={x} y="182" width="7" height={h} rx="3.5" />
                ))}
                {[[74, 10], [98, 13], [122, 8]].map(([x, h]) => (
                    <rect key={x} className="pu-cf" x={x} y="150" width="6" height={h} rx="3" />
                ))}
            </g>
            {[85, 100, 115].map((x) => (
                <g key={x}>
                    <g className="pu-p">
                        <rect className="pu-ca" x={x - 2.5} y="125" width="5" height="20" rx="1.5" />
                    </g>
                    <rect className="pu-cc" x={x - 2.5} y="130" width="5" height="4" />
                    <rect className="pu-cc" x={x - 2.5} y="138" width="5" height="4" />
                    <circle cx={x} cy="117" r="8" fill="#ffb23e" opacity=".16" />
                    <path d={`M${x} 125c-3.4-4.2-1.4-8.6 0-12c1.4 3.4 3.4 7.8 0 12z`} fill="#ffc94d" />
                    <path d={`M${x} 124c-1.5-2-.6-4 0-5.6c.6 1.6 1.5 3.6 0 5.6z`} fill="#fff2b8" />
                </g>
            ))}
        </Svg>
    );
}

const ROW_MAX = 10;
const NAME_CAP = 18;

const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** A word's letters as the reader sees them: a Devanagari conjunct or an emoji is one flag, not its code points. */
function letters(word) {
    return segmenter ? Array.from(segmenter.segment(word), (part) => part.segment) : Array.from(word);
}

/** The name as one or two rows of letters (whole words, the first ones if it is long). */
function bannerRows(name) {
    const items = [];
    for (const word of String(name).trim().split(/\s+/)) {
        const chars = letters(word);
        if (items.length && items.length + chars.length > NAME_CAP) break;
        chars.forEach((ch, i) => items.push({ ch, gap: i === 0 && items.length > 0 }));
    }
    items.splice(NAME_CAP);
    if (items.length <= ROW_MAX) return [items];
    const mid = Math.ceil(items.length / 2);
    let at = mid;
    for (let d = 0; d <= 3; d += 1) {
        if (items[mid + d]?.gap) { at = mid + d; break; }
        if (items[mid - d]?.gap) { at = mid - d; break; }
    }
    return [items.slice(0, at), items.slice(at).map((l, i) => (i ? l : { ...l, gap: false }))];
}

const SAG = 6;

/** Where each flag hangs: rows centred on x = 100, each flag turned to the string's slope. */
function bannerLayout(rows) {
    const slots = (row) => row.length + row.filter((l) => l.gap).length * 0.5;
    const w = Math.min(30, 158 / Math.max(...rows.map(slots)));
    const h = w * 1.18;
    let top = rows.length > 1 ? 50 : 58;
    return rows.map((row) => {
        const gaps = row.filter((l) => l.gap).length;
        const span = row.length * (w + 1.6) + gaps * w * 0.5 - 1.6;
        const half = span / 2 + 8;
        let x = 100 - span / 2;
        const flags = row.map((l) => {
            if (l.gap) x += w * 0.5;
            const cx = x + w / 2;
            x += w + 1.6;
            const s = (cx - 100) / half;
            return { ch: l.ch, cx, y: top + SAG * (1 - s * s), turn: Math.atan2(-2 * SAG * s, half) * DEG };
        });
        const laid = { top, w, h, half, flags };
        top += h + 9;
        return laid;
    });
}

/** Cream pennants with a coloured top band, one letter each, hung on a sagging string. */
function Banner({ name }) {
    return (
        <Svg>
            {bannerLayout(bannerRows(name)).map(({ top, w, h, half, flags }, r) => (
                <g key={r}>
                    <path className="pu-str" d={`M${f1(100 - half)} ${top}Q100 ${top + SAG * 2} ${f1(100 + half)} ${top}`} />
                    {flags.map(({ ch, cx, y, turn }, i) => (
                        <g key={i} transform={`translate(${f1(cx)} ${f1(y)}) rotate(${f1(turn)})`}>
                            <path className="pu-p pu-flag" d={`M${f1(-w / 2)} 0h${f1(w)}v${f1(h * 0.62)}l${f1(-w / 2)} ${f1(h * 0.38)}l${f1(-w / 2)} ${f1(-h * 0.38)}z`} />
                            <rect className={`pu-${((i + r * 3) % 5) + 1}`} x={f1(-w / 2)} y="0" width={f1(w)} height={f1(Math.max(3, h * 0.14))} />
                            <text className="pu-bl" y={f1(h * 0.56)} fontSize={f1(w * 0.62)}>{ch}</text>
                        </g>
                    ))}
                </g>
            ))}
        </Svg>
    );
}

/** Confetti dots in front of everything; seeded by the name, so a card always scatters the same way. */
function Confetti({ name }) {
    const rnd = mulberry32(hashSeed(name));
    const bits = [];
    for (let i = 0; i < 26; i += 1) {
        const x = f1(6 + rnd() * 188);
        const y = f1(8 + rnd() * 232);
        const cls = `pu-n pu-${(i % 5) + 1}`;
        if (i % 3) bits.push(<circle key={i} className={cls} cx={x} cy={y} r={f1(1.3 + rnd() * 1.7)} />);
        else bits.push(<rect key={i} className={cls} x={x} y={y} width="2.2" height="5.6" rx=".6" transform={`rotate(${Math.round(rnd() * 180)} ${x} ${y})`} />);
    }
    return <Svg>{bits}</Svg>;
}

/**
 * id        class suffix (.pu-l-{id})
 * Art       the layer's SVG
 * pz        parallax depth (1 = 8 px at full tilt)
 * sd        shadow length, in 250-unit steps (deeper layers cast longer shadows)
 * oy        the hinge, as the % of the card's height the layer stands on or hangs from
 * from      the angle it rises from (rotateX; hung layers swing down, stood ones fold up)
 * pop       rises by scaling, not folding
 * stand     stands on the floor (lite quality draws a shadow ellipse there)
 */
export const LAYERS = [
    { id: 'bunting', Art: Bunting, pz: 0.2, sd: 1.2, oy: '0%', from: -78 },
    { id: 'balloons', Art: Balloons, pz: 0.45, sd: 2.2, oy: '84%', from: 82, stand: true },
    { id: 'cake', Art: Cake, pz: 0.7, sd: 3.5, oy: '88%', from: 82, stand: true },
    { id: 'banner', Art: Banner, pz: 0.85, sd: 4.5, oy: '0%', from: -72 },
    { id: 'confetti', Art: Confetti, pz: 1, sd: 5.5, oy: '50%', from: 0, pop: true },
];
