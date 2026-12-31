/**
 * The cover each listing carries: the picture a card for the item is drawn on,
 * 1200 x 900. docs/covers.md says how to design one.
 *
 * `cover.yaml`, beside the item's README, holds the design: a colour, what it
 * shows, and a few blocks and lines on one slab. `task covers:build` draws
 * `media/cover.png` from it, and
 * `covers.test.ts` fails when the two differ. As with og-card.ts, nothing here
 * reads the system, so the same design is the same bytes on every machine.
 *
 * The plane is the one `@musher-dev/isometric` gives every Musher figure (a 2:1
 * projection, lit from the top left), and the colours are the design system's
 * chart colours. Both are copied, because that package is private and this
 * repository's dependencies are public ones. `covers.test.ts` pins the plane's
 * points to the package's.
 */
import fs from 'node:fs';
import path from 'node:path';

import { Resvg } from '@resvg/resvg-js';
import YAML from 'yaml';

/** Beside the item, not in it: the platform imports the picture and never the design. */
export const COVER_SOURCE = 'cover.yaml';
export const COVER_FILE = 'media/cover.png';
export const COVER_WIDTH = 1200;
export const COVER_HEIGHT = 900;
/** What the listing specification allows a cover (musher-dev/specifications#475). */
export const COVER_MAX_BYTES = 307_200;

/** The slab everything stands on, in steps, and the tallest a cover may build. */
export const SLAB = { a: 8, b: 6 } as const;
export const MAX_HEIGHT = 2.6;
/** Past this a card shows clutter. A repeated part counts once. */
export const MAX_PARTS = 24;

type Lch = readonly [lightness: number, chroma: number, hue: number];

/** The design system's chart colours, which stay apart for colour-blind readers. */
export const COLOURS = {
  blue: [0.6393, 0.1703, 258],
  orange: [0.6594, 0.1604, 51.7],
  teal: [0.62, 0.1091, 185.2],
  gold: [0.6686, 0.1297, 87.9],
  pink: [0.6, 0.1698, 345],
  green: [0.5692, 0.1497, 145],
  violet: [0.6194, 0.1701, 294.9],
  red: [0.5758, 0.1801, 25.2],
} as const satisfies Record<string, Lch>;
export type Colour = keyof typeof COLOURS;

const SILVER: Lch = [0.869, 0.0198, 252.9];
const ALERT: Lch = [0.7378, 0.177, 50.6];
const ALERT_ON_ORANGE: Lch = [0.86, 0.16, 95];

/** What a block is made of: mixed from the cover's one colour, neutral, or a warning. */
export const MATERIALS = ['bright', 'light', 'deep', 'white', 'grey', 'alert', 'outside'] as const;
export type Material = (typeof MATERIALS)[number];
export const INKS = ['dark', 'soft', 'colour'] as const;

type Spot = readonly number[];
type Repeat = { repeat?: number; step?: Spot };
export type Part =
  | ({ block: Spot; size: Spot; of?: Material } & Repeat)
  | ({ wire: readonly Spot[]; dashed?: boolean } & Repeat)
  | ({ ink: Spot; length: number; of?: (typeof INKS)[number] } & Repeat);
export type Cover = { color: Colour; shows: string; draw: Part[] };

// ── Colour ───────────────────────────────────────────────────────────────────

