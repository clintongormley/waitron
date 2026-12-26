import { expect, it } from "vitest";
import { SETTING_WIDTHS, safeWidthDots, type EscSetting } from "@waitron/printing";
import { GLYPHS } from "@waitron/printing/src/glyphs.js";
import { invoiceBoldFont } from "./invoice-font.js";
import { previewPrintJob } from "./print-job-preview.js";
import { drawTableLabels } from "./table-label.js";
import {
  commandNames,
  opensDrawer,
  printedCommands,
  readQr,
  type PrintedCommand,
} from "./testing/decode-ticket.js";

const ORIGIN = "https://v-0b6f2c1e-7d43-4a58-9e10-5c2a7f3d8b64.es.waitron.io";
const CODE = "Zr8kQ2vN5tXw7Jd0LmPc4YbHs9GfUa1EoRi6TqKx3_W";
const NARROW: EscSetting = { paperWidth: "58mm", resolution: "203dpi" };

/** A label's payload, and its pictures from the top. */
async function draw(printer: EscSetting, label: string, venueName = "HELENA") {
  const sheet = { venueName, note: "HELENA", tables: [{ label, code: CODE }] };
  const [payload] = await drawTableLabels(printer, sheet, ORIGIN);
  const pictures = printedCommands(payload!).filter(({ name }) => name === "GS v 0");
  return { payload: payload!, pictures };
}

/** A picture's size, and the first and last row and column of it holding ink. */
function ink({ bytes, widthDots, heightDots }: PrintedCommand) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < widthDots! * heightDots!; i++)
    if (bytes[8 + (i >> 3)]! & (0x80 >> (i & 7))) {
      xs.push(i % widthDots!);
      ys.push(Math.floor(i / widthDots!));
    }
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  return { width: widthDots, height: heightDots, top: ys[0], bottom: ys.at(-1), left, right };
}

/** The size in dots of the ink `text` leaves, from the font's outlines. */
function outline(text: string, capital: number) {
  const font = invoiceBoldFont();
  const { minX, maxX, minY, maxY } = font.layout(text).bbox;
  const scale = capital / font.capHeight;
  return { width: (maxX - minX) * scale, height: (maxY - minY) * scale };
}

it.each(
  SETTING_WIDTHS.flatMap((printer) => [
    { ...printer, label: "14", name: { height: 73, top: 1, bottom: 71 } },
    { ...printer, label: "HELENA", name: { height: 60, top: 13, bottom: 47 } },
  ]),
)(
  "prints the restaurant, the code, table $label and the words on $paperWidth paper at $resolution",
  async ({ label, name, ...printer }) => {
    const { payload, pictures } = await draw(printer, label, "HELENA ".repeat(6));
    const [code] = pictures.splice(1, 1);
    expect(readQr(code!)).toBe(`${ORIGIN}/_order/t/${CODE}`);
    const lines = pictures.map(ink);
    expect(lines).toMatchObject([
      { height: 76, top: 22, bottom: 69 },
      name,
      { height: 62, top: 30, bottom: 47 },
    ]);
    const margin = (printer.widthDots - safeWidthDots(printer.paperWidth)) / 2;
    for (const { width, left, right } of lines) {
      expect(width).toBe(printer.widthDots);
      expect(left).toBeGreaterThanOrEqual(margin);
      expect(right).toBeLessThan(printer.widthDots - margin);
      expect(Math.abs(left + right + 1 - width!)).toBeLessThan(12);
    }
    expect(previewPrintJob(payload)).toMatchObject({ text: "", unsupported: false });
    expect(commandNames(payload).slice(-2)).toEqual(["ESC d", "GS V"]);
    expect(opensDrawer(payload)).toBe(false);
  },
);

it.each([
  ["breaks a long table name between words", "Big garden window", "Big garden", 120],
  ["prints a table called 01 as 01", "01", "01", 60],
])("%s", async (_, label, widest, height) => {
  const { pictures } = await draw(NARROW, label);
  const { left, right, height: drawn } = ink(pictures[2]!);
  expect(drawn).toBe(height);
  expect(Math.abs(right - left + 1 - outline(widest, 35).width)).toBeLessThan(2);
});

it("keeps a letter the receipt alphabet lacks, and prints ? for one the font lacks", async () => {
  const picture = async (text: string) =>
    Buffer.from((await draw(NARROW, text, text)).payload).toString("hex");
  const name = await picture("\u0218tefan");
  expect(name).not.toBe(await picture("Stefan"));
  expect(await picture("S\u0326tefan")).toBe(name);
  expect(await picture("\u6771\u4eac Bar")).toBe(await picture("?? Bar"));
  expect(await picture("A\0B\rC\x7fD")).toBe(await picture("A B C D"));
});

it.each([
  ["above and below a line", "\u1eaa\u1e01x\u030c"],
  ["on a capital with no accented letter of its own", "\u1e01X\u030c"],
])("prints accents whole and in place, %s", async (_, tall) => {
  const { pictures } = await draw(NARROW, tall, tall);
  for (const [picture, capital] of [
    [pictures[0]!, 18],
    [pictures[2]!, 35],
  ] as const) {
    const { top, bottom, left, right } = ink(picture);
    const { width, height } = outline(tall, capital);
    expect(Math.abs(bottom! - top! + 1 - height)).toBeLessThan(1);
    expect(Math.abs(right - left + 1 - width)).toBeLessThan(2);
  }
});

it("leaves one blank line for a name of only spaces and control characters", async () => {
  const { pictures } = await draw(NARROW, " \x07 ");
  expect(ink(pictures[2]!)).toMatchObject({ height: 60, top: undefined });
});

it("every character a printer can print is in the font", () => {
  const missing = GLYPHS.filter(
    ([character]) => !invoiceBoldFont().hasGlyphForCodePoint(character),
  );
  expect(missing).toEqual([]);
});
