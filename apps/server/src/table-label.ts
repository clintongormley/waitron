import {
  esc,
  prepareText,
  safeWidthDots,
  textGrid,
  type EscSetting,
  type MonoRaster,
} from "@waitron/printing";
import { printLabelQr } from "./equipment-label.js";
import { invoiceBoldFont } from "./invoice-font.js";
import { wrapInvoiceText } from "./invoice-page.js";

/** In dots: how tall a capital is, how tall its line is, and the row of the line it stands on. */
const WORDS = { capital: 18, height: 30, baseline: 24 };
const TABLE_NAME = { capital: 35, height: 60, baseline: 48 };
const TABLE_NUMBER = { capital: 71, height: 73, baseline: 72 };

/**
 * One label per table, in order. Call it outside any transaction: drawing must not hold the write
 * lock.
 */
export async function drawTableLabels(
  printer: EscSetting,
  sheet: { venueName: string; note: string; tables: readonly { label: string; code: string }[] },
  origin: string,
): Promise<Uint8Array[]> {
  const heading = await drawText(printer, sheet.venueName, WORDS, { above: 16 });
  const note = await drawText(printer, sheet.note, WORDS, { above: 24, below: 8 });
  return Promise.all(
    sheet.tables.map(async ({ label, code }) => {
      const style = /^(0|[1-9]\d*)$/.test(label) ? TABLE_NUMBER : TABLE_NAME;
      const name = await drawText(printer, label, style);
      const b = esc(printer).init().printArea(heading.widthDots).align("center").bitmap(heading);
      printLabelQr(b, printer, `${origin}/_order/t/${code}`);
      return b.bitmap(name).bitmap(note).feedAndCut().bytes();
    }),
  );
}

/** `text`, with a control character or one the font lacks replaced as a receipt replaces it. */
function drawable(text: string): string {
  const font = invoiceBoldFont();
  const keep = (character: string) =>
    !/\p{Cc}/u.test(character) && font.hasGlyphForCodePoint(character.codePointAt(0)!);
  return Array.from(text.normalize("NFC"), (character) =>
    keep(character) ? character : prepareText(character),
  ).join("");
}

/** `text` wrapped and centred in one picture, with `above` and `below` blank rows. */
async function drawText(
  printer: EscSetting,
  text: string,
  { capital, height, baseline }: typeof WORDS,
  { above = 0, below = 0 } = {},
): Promise<MonoRaster> {
  const { default: sharp } = await import("sharp");
  const { widthDots } = textGrid(printer.paperWidth, printer.resolution);
  const font = invoiceBoldFont();
  const scale = capital / font.capHeight;
  const size = scale * font.unitsPerEm;
  const lines = wrapInvoiceText(drawable(text), safeWidthDots(printer.paperWidth), size, "bold");
  const runs = (lines.length ? lines : [""]).map((line) => font.layout(line));
  // Most text fits its lines; stacked accents and deep tails need more rows above and below.
  const inkAbove = Math.round(runs[0]!.bbox.maxY * scale);
  const inkBelow = Math.round(-runs.at(-1)!.bbox.minY * scale);
  const firstBaseline = Math.max(above + baseline, inkAbove);
  const lastBaseline = firstBaseline + (runs.length - 1) * height;
  const heightDots = lastBaseline + Math.max(height - baseline + below, inkBelow);
  const drawn = runs.map(({ glyphs, positions, advanceWidth }, row) => {
    let x = -advanceWidth / 2;
    const paths = glyphs.map((glyph, i) => {
      const { xOffset, yOffset, xAdvance } = positions[i]!;
      const at = `translate(${x + xOffset} ${yOffset})`;
      x += xAdvance;
      return `<path transform="${at}" d="${glyph.path.toSVG()}"/>`;
    });
    const at = `translate(${widthDots / 2} ${firstBaseline + row * height})`;
    return `<g transform="${at} scale(${scale} ${-scale})">${paths.join("")}</g>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthDots}" height="${heightDots}"><rect width="100%" height="100%" fill="white"/>${drawn.join("")}</svg>`;
  const pixels = await sharp(Buffer.from(svg)).greyscale().removeAlpha().raw().toBuffer();
  const bits = new Uint8Array((widthDots / 8) * heightDots);
  pixels.forEach((level, i) => {
    if (level < 128) bits[i >> 3]! |= 0x80 >> (i & 7);
  });
  return { widthDots, heightDots, bits };
}
