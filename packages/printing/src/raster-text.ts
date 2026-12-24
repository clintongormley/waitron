import { inflateRawSync } from "node:zlib";
import { ENLARGED_GLYPHS, GLYPH_HEIGHT, GLYPH_WIDTH, GLYPHS } from "./glyphs.js";
import { SETTING_WIDTHS, gridForWidth, type TextGrid } from "./layout.js";
import { glyphRows, prepareText } from "./text.js";

/**
 * A regular or bold line of text is one image this many dots tall; a double-size one is twice it
 * ({@link textBandHeight}).
 */
export const TEXT_BAND_HEIGHT = GLYPH_HEIGHT;

export type Alignment = "left" | "center" | "right";

export interface TextStyle {
  bold?: boolean;
  double?: boolean;
}

export function textBandHeight(style: TextStyle = {}): number {
  return style.double === true ? TEXT_BAND_HEIGHT * 2 : TEXT_BAND_HEIGHT;
}

/** One dot heavier: the row ORed with itself one dot to the right, kept inside its cell. */
function embolden(row: number): number {
  return (row | (row >> 1)) & 0xfff;
}

/**
 * The regular enlarged letters by how many times larger they are, then by character: each a cell's
 * dots row by row, a byte each, 1 inked.
 */
const ENLARGED: ReadonlyMap<number, ReadonlyMap<string, Uint8Array>> = (() => {
  const packed = inflateRawSync(Buffer.from(ENLARGED_GLYPHS, "base64"));
  const dots = new Uint8Array(packed.length * 8);
  for (let i = 0; i < dots.length; i++) dots[i] = (packed[i >> 3]! >> (7 - (i & 7))) & 1;
  const characters = GLYPHS.map(([codePoint]) => String.fromCodePoint(codePoint));
  let at = 0;
  return new Map(
    [2, 3, 4, 5, 6, 7, 8].map((scale) => {
      const size = GLYPH_WIDTH * scale * GLYPH_HEIGHT * scale;
      const drawn = scale === 2 ? characters : [..."0123456789"];
      return [scale, new Map(drawn.map((ch) => [ch, dots.subarray(at, (at += size))]))];
    }),
  );
})();

/** As {@link embolden}, by up to `scale` dots, for an enlarged letter. */
function emboldenEnlarged(dots: Uint8Array, scale: number): Uint8Array {
  let inkEnd = 0;
  return dots.map((dot, i) => {
    if (i % (GLYPH_WIDTH * scale) === 0) inkEnd = i;
    if (dot === 1) inkEnd = i + scale + 1;
    return i < inkEnd ? 1 : 0;
  });
}

/** Whether a letter's cell has ink at dot `x` of row `y`. */
function inkOf(ch: string, bold: boolean, scale: number): (x: number, y: number) => boolean {
  if (scale === 1) {
    const rows = bold ? glyphRows(ch)!.map(embolden) : glyphRows(ch)!;
    return (x, y) => (rows[y]! & (0x800 >> x)) !== 0;
  }
  const regular = ENLARGED.get(scale)!.get(ch)!;
  const dots = bold ? emboldenEnlarged(regular, scale) : regular;
  return (x, y) => dots[y * GLYPH_WIDTH * scale + x] === 1;
}

/**
 * The rows of a {@link textBandHeight}-dot image `grid.widthDots` wide holding `text` in whole grid
 * cells, packed as `GS v 0` expects: `ceil(widthDots / 8)` bytes a row, the leftmost dot in a
 * byte's top bit, a set bit printing. A double line draws each letter from its picture at that size,
 * over half as many cells from the same first dot. Text past the last cell is not drawn. The width
 * must be a whole number of bytes: `GS v 0` states a width in bytes, so any other would come back
 * wider and on another grid.
 */
export function drawTextBand(
  text: string,
  grid: TextGrid,
  align: Alignment = "left",
  style: TextStyle = {},
): Uint8Array {
  return drawScaledBand(text, grid, align, style, style.double === true ? 2 : 1);
}

function numberGrid(widthDots: number, digits: number, scale: number): TextGrid {
  const columns = digits * scale;
  return { widthDots, columns, offsetDots: Math.floor((widthDots - columns * GLYPH_WIDTH) / 2) };
}

export function collectionNumberRaster(orderNumber: number, widthDots: number) {
  const digits = String(orderNumber);
  const scale = Math.min(8, Math.floor(widthDots / (GLYPH_WIDTH * digits.length)));
  const grid = numberGrid(widthDots, digits.length, scale);
  return {
    widthDots,
    heightDots: TEXT_BAND_HEIGHT * scale,
    bits: drawScaledBand(digits, grid, "left", { bold: true }, scale),
  };
}