/** An oklch colour as sRGB hex, clipped to what a screen can show. */
export function hex([l, c, h]: Lch): string {
  const lightness = Math.min(1, Math.max(0, l));
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const short = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
  return `#${linear
    .map((value) => {
      const channel = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055;
      return Math.round(Math.min(1, Math.max(0, channel)) * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
}

/** The cover's colour at another lightness, with its strength scaled. */
const tint = ([, c, h]: Lch, l: number, scale: number): Lch => [l, c * scale, h];
const shade = ([l, c, h]: Lch, change: (lightness: number) => number): Lch => [change(l), c, h];

function materials(base: Lch, colour: Colour): Record<Exclude<Material, 'outside'>, Lch> {
  return {
    bright: tint(base, 0.68, 0.9),
    light: tint(base, 0.78, 0.66),
    deep: tint(base, 0.48, 0.55),
    white: SILVER,
    grey: [0.5, SILVER[1], SILVER[2]],
    // An orange warning would be lost on an orange or a red cover.
    alert: colour === 'orange' || colour === 'red' ? ALERT_ON_ORANGE : ALERT,
  };
}

// ── The plane ────────────────────────────────────────────────────────────────

/** Pixels up for one step up; a step along the plane is this wide and half as high. */
const UNIT = 51.6;
const ORIGIN = { x: 548, y: 84 };

export function project(a: number, b: number, up = 0): { x: number; y: number } {
  return { x: ORIGIN.x + UNIT * (a - b), y: ORIGIN.y + (UNIT / 2) * (a + b) - up * UNIT };
}

const round = (value: number): number => Math.round(value * 10) / 10;
const point = ([a = 0, b = 0, up = 0]: Spot): string => {
  const { x, y } = project(a, b, up);
  return `${round(x)},${round(y)}`;
};

function blockSvg([a = 0, b = 0, up = 0]: Spot, [w = 0, d = 0, h = 0]: Spot, base: Lch, pale: boolean): string {
  const top = up + h;
  const face = (corners: Spot[], fill: Lch, stroke = ''): string =>
    `<polygon points="${corners.map(point).join(' ')}" fill="${hex(fill)}"${stroke}/>`;
  const edge = ` stroke="${hex(shade(base, (l) => l + 0.13))}" stroke-width="2.4" stroke-linejoin="round"`;
  return (
    face([[a, b + d, top], [a + w, b + d, top], [a + w, b + d, up], [a, b + d, up]], shade(base, (l) => l * 0.84)) +
    face([[a + w, b, top], [a + w, b + d, top], [a + w, b + d, up], [a + w, b, up]], shade(base, (l) => l * 0.64)) +
    face(
      [[a, b, top], [a + w, b, top], [a + w, b + d, top], [a, b + d, top]],
      shade(base, (l) => l + (pale ? 0.03 : 0.08)),
      pale ? '' : edge,
    )
  );
}

/** Something Musher does not run: its outline, dashed, and nothing inside it. */
function outsideSvg([a = 0, b = 0, up = 0]: Spot, [w = 0, d = 0, h = 0]: Spot, line: Lch): string {
  const top = up + h;
  const corners: Spot[] = [[a, b, top], [a + w, b, top], [a + w, b, up], [a + w, b + d, up], [a, b + d, up], [a, b + d, top]];
  return `<polygon points="${corners.map(point).join(' ')}" fill="none" stroke="${hex(line)}" stroke-width="4" stroke-linejoin="round" stroke-dasharray="3 11" stroke-linecap="round"/>`;
}

function lineSvg(through: readonly Spot[], stroke: Lch, width: number, extra = ''): string {
  return `<polyline points="${through.map(point).join(' ')}" fill="none" stroke="${hex(stroke)}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
}

// ── The ground ───────────────────────────────────────────────────────────────

/** A small seeded generator (mulberry32): the same numbers for the same seed. */
function generator(seed: string): () => number {
  let state = 0;
  for (const char of seed) state = (Math.imul(state, 31) + (char.codePointAt(0) ?? 0)) | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Low-poly ground: a grid nudged out of line and cut into triangles, a shade each. */
function groundSvg(seed: string, base: Lch): string {
  const next = generator(seed);
  const [columns, rows] = [8, 6];
  const nudged = (index: number, count: number, extent: number): number => {
    const step = extent / count;
    const edge = index === 0 || index === count;
    return round(index * step + (edge ? 0 : (next() - 0.5) * 0.64 * step));
  };
  const grid = Array.from({ length: rows + 1 }, (_, row) =>
    Array.from({ length: columns + 1 }, (_unused, column) => `${nudged(column, columns, COVER_WIDTH)},${nudged(row, rows, COVER_HEIGHT)}`),
  );
  const corner = (row: number, column: number): string => grid[row]?.[column] ?? '';
  let out = '';
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const [a, b, c, d] = [corner(row, column), corner(row, column + 1), corner(row + 1, column + 1), corner(row + 1, column)];
      for (const triangle of next() < 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]]) {
        const fill = hex(tint(base, 0.3 + Math.floor(next() * 6) * 0.017, 0.42));
        out += `<polygon points="${triangle.join(' ')}" fill="${fill}" stroke="${fill}" stroke-width="1.8"/>`;
      }
    }
  }
  return out;
}

// ── The picture ──────────────────────────────────────────────────────────────

const moved = (spot: Spot, step: Spot, times: number): Spot => [0, 1, 2].map((i) => (spot[i] ?? 0) + (step[i] ?? 0) * times);

function partSvg(part: Part, times: number, base: Lch, colour: Colour): string {
  const step = part.step ?? [];
  if ('block' in part) {
    const at = moved(part.block, step, times);
    const of = part.of ?? 'bright';
    if (of === 'outside') return outsideSvg(at, part.size, tint(base, 0.8, 0.5));
    return blockSvg(at, part.size, materials(base, colour)[of], of === 'white');
  }
  if ('wire' in part) {
    const through = part.wire.map((spot) => moved(spot, step, times));
    return lineSvg(through, tint(base, 0.66, 0.6), 5.4, part.dashed === true ? ' stroke-dasharray="3 14"' : '');
  }
  const [a = 0, b = 0, up = 0] = moved(part.ink, step, times);
  const strokes = { dark: [0.45, 0.04, 252.9], soft: [0.7, 0.03, 252.9], colour: tint(base, 0.72, 0.4) } as const;
  return lineSvg([[a, b, up], [a + part.length, b, up]], strokes[part.of ?? 'dark'], 6);
}

