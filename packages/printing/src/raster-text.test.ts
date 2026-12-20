import { describe, expect, it } from "vitest";
import { GLYPHS } from "./glyphs.js";
import { SETTING_WIDTHS, gridForWidth, textGrid } from "./layout.js";
import {
  TEXT_BAND_HEIGHT,
  collectionNumberRaster,
  drawRuleBand,
  drawTextBand,
  readRasterText,
  ruleBandFor,
  textBandHeight,
} from "./raster-text.js";
import { cellsFrom as at, expectedBand as band } from "../test/expected-band.js";

/** Characters drawn identically to an earlier one in the table, and the one the reader returns. */
const SAME_PICTURE: Readonly<Record<string, string>> = {
  "\u00a0": " ",
  "\u00ad": "-",
  "\u2013": "-",
  "\u0110": "\u00d0",
};

describe("drawTextBand", () => {
  it("is 30 dots tall", () => {
    expect(TEXT_BAND_HEIGHT).toBe(30);
  });

  it("draws each character's glyph in its cell from the grid's first dot", () => {
    expect([...drawTextBand("Café 5 €", textGrid("58mm", "203dpi"))]).toEqual(
      band(384, at("Café 5 €", 12)),
    );
    expect([...drawTextBand("Café 5 €", textGrid("80mm", "180dpi"))]).toEqual(
      band(512, at("Café 5 €", 4)),
    );
  });

  it("centres and right-aligns in whole cells", () => {
    const grid = textGrid("58mm", "180dpi");
    // 30 columns, 4 characters: centred from cell 13, right-aligned from cell 26.
    expect([...drawTextBand("Wave", grid, "center")]).toEqual(band(360, at("Wave", 13 * 12)));
    expect([...drawTextBand("Wave", grid, "right")]).toEqual(band(360, at("Wave", 26 * 12)));
    expect([...drawTextBand("Odd", grid, "center")]).toEqual(band(360, at("Odd", 13 * 12)));
  });

  it("cuts a line longer than the grid at the grid's last cell", () => {
    const grid = textGrid("80mm", "203dpi");
    const long = "x".repeat(40) + "ABCDE";
    const kept = long.slice(0, 42);
    for (const align of ["left", "center", "right"] as const) {
      expect([...drawTextBand(long, grid, align)]).toEqual(band(576, at(kept, 36)));
    }
  });

  it("draws an empty line as a blank band", () => {
    expect([...drawTextBand("", textGrid("58mm", "180dpi"))]).toEqual(new Array(45 * 30).fill(0));
  });

  it("draws text through prepareText, so a character the table lacks prints as its fallback", () => {
    expect([...drawTextBand("日\t", textGrid("58mm", "180dpi"))]).toEqual(band(360, at("?", 0)));
  });

  it("draws on a grid of any whole number of bytes", () => {
    expect([...drawTextBand("ab", gridForWidth(32))]).toEqual(band(32, at("ab", 4)));
  });

  it("refuses a grid whose width is not a whole number of bytes, which would not read back", () => {
    expect(() => drawTextBand("ab", gridForWidth(30))).toThrow(RangeError);
  });
});

