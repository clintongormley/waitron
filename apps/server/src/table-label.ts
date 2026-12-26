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
import { invoiceTextWidth, wrapInvoiceText } from "./invoice-page.js";

/** In dots: how tall a capital is, how tall its line is, and the row of the line it stands on. */
interface LineStyle {
  capital: number;
  height: number;
  baseline: number;
}

const WORDS: LineStyle = { capital: 18, height: 30, baseline: 24 };
const TABLE_NAME: LineStyle = { capital: 35, height: 60, baseline: 48 };
const TABLE_NUMBER: LineStyle = { capital: 71, height: 73, baseline: 72 };

/**
 * One label per table, in order. Call it outside any transaction: drawing must not hold the write
 * lock.
 */
export async function drawTableLabels(
  printer: EscSetting,
  {
    heading,
    note,
    tables,
  }: { heading: string; note: string; tables: readonly { label: string; url: string }[] },
): Promise<Uint8Array[]> {
  const { widthDots } = textGrid(printer.paperWidth, printer.resolution);
  const headingLines = await drawLines(printer, heading, WORDS, { above: 16 });
  const noteLines = await drawLines(printer, note, WORDS, { above: 24, below: 8 });
  const labels: Uint8Array[] = [];
  for (const { label, url } of tables) {
    const style = /^(0|[1-9]\d*)$/.test(label) ? TABLE_NUMBER : TABLE_NAME;
    const b = esc(printer).init().printArea(widthDots).align("center");
    for (const line of headingLines) b.bitmap(line);
    printLabelQr(b, printer, url);
    for (const line of await drawLines(printer, label, style)) b.bitmap(line);
    for (const line of noteLines) b.bitmap(line);
    labels.push(b.feedAndCut().bytes());
  }
  return labels;
}

/** One picture a line, with `above` blank rows on the first and `below` on the last. */
async function drawLines(
  printer: EscSetting,
  text: string,
  { capital, height, baseline }: LineStyle,
  { above = 0, below = 0 } = {},
): Promise<MonoRaster[]> {
  const { default: sharp } = await import("sharp");
  const { widthDots } = textGrid(printer.paperWidth, printer.resolution);
  const font = invoiceBoldFont();
  const size = (capital * font.unitsPerEm) / font.capHeight;
  const lines = wrapInvoiceText(prepareText(text), safeWidthDots(printer.paperWidth), size, "bold");
  return Promise.all(
    lines.map(async (line, index) => {
      const top = index === 0 ? above : 0;
      const heightDots = top + height + (index === lines.length - 1 ? below : 0);
      const scale = size / font.unitsPerEm;
      let x = (widthDots - invoiceTextWidth(line, size, "bold")) / 2;
      const { glyphs, positions } = font.layout(line);
      const paths = glyphs.map((glyph, i) => {
        const { xOffset, yOffset, xAdvance } = positions[i]!;
        const at = `translate(${x + xOffset * scale} ${top + baseline - yOffset * scale})`;
        x += xAdvance * scale;
        return `<path transform="${at} scale(${scale} ${-scale})" d="${glyph.path.toSVG()}"/>`;
      });
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthDots}" height="${heightDots}"><rect width="100%" height="100%" fill="white"/>${paths.join("")}</svg>`;
      const pixels = await sharp(Buffer.from(svg)).greyscale().removeAlpha().raw().toBuffer();
      const bits = new Uint8Array((widthDots / 8) * heightDots);
      pixels.forEach((level, i) => {
        if (level < 128) bits[i >> 3]! |= 0x80 >> (i & 7);
      });
      return { widthDots, heightDots, bits };
    }),
  );
}
