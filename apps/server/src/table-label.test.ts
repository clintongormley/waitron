import jsQR from "jsqr";
import { expect, it } from "vitest";
import { SETTING_WIDTHS, prepareText, safeWidthDots, type EscSetting } from "@waitron/printing";
import { GLYPHS } from "@waitron/printing/src/glyphs.js";
import { invoiceBoldFont } from "./invoice-font.js";
import { previewPrintJob } from "./print-job-preview.js";
import { drawTableLabels } from "./table-label.js";
import {
  commandNames,
  opensDrawer,
  printedCommands,
  type PrintedCommand,
} from "./testing/decode-ticket.js";

const URL =
  "https://v-0b6f2c1e-7d43-4a58-9e10-5c2a7f3d8b64.es.waitron.io/_order/t/Zr8kQ2vN5tXw7Jd0LmPc4YbHs9GfUa1EoRi6TqKx3_W";
const NARROW: EscSetting = { paperWidth: "58mm", resolution: "203dpi" };

const pictures = (payload: Uint8Array) =>
  printedCommands(payload).filter((command) => command.name === "GS v 0");

const prints = ({ bytes, widthDots }: PrintedCommand, x: number, y: number) =>
  (bytes[8 + y * (widthDots! / 8) + (x >> 3)]! & (0x80 >> (x & 7))) !== 0;

/** The first and last row and column holding ink. */
function ink(picture: PrintedCommand) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let y = 0; y < picture.heightDots!; y++)
    for (let x = 0; x < picture.widthDots!; x++)
      if (prints(picture, x, y)) {
        xs.push(x);
        ys.push(y);
      }
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

function readCode(picture: PrintedCommand) {
  const side = picture.widthDots!;
  const height = picture.heightDots!;
  const rgba = new Uint8ClampedArray(side * height * 4).fill(255);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < side; x++)
      if (prints(picture, x, y)) rgba.fill(0, (y * side + x) * 4, (y * side + x) * 4 + 3);
  return jsQR(rgba, side, height)?.data;
}

/** Whether a table name's line is `text`, by the width of its ink. */
function expectName(picture: PrintedCommand, text: string) {
  const { left, right, top, bottom } = ink(picture);
  expect(bottom - top + 1).toBeGreaterThanOrEqual(35);
  expect(picture.heightDots).toBe(60);
  const font = invoiceBoldFont();
  const { minX, maxX } = font.layout(text).bbox;
  expect(Math.abs(right - left + 1 - ((maxX - minX) * 35) / font.capHeight)).toBeLessThan(2);
}

it.each(SETTING_WIDTHS)(
  "prints the name, the code, the table and the words at every paper setting ($paperWidth, $resolution)",
  async (printer) => {
    expect(URL).toHaveLength(113);
    const [numbered, named] = await drawTableLabels(printer, {
      heading: "HELENA ".repeat(8),
      note: "HELENA",
      tables: [
        { label: "14", url: URL },
        { label: "HELENA", url: URL },
      ],
    });
    for (const [payload, table] of [
      [numbered!, { height: 73, top: 1, bottom: 71 }],
      [named!, { height: 60, top: 13, bottom: 47 }],
    ] as const) {
      const all = pictures(payload);
      const code = all.findIndex((picture) => picture.widthDots! < printer.widthDots);
      expect(code).toBeGreaterThan(1);
      expect(readCode(all[code]!)).toBe(URL);
      const lines = all.filter((_, index) => index !== code);
      expect(all).toHaveLength(code + 3);
      expect(
        lines.map((line) => {
          const { top, bottom } = ink(line);
          return { height: line.heightDots, top, bottom };
        }),
      ).toEqual([
        { height: 46, top: 22, bottom: 39 },
        ...Array.from({ length: code - 1 }, () => ({ height: 30, top: 6, bottom: 23 })),
        table,
        { height: 62, top: 30, bottom: 47 },
      ]);
      const margin = (printer.widthDots - safeWidthDots(printer.paperWidth)) / 2;
      for (const line of lines) {
        expect(line.widthDots).toBe(printer.widthDots);
        const { left, right } = ink(line);
        expect(left).toBeGreaterThanOrEqual(margin);
        expect(right).toBeLessThan(printer.widthDots - margin);
        expect(Math.abs(left + right + 1 - printer.widthDots)).toBeLessThan(12);
      }
      expect(previewPrintJob(payload)).toMatchObject({ text: "", unsupported: false });
      expect(commandNames(payload).slice(-2)).toEqual(["ESC d", "GS V"]);
      expect(opensDrawer(payload)).toBe(false);
    }
  },
);

async function tableLines(label: string) {
  const [payload] = await drawTableLabels(NARROW, {
    heading: "HELENA",
    note: "HELENA",
    tables: [{ label, url: URL }],
  });
  return pictures(payload!).slice(2, -1);
}

it("breaks a long table name between words", async () => {
  const lines = await tableLines("Big garden window");
  expect(lines).toHaveLength(2);
  expectName(lines[0]!, "Big garden");
  expectName(lines[1]!, "window");
});

it("a table called 01 prints as 01", async () => {
  const lines = await tableLines("01");
  expect(lines).toHaveLength(1);
  expectName(lines[0]!, "01");
});

it("every character a printer can print is in the font", () => {
  const characters = GLYPHS.map(([codePoint]) => String.fromCodePoint(codePoint));
  expect(characters.length).toBeGreaterThan(300);
  expect(characters.filter((character) => prepareText(character) !== character)).toEqual([]);
  expect(
    characters.filter(
      (character) => !invoiceBoldFont().hasGlyphForCodePoint(character.codePointAt(0)!),
    ),
  ).toEqual([]);
});