describe("readRasterText", () => {
  it.each([1, 42])(
    "reads centred collection number %i only when every enlarged dot matches",
    (number) => {
      const { heightDots, bits } = collectionNumberRaster(number, 512);
      expect(readRasterText(512, heightDots, bits)).toBe(String(number));
      bits[0]! ^= 1;
      expect(readRasterText(512, heightDots, bits)).toBeUndefined();
    },
  );

  const read = (text: string, widthDots: number, align?: "left" | "center" | "right") =>
    readRasterText(widthDots, TEXT_BAND_HEIGHT, drawTextBand(text, gridForWidth(widthDots), align));

  it.each([360, 384, 512, 576])(
    "reads back every character of the table at %i dots",
    (widthDots) => {
      const columns = gridForWidth(widthDots).columns;
      const all = GLYPHS.map(([codePoint]) => String.fromCodePoint(codePoint))
        .map((ch) => SAME_PICTURE[ch] ?? ch)
        .join("");
      for (let start = 0; start < all.length; start += columns) {
        const chunk = all.slice(start, start + columns);
        expect(read(chunk, widthDots)).toBe(chunk.trimEnd());
      }
    },
  );

  it("names exactly the characters drawn identically to another, and reads them as that one", () => {
    const seen = new Map<string, string>();
    const twins: Record<string, string> = {};
    for (const [codePoint, hex] of GLYPHS) {
      const ch = String.fromCodePoint(codePoint);
      const first = seen.get(hex);
      if (first === undefined) seen.set(hex, ch);
      else twins[ch] = first;
    }
    expect(twins).toEqual(SAME_PICTURE);
    for (const [ch, readAs] of Object.entries(SAME_PICTURE)) {
      expect(read(`a${ch}b`, 360)).toBe(`a${readAs}b`);
    }
  });

  it("keeps leading spaces and drops trailing ones", () => {
    expect(read("  Total  ", 384)).toBe("  Total");
    expect(read("Wave", 384, "center")).toBe(" ".repeat(13) + "Wave");
    expect(read("Wave", 512, "right")).toBe(" ".repeat(38) + "Wave");
  });

  it("reads a blank band as an empty line", () => {
    expect(read("", 576)).toBe("");
  });

  it("reads a band of a width outside the table on the grid of whole cells", () => {
    expect(read("abc", 400)).toBe("abc");
  });

  it("does not read a band that is neither 30 nor 60 dots tall", () => {
    expect(readRasterText(360, 27, new Uint8Array(45 * 27))).toBeUndefined();
  });

  it("does not read a band whose byte count does not match its size", () => {
    expect(readRasterText(360, 30, new Uint8Array(45 * 30 - 1))).toBeUndefined();
  });

  it("does not read a band with a cell that matches no glyph", () => {
    const data = drawTextBand("abc", gridForWidth(360));
    data[45 * 10 + 1] = 0xff;
    expect(readRasterText(360, 30, data)).toBeUndefined();
  });

  it("does not read a band with ink outside the grid's cells", () => {
    const left = drawTextBand("abc", gridForWidth(384));
    left[1] = 0x80; // row 0's second byte begins at dot 8, inside the 12-dot left margin
    expect(readRasterText(384, 30, left)).toBeUndefined();
    const right = drawTextBand("abc", gridForWidth(384));
    right[47] = 0x01; // the last dot of row 0, inside the right margin
    expect(readRasterText(384, 30, right)).toBeUndefined();
  });
});

/** A 30-dot band whose two middle rows print by default from dot `from` up to (not including) dot `to`. */
function barBand(widthDots: number, from: number, to: number, top = 14): Uint8Array {
  const stride = Math.ceil(widthDots / 8);
  const data = new Uint8Array(stride * 30);
  for (const y of [top, top + 1]) {
    for (let x = from; x < to; x++) data[y * stride + (x >> 3)]! |= 0x80 >> (x & 7);
  }
  return data;
}

/** {@link barBand} across exactly the text grid's cells. */
function ruleBand(widthDots: number): Uint8Array {
  const { offsetDots, columns } = gridForWidth(widthDots);
  return barBand(widthDots, offsetDots, offsetDots + columns * 12);
}

describe("rules", () => {
  it.each(SETTING_WIDTHS)("reads a drawn rule as dashes at $widthDots dots", ({ widthDots }) => {
    expect(readRasterText(widthDots, 30, ruleBand(widthDots))).toBe(
      "-".repeat(gridForWidth(widthDots).columns),
    );
  });

  it.each(SETTING_WIDTHS)(
    "compares against one rule band drawn once for $widthDots dots",
    ({ widthDots }) => {
      expect(ruleBandFor(widthDots)).toBe(ruleBandFor(widthDots));
      expect(ruleBandFor(widthDots)).toEqual(drawRuleBand(gridForWidth(widthDots)));
    },
  );

  it("draws the rule band of a width no printer setting uses on its grid", () => {
    expect(ruleBandFor(365)).toEqual(drawRuleBand(gridForWidth(365)));
  });

  it("reads a rule across a width that is not whole bytes", () => {
    // 365 dots: 30 cells of 12 from dot 2.
    expect(readRasterText(365, 30, ruleBand(365))).toBe("-".repeat(30));
  });

  it("distinguishes a full row of em dashes from a centred rule", () => {
    const grid = gridForWidth(576);
    const emDashes = drawTextBand("\u2014".repeat(grid.columns), grid);
    expect(emDashes).toEqual(barBand(576, 36, 540, 15));
    expect(readRasterText(576, 30, emDashes)).toBe("\u2014".repeat(grid.columns));
    expect(readRasterText(576, 30, drawTextBand("\u2014".repeat(41), grid))).toBe(
      "\u2014".repeat(41),
    );
  });

  it("does not read a bar a dot short of the grid, past it, across the paper or a row too thick as a rule's dashes", () => {
    // 576 dots: 42 cells from dot 36, ending at dot 540.
    const dashes = "-".repeat(42);
    expect(readRasterText(576, 30, barBand(576, 36, 539))).not.toBe(dashes);
    expect(readRasterText(576, 30, barBand(576, 37, 540))).not.toBe(dashes);
    expect(readRasterText(576, 30, barBand(576, 36, 541))).not.toBe(dashes);
    expect(readRasterText(576, 30, barBand(576, 0, 576))).not.toBe(dashes);
    const thick = ruleBand(576);
    thick.fill(0xff, 13 * 72 + 5, 13 * 72 + 6);
    expect(readRasterText(576, 30, thick)).not.toBe(dashes);
  });
});