function drawScaledBand(
  text: string,
  grid: TextGrid,
  align: Alignment,
  style: TextStyle,
  scale: number,
): Uint8Array {
  if (grid.widthDots % 8 !== 0) {
    throw new RangeError(
      `a text band's width must be a whole number of bytes, got ${grid.widthDots}`,
    );
  }
  const height = TEXT_BAND_HEIGHT * scale;
  const cells = Math.floor(grid.columns / scale);
  const stride = grid.widthDots / 8;
  const data = new Uint8Array(stride * height);
  const characters = [...prepareText(text)].slice(0, cells);
  const free = cells - characters.length;
  const firstCell = align === "center" ? Math.floor(free / 2) : align === "right" ? free : 0;
  characters.forEach((ch, i) => {
    const inked = inkOf(ch, style.bold === true, scale);
    const width = GLYPH_WIDTH * scale;
    const left = grid.offsetDots + (firstCell + i) * width;
    for (let y = 0; y < height; y++) {
      for (let dx = 0; dx < width; dx++) {
        if (!inked(dx, y)) continue;
        const x = left + dx;
        data[y * stride + (x >> 3)]! |= 0x80 >> (x & 7);
      }
    }
  });
  return data;
}

/** A rule's bar is this many dots thick, centred in a {@link TEXT_BAND_HEIGHT}-dot band. */
const RULE_THICKNESS = 2;

/**
 * A {@link TEXT_BAND_HEIGHT}-dot band `grid.widthDots` wide, packed as {@link drawTextBand}'s,
 * holding a solid bar {@link RULE_THICKNESS} dots thick across the grid's cells, where text sits,
 * centred top to bottom.
 */
export function drawRuleBand(grid: TextGrid): Uint8Array {
  const stride = Math.ceil(grid.widthDots / 8);
  const data = new Uint8Array(stride * TEXT_BAND_HEIGHT);
  const top = (TEXT_BAND_HEIGHT - RULE_THICKNESS) / 2;
  const end = grid.offsetDots + grid.columns * GLYPH_WIDTH;
  for (let y = top; y < top + RULE_THICKNESS; y++) {
    for (let x = grid.offsetDots; x < end; x++) data[y * stride + (x >> 3)]! |= 0x80 >> (x & 7);
  }
  return data;
}

const RULE_BANDS: ReadonlyMap<number, Uint8Array> = new Map(
  SETTING_WIDTHS.map(({ widthDots }) => [widthDots, drawRuleBand(gridForWidth(widthDots))]),
);

/** The {@link drawRuleBand} band of `widthDots`' grid, drawn once for each printer setting's width. */
export function ruleBandFor(widthDots: number): Uint8Array {
  return RULE_BANDS.get(widthDots) ?? drawRuleBand(gridForWidth(widthDots));
}

function glyphPictures(): [string, number[]][] {
  return GLYPHS.map(([codePoint, hex]) => [
    String.fromCodePoint(codePoint),
    Array.from({ length: GLYPH_HEIGHT }, (_, y) => parseInt(hex.slice(y * 3, y * 3 + 3), 16)),
  ]);
}

/** Glyphs keyed by their rows, one character a row; the lowest code point wins between identical ones. */
const BY_PICTURE: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [ch, rows] of glyphPictures()) {
    const key = String.fromCharCode(...rows);
    if (!map.has(key)) map.set(key, ch);
  }
  return map;
})();

/** As {@link BY_PICTURE} for bold glyphs, leaving out those bold leaves unchanged. */
const BY_BOLD_PICTURE: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const [ch, rows] of glyphPictures()) {
    const regular = String.fromCharCode(...rows);
    const key = String.fromCharCode(...rows.map(embolden));
    if (key !== regular && !map.has(key)) map.set(key, ch);
  }
  return map;
})();

/** True when any of dots `from` to `to` (exclusive) is set in the row starting at byte `row`. */
function inkBetween(data: Uint8Array, row: number, from: number, to: number): boolean {
  for (let x = from; x < to;) {
    const bit = x & 7;
    const n = Math.min(8 - bit, to - x);
    if (data[row + (x >> 3)]! & ((0xff >> bit) & (0xff << (8 - bit - n)))) return true;
    x += n;
  }
  return false;
}

/**
 * Ordinary lines use the printer's text grid and retain leading spaces. Enlarged collection
 * numbers use a centred grid and return just the digits. A rule reads as a row of dashes.
 * Return undefined for an unrecognised image so a preview can keep it as a picture.
 */
