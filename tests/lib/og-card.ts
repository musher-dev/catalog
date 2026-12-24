/**
 * The social preview card each listing's `ogImage` names (listing v2 §5): a
 * 1200 x 630 PNG drawn from the listing's icon, `displayName` and `summary`.
 *
 * Cards are generated, never hand-drawn (#20), so they are rebuilt from the
 * listing with `task og:build` and `og-cards.test.ts` fails when a committed
 * card differs from what its listing draws now.
 *
 * The output must be the same bytes on every machine, or that test would fail
 * on CI for a card built on a developer's machine. So nothing here reads the
 * system: the rasteriser is resvg (pure Rust, `@resvg/resvg-js`) with system
 * fonts off, and the one typeface is Inter, read from the TTF files of the
 * `@expo-google-fonts/inter` dev dependency. Text is wrapped by the advance
 * widths in those same files, read below, so the wrap never depends on a
 * font the machine happens to have.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { Resvg } from '@resvg/resvg-js';

export const OG_FILE = 'media/og.png';
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
/** LIST-MEDIA-004: the social preview image is at most 300 KiB. */
export const OG_MAX_BYTES = 307_200;

const require = createRequire(import.meta.url);
const INTER_DIR = path.dirname(require.resolve('@expo-google-fonts/inter/package.json'));
const FONT_FILES = {
  regular: path.join(INTER_DIR, '400Regular', 'Inter_400Regular.ttf'),
  semibold: path.join(INTER_DIR, '600SemiBold', 'Inter_600SemiBold.ttf'),
  bold: path.join(INTER_DIR, '700Bold', 'Inter_700Bold.ttf'),
};

/** Layout, in pixels of the 1200 x 630 card. */
const MARGIN = 80;
const TILE = 232;
const TILE_RADIUS = 44;
const ICON = 176;
const GAP = 64;
const NAME_SIZE = 68;
const NAME_MIN_SIZE = 44;
const SUMMARY_SIZE = 30;
const SUMMARY_LEADING = 42;
const SUMMARY_LINES = 3;
const NAME_TO_SUMMARY = 28;

/** Deterministic faint stars: fixed positions, so every card shares one sky. */
const STARS: [number, number, number, number][] = [
  [64, 52, 1.6, 0.55], [212, 118, 1.1, 0.35], [395, 40, 1.4, 0.45], [530, 96, 1.0, 0.3],
  [688, 34, 1.8, 0.5], [842, 88, 1.2, 0.35], [1004, 46, 1.5, 0.5], [1140, 120, 1.1, 0.3],
  [1096, 236, 1.3, 0.4], [1168, 352, 1.0, 0.3], [1058, 470, 1.6, 0.45], [36, 300, 1.1, 0.3],
  [118, 560, 1.4, 0.4], [302, 596, 1.0, 0.3], [476, 556, 1.3, 0.35], [640, 604, 1.1, 0.3],
  [812, 566, 1.5, 0.4], [930, 610, 1.0, 0.3], [760, 170, 0.9, 0.25], [968, 186, 1.2, 0.3],
];

export type CardInput = { displayName: string; summary: string; icon: Buffer | null };

/** Advance widths of one TTF, read from its `cmap` (format 4) and `hmtx` tables. */
class Metrics {
  private readonly unitsPerEm: number;
  private readonly advances: number[];
  private readonly glyphs = new Map<number, number>();

  constructor(file: string) {
    const font = fs.readFileSync(file);
    const tables = new Map<string, number>();
    const count = font.readUInt16BE(4);
    for (let i = 0; i < count; i += 1) {
      const record = 12 + i * 16;
      tables.set(font.toString('latin1', record, record + 4), font.readUInt32BE(record + 8));
    }
    const at = (tag: string): number => {
      const offset = tables.get(tag);
      if (offset === undefined) throw new Error(`${file}: no ${tag} table`);
      return offset;
    };
    this.unitsPerEm = font.readUInt16BE(at('head') + 18);
    const longMetrics = font.readUInt16BE(at('hhea') + 34);
    const glyphCount = font.readUInt16BE(at('maxp') + 4);
    const hmtx = at('hmtx');
    this.advances = [];
    for (let glyph = 0; glyph < glyphCount; glyph += 1) {
      this.advances.push(font.readUInt16BE(hmtx + Math.min(glyph, longMetrics - 1) * 4));
    }
    const cmap = at('cmap');
    let subtable = -1;
    for (let i = 0; i < font.readUInt16BE(cmap + 2); i += 1) {
      const record = cmap + 4 + i * 8;
      const offset = cmap + font.readUInt32BE(record + 4);
      if (font.readUInt16BE(record) === 3 && font.readUInt16BE(record + 2) === 1 && font.readUInt16BE(offset) === 4) {
        subtable = offset;
      }
    }
    if (subtable < 0) throw new Error(`${file}: no Unicode BMP cmap`);
    const segments = font.readUInt16BE(subtable + 6) / 2;
    const ends = subtable + 14;
    const starts = ends + segments * 2 + 2;
    const deltas = starts + segments * 2;
    const rangeOffsets = deltas + segments * 2;
    for (let s = 0; s < segments; s += 1) {
      const end = font.readUInt16BE(ends + s * 2);
      const start = font.readUInt16BE(starts + s * 2);
      const delta = font.readInt16BE(deltas + s * 2);
      const rangeOffset = font.readUInt16BE(rangeOffsets + s * 2);
      for (let code = start; code <= end && code !== 0xffff; code += 1) {
        let glyph: number;
        if (rangeOffset === 0) {
          glyph = (code + delta) & 0xffff;
        } else {
          const address = rangeOffsets + s * 2 + rangeOffset + (code - start) * 2;
          const raw = font.readUInt16BE(address);
          glyph = raw === 0 ? 0 : (raw + delta) & 0xffff;
        }
        this.glyphs.set(code, glyph);
      }
    }
  }