describe("bold and double-size lines", () => {
  it.each(SETTING_WIDTHS)(
    "reads a bold line back as its text at $widthDots dots",
    ({ widthDots }) => {
      const grid = gridForWidth(widthDots);
      const band = drawTextBand("Santet Deli Co", grid, "center", { bold: true });
      expect(band).not.toEqual(drawTextBand("Santet Deli Co", grid, "center"));
      expect(readRasterText(widthDots, TEXT_BAND_HEIGHT, band)?.trim()).toBe("Santet Deli Co");
    },
  );

  it("reads every glyph back when drawn bold, the lowest code point winning a shared picture", () => {
    const grid = gridForWidth(512);
    const byPicture = new Map<string, string>();
    for (const [codePoint] of GLYPHS) {
      const ch = String.fromCodePoint(codePoint);
      const key = Buffer.from(drawTextBand(ch, grid, "left", { bold: true })).toString("hex");
      if (!byPicture.has(key)) byPicture.set(key, ch);
      const expected = byPicture.get(key)!;
      expect(readRasterText(512, TEXT_BAND_HEIGHT, Buffer.from(key, "hex")), ch).toBe(
        expected === " " ? "" : expected,
      );
    }
  });

  it.each(SETTING_WIDTHS)(
    "draws a double line 60 dots tall on half the cells at $widthDots",
    ({ widthDots }) => {
      const grid = gridForWidth(widthDots);
      expect(textBandHeight({ double: true })).toBe(60);
      const band = drawTextBand("TOTAL 407,00 €", grid, "left", { double: true });
      expect(band.length).toBe((widthDots / 8) * 60);
      expect(readRasterText(widthDots, 60, band)).toBe("TOTAL 407,00 €");
    },
  );

  it("cuts a double line at half the columns", () => {
    const grid = gridForWidth(360);
    const band = drawTextBand("TOTAL 10.000,00 €", grid, "left", { double: true });
    expect(readRasterText(360, 60, band)).toBe("TOTAL 10.000,00");
  });

  it("right-aligns a double line to the normal lines' right edge", () => {
    const grid = gridForWidth(512);
    const normal = drawTextBand("407,00 €".padStart(42), grid);
    const double = drawTextBand("407,00 €".padStart(21), grid, "left", { double: true });
    const lastInk = (data: Uint8Array, height: number) => {
      let last = -1;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < 512; x++)
          if (data[y * 64 + (x >> 3)]! & (0x80 >> (x & 7))) last = Math.max(last, x);
      return last;
    };
    // Both grids end at the same dot; the last cell is 12 dots wide normally and 24 doubled, so the
    // double line's last ink sits at twice the normal glyph's offset within its cell, plus one.
    const end = grid.offsetDots + grid.columns * 12;
    const offsetInCell = lastInk(normal, 30) - (end - 12);
    expect(lastInk(double, 60)).toBe(end - 24 + 2 * offsetInCell + 1);
  });

  it("reads a bold double line back as its text", () => {
    const band = drawTextBand("TOTAL 7,50 €", gridForWidth(384), "right", {
      bold: true,
      double: true,
    });
    expect(band).not.toEqual(
      drawTextBand("TOTAL 7,50 €", gridForWidth(384), "right", { double: true }),
    );
    expect(readRasterText(384, 60, band)?.trim()).toBe("TOTAL 7,50 €");
  });

  it("does not read a double line with a dot its 2×2 blocks do not explain", () => {
    const band = drawTextBand("TOTAL", gridForWidth(512), "left", { double: true });
    const grid = gridForWidth(512);
    const x = grid.offsetDots + 1;
    band[30 * 64 + (x >> 3)]! ^= 0x80 >> (x & 7);
    expect(readRasterText(512, 60, band)).toBeUndefined();
  });

  it("does not read a 60-dot picture that is not a double line", () => {
    expect(readRasterText(512, 60, new Uint8Array(64 * 60).fill(0xff))).toBeUndefined();
  });

  it("does not read a 60-dot picture whose width is not a whole number of bytes", () => {
    expect(readRasterText(100, 60, new Uint8Array(13 * 60))).toBeUndefined();
  });
});