export function readRasterText(
  widthDots: number,
  heightDots: number,
  data: Uint8Array,
): string | undefined {
  const stride = Math.ceil(widthDots / 8);
  if (data.length !== stride * heightDots) return undefined;
  if (heightDots === TEXT_BAND_HEIGHT) {
    if (ruleBandFor(widthDots).every((byte, i) => byte === data[i])) {
      return "-".repeat(gridForWidth(widthDots).columns);
    }
    return readLine(widthDots, stride, data);
  }
  const scale = heightDots / TEXT_BAND_HEIGHT;
  if (scale === 2 && widthDots % 8 === 0) {
    const line = readScaledLine(gridForWidth(widthDots), stride, data, scale);
    if (line !== undefined) return line;
  }
  if (Number.isInteger(scale) && scale >= 2 && scale <= 8 && widthDots % 8 === 0) {
    const cells = Math.floor(widthDots / (GLYPH_WIDTH * scale));
    // A centred number starts on one of two grids, depending on whether its length is even or odd.
    for (const count of [cells, cells - 1]) {
      if (count < 1) break;
      const line = readScaledLine(numberGrid(widthDots, count, scale), stride, data, scale);
      if (line !== undefined && /^ *[0-9]+$/.test(line)) return line.trimStart();
    }
  }
  return undefined;
}

/** True when a row has ink left of dot `from` or from dot `to` on. */
function inkOutside(
  data: Uint8Array,
  stride: number,
  widthDots: number,
  from: number,
  to: number,
): boolean {
  for (let row = 0; row < data.length; row += stride) {
    if (inkBetween(data, row, 0, from) || inkBetween(data, row, to, widthDots)) return true;
  }
  return false;
}

function readLine(widthDots: number, stride: number, data: Uint8Array): string | undefined {
  const grid = gridForWidth(widthDots);
  const gridEnd = grid.offsetDots + grid.columns * GLYPH_WIDTH;
  if (inkOutside(data, stride, widthDots, grid.offsetDots, gridEnd)) return undefined;
  const rows: number[] = new Array<number>(TEXT_BAND_HEIGHT);
  let text = "";
  for (let cell = 0; cell < grid.columns; cell++) {
    const left = grid.offsetDots + cell * GLYPH_WIDTH;
    const byte = left >> 3;
    const shift = 24 - GLYPH_WIDTH - (left & 7);
    let ink = 0;
    for (let y = 0, row = byte; y < TEXT_BAND_HEIGHT; y++, row += stride) {
      // A cell's 12 dots span two or three bytes of its row; a third byte past the band reads as 0.
      const bits = (data[row]! << 16) | (data[row + 1]! << 8) | (data[row + 2] ?? 0);
      rows[y] = (bits >> shift) & 0xfff;
      ink |= rows[y]!;
    }
    if (ink === 0) {
      text += " ";
      continue;
    }
    const key = String.fromCharCode(...rows);
    const found = BY_PICTURE.get(key) ?? BY_BOLD_PICTURE.get(key);
    if (found === undefined) return undefined;
    text += found;
  }
  return text.trimEnd();
}

const pictureKey = (dots: Uint8Array): string => Buffer.from(dots).toString("latin1");

const enlargedReaders = new Map<number, ReadonlyMap<string, string>>();

/** The character each picture at `scale` draws: regular before bold, then the lowest code point. */
function enlargedReader(scale: number): ReadonlyMap<string, string> {
  let reader = enlargedReaders.get(scale);
  if (reader === undefined) {
    const regular = [...ENLARGED.get(scale)!];
    const bold = regular.map(([ch, dots]) => [ch, emboldenEnlarged(dots, scale)] as const);
    // A later entry replaces an earlier one, so the picture to prefer goes in last.
    reader = new Map([...regular, ...bold].reverse().map(([ch, dots]) => [pictureKey(dots), ch]));
    enlargedReaders.set(scale, reader);
  }
  return reader;
}

function readScaledLine(
  grid: TextGrid,
  stride: number,
  data: Uint8Array,
  scale: number,
): string | undefined {
  const cells = Math.floor(grid.columns / scale);
  const width = GLYPH_WIDTH * scale;
  const end = grid.offsetDots + cells * width;
  if (inkOutside(data, stride, grid.widthDots, grid.offsetDots, end)) return undefined;
  const dots = new Uint8Array(width * TEXT_BAND_HEIGHT * scale);
  let text = "";
  for (let left = grid.offsetDots; left < end; left += width) {
    for (let i = 0; i < dots.length; i++) {
      const x = left + (i % width);
      dots[i] = (data[Math.floor(i / width) * stride + (x >> 3)]! >> (7 - (x & 7))) & 1;
    }
    const found = dots.includes(1) ? enlargedReader(scale).get(pictureKey(dots)) : " ";
    if (found === undefined) return undefined;
    text += found;
  }
  return text.trimEnd();
}