  /** Width of `text` at `size` px. Kerning is ignored, which only overestimates. */
  width(text: string, size: number): number {
    let units = 0;
    for (const char of text) units += this.advances[this.glyphs.get(char.codePointAt(0) ?? 0) ?? 0] ?? 0;
    return (units * size) / this.unitsPerEm;
  }
}

let metrics: { bold: Metrics; regular: Metrics } | undefined;
function fonts(): { bold: Metrics; regular: Metrics } {
  metrics ??= { bold: new Metrics(FONT_FILES.bold), regular: new Metrics(FONT_FILES.regular) };
  return metrics;
}

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Greedy word wrap into at most `lines` lines; the last line ends in an ellipsis when text is left over. */
export function wrap(text: string, maxWidth: number, size: number, lines: number): string[] {
  const { regular } = fonts();
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = '';
  let index = 0;
  for (; index < words.length; index += 1) {
    const word = words[index] as string;
    const candidate = line === '' ? word : `${line} ${word}`;
    if (regular.width(candidate, size) <= maxWidth || line === '') {
      line = candidate;
      continue;
    }
    out.push(line);
    line = word;
    if (out.length === lines) break;
  }
  if (out.length < lines && line !== '') {
    out.push(line);
    index = words.length;
  }
  if (index < words.length) {
    let last = out[lines - 1] as string;
    while (last.includes(' ') && regular.width(`${last}…`, size) > maxWidth) last = last.slice(0, last.lastIndexOf(' '));
    out[lines - 1] = `${last.replace(/[,;:.]$/, '')}…`;
  }
  return out;
}

/** The card's SVG: the background, the icon tile, the name, the wrapped summary and the wordmark. */
export function cardSVG({ displayName, summary, icon }: CardInput): string {
  const { bold } = fonts();
  const textX = icon ? MARGIN + TILE + GAP : MARGIN;
  const textWidth = OG_WIDTH - MARGIN - textX;
  const nameSize = Math.max(NAME_MIN_SIZE, Math.min(NAME_SIZE, Math.floor((NAME_SIZE * textWidth) / bold.width(displayName, NAME_SIZE))));
  const lines = wrap(summary.replace(/\s+/g, ' ').trim(), textWidth, SUMMARY_SIZE, SUMMARY_LINES);
  const block = nameSize + NAME_TO_SUMMARY + lines.length * SUMMARY_LEADING;
  const top = Math.round((OG_HEIGHT - block) / 2);
  const nameBaseline = top + Math.round(nameSize * 0.8);
  const firstLine = nameBaseline + NAME_TO_SUMMARY + SUMMARY_LEADING;
  const tileY = Math.round((OG_HEIGHT - TILE) / 2);
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">`,
    '<defs><linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">',
    '<stop offset="0" stop-color="#0B1020"/><stop offset="1" stop-color="#141B34"/>',
    '</linearGradient></defs>',
    `<rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#sky)"/>`,
    ...STARS.map(([x, y, r, o]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFFFFF" fill-opacity="${o}"/>`),
  ];
  if (icon) {
    const inset = (TILE - ICON) / 2;
    parts.push(
      `<rect x="${MARGIN}" y="${tileY}" width="${TILE}" height="${TILE}" rx="${TILE_RADIUS}" fill="#F4F6FB"/>`,
      `<image x="${MARGIN + inset}" y="${tileY + inset}" width="${ICON}" height="${ICON}" preserveAspectRatio="xMidYMid meet" ` +
        `href="data:image/png;base64,${icon.toString('base64')}"/>`,
    );
  }
  parts.push(
    `<text x="${textX}" y="${nameBaseline}" font-family="Inter" font-weight="700" font-size="${nameSize}" fill="#FFFFFF">${escape(displayName)}</text>`,
    ...lines.map(
      (line, i) =>
        `<text x="${textX}" y="${firstLine + i * SUMMARY_LEADING}" font-family="Inter" font-weight="400" font-size="${SUMMARY_SIZE}" fill="#C9D1E8">${escape(line)}</text>`,
    ),
    `<text x="${OG_WIDTH - MARGIN + 24}" y="${OG_HEIGHT - 40}" text-anchor="end" font-family="Inter" font-weight="600" font-size="24" fill="#8A93B2">Musher</text>`,
    '</svg>',
  );
  return parts.join('\n');
}

/** The card as PNG bytes: the same input always gives the same bytes. */
export function renderCard(input: CardInput): Buffer {
  const resvg = new Resvg(cardSVG(input), {
    font: { loadSystemFonts: false, fontFiles: Object.values(FONT_FILES), defaultFontFamily: 'Inter' },
    fitTo: { mode: 'original' },
    shapeRendering: 2,
    textRendering: 1,
    imageRendering: 0,
  });
  return resvg.render().asPng();
}

/** The card an item's listing draws now, from its `displayName`, `summary` and `icon`. */
export function cardFor(root: string, spec: { displayName?: string; summary?: string; icon?: string }): Buffer {
  return renderCard({
    displayName: spec.displayName ?? '',
    summary: spec.summary ?? '',
    icon: spec.icon ? fs.readFileSync(path.join(root, spec.icon)) : null,
  });
}