export function coverSvg(cover: Cover, seed: string): string {
  const base = COLOURS[cover.color];
  const slab =
    blockSvg([-0.2, -0.2, -0.62], [8.4, 6.4, 0.2], tint(base, 0.16, 0.22), true) +
    blockSvg([0, 0, -0.4], [8, 6, 0.4], tint(base, 0.23, 0.24), true) +
    `<polygon points="${[[0, 0], [8, 0], [8, 6], [0, 6]].map(point).join(' ')}" fill="none" stroke="${hex(tint(base, 0.72, 0.35))}" stroke-width="3" stroke-linejoin="round"/>`;
  const drawn = cover.draw
    .flatMap((part) => Array.from({ length: part.repeat ?? 1 }, (_, times) => partSvg(part, times, base, cover.color)))
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${COVER_WIDTH}" height="${COVER_HEIGHT}" viewBox="0 0 ${COVER_WIDTH} ${COVER_HEIGHT}">${groundSvg(seed, base)}${slab}${drawn}</svg>`;
}

export function renderCover(cover: Cover, seed: string): Buffer {
  return Buffer.from(new Resvg(coverSvg(cover, seed), { font: { loadSystemFonts: false } }).render().asPng());
}

// ── The design file ──────────────────────────────────────────────────────────

const isSpot = (value: unknown, least: number): value is number[] =>
  Array.isArray(value) && value.length >= least && value.length <= 3 && value.every((n) => typeof n === 'number');

/** Everything wrong with a design, in words that say what to change. Empty when it is sound. */
export function coverProblems(value: unknown): string[] {
  const cover = value as Partial<Cover> | null;
  if (cover === null || typeof cover !== 'object') return ['the file is empty'];
  const out: string[] = [];
  for (const key of Object.keys(cover)) if (!['color', 'shows', 'draw'].includes(key)) out.push(`unknown field "${key}"`);
  if (!Object.hasOwn(COLOURS, cover.color ?? '')) out.push(`color must be one of ${Object.keys(COLOURS).join(', ')}`);
  if (typeof cover.shows !== 'string' || cover.shows.length < 20 || cover.shows.length > 120) out.push('shows must say what the picture means, in 20 to 120 characters');
  if (!Array.isArray(cover.draw) || cover.draw.length === 0) return [...out, 'draw needs at least one part'];
  if (cover.draw.length > MAX_PARTS) out.push(`${cover.draw.length} parts, over ${MAX_PARTS}: a card shows it at 280 px wide`);
  cover.draw.forEach((part, index) => {
    const at = `draw[${index}]`;
    const kinds = ['block', 'wire', 'ink'].filter((kind) => Object.hasOwn(part, kind));
    if (kinds.length !== 1) return void out.push(`${at}: name one of block, wire or ink`);
    if ((part.repeat ?? 1) > 1 && !isSpot(part.step, 2)) return void out.push(`${at}: repeat needs a step, as [a, b] or [a, b, up]`);
    const corners: Spot[] = [];
    if ('block' in part) {
      if (!isSpot(part.block, 2) || !isSpot(part.size, 3)) return void out.push(`${at}: block is [a, b] or [a, b, up], and size is [a, b, up]`);
      if (part.of !== undefined && !MATERIALS.includes(part.of)) out.push(`${at}: of must be one of ${MATERIALS.join(', ')}`);
      corners.push(part.block, part.size.map((n, i) => n + (part.block[i] ?? 0)));
    } else if ('wire' in part) {
      if (!Array.isArray(part.wire) || part.wire.length < 2 || !part.wire.every((spot) => isSpot(spot, 2))) return void out.push(`${at}: wire is a list of two or more [a, b]`);
      corners.push(...part.wire);
    } else {
      if (!isSpot(part.ink, 2) || typeof part.length !== 'number') return void out.push(`${at}: ink is [a, b] or [a, b, up], with a length`);
      if (part.of !== undefined && !INKS.includes(part.of)) out.push(`${at}: of must be one of ${INKS.join(', ')}`);
      corners.push(part.ink, [(part.ink[0] ?? 0) + part.length, part.ink[1] ?? 0, part.ink[2] ?? 0]);
    }
    const last = (part.repeat ?? 1) - 1;
    for (const corner of corners.flatMap((spot) => [spot, moved(spot, part.step ?? [], last)])) {
      const [a = 0, b = 0, up = 0] = corner;
      const off = 1e-6;
      if (a < -off || a > SLAB.a + off || b < -off || b > SLAB.b + off) out.push(`${at}: (${round(a)}, ${round(b)}) is off the slab, which is ${SLAB.a} by ${SLAB.b}`);
      if (up < -off || up > MAX_HEIGHT + off) out.push(`${at}: ${round(up)} up, outside 0 to ${MAX_HEIGHT}`);
    }
  });
  return [...new Set(out)];
}

export function readCover(root: string): Cover | null {
  const file = path.join(path.dirname(root), COVER_SOURCE);
  if (!fs.existsSync(file)) return null;
  const value: unknown = YAML.parse(fs.readFileSync(file, 'utf8'));
  const problems = coverProblems(value);
  if (problems.length > 0) throw new Error(`${file}:\n  ${problems.join('\n  ')}`);
  return value as Cover;
}
