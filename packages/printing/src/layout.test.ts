import { describe, expect, it } from "vitest";
import { GLYPH_WIDTH } from "./glyphs.js";
import {
  DOTS_PER_COLUMN,
  SETTING_WIDTHS,
  chooseQrDots,
  columnsFor,
  dpiValue,
  gridForWidth,
  textGrid,
  labelAmountLines,
  safeWidthDots,
  withQuietZone,
  wrapText,
} from "./layout.js";

describe("settings mapping", () => {
  it("maps paper width to columns and dots, resolution to dpi", () => {
    expect(columnsFor("58mm")).toBe(30);
    expect(columnsFor("80mm")).toBe(42);
    expect(safeWidthDots("58mm")).toBe(360);
    expect(safeWidthDots("80mm")).toBe(504);
    expect(dpiValue("180dpi")).toBe(180);
    expect(dpiValue("203dpi")).toBe(203);
  });
});

describe("wrapText", () => {
  it("keeps a line of exactly the column count on one line", () => {
    expect(wrapText("x".repeat(30), 30)).toEqual(["x".repeat(30)]);
    expect(wrapText("aaaa bbbb cccc dddd eeee fff g", 30)).toEqual([
      "aaaa bbbb cccc dddd eeee fff g",
    ]);
  });

  it("wraps at spaces and indents continuation lines", () => {
    expect(wrapText("Toasted rye slices & smoky sausage", 20, 2)).toEqual([
      "Toasted rye slices &",
      "  smoky sausage",
    ]);
  });

  it("splits a single word longer than the line", () => {
    expect(wrapText("y".repeat(25), 10)).toEqual(["y".repeat(10), "y".repeat(10), "y".repeat(5)]);
  });

  it("splits a long word earlier rather than just before or just after a no-break space", () => {
    expect(wrapText("abcd\u00a0› e", 5)).toEqual(["abc", "d\u00a0› e"]);
    expect(wrapText("abcde\u00a0f", 5)).toEqual(["abcd", "e\u00a0f"]);
    expect(wrapText("  abcdefgh\u00a0›", 10, 4)).toEqual(["  abcdefg", "    h\u00a0›"]);
  });

  it("splits at the room when every point within it is beside a no-break space", () => {
    expect(wrapText("a\u00a0b", 2)).toEqual(["a\u00a0", "b"]);
    expect(wrapText("abc\u00a0d", 2)).toEqual(["ab", "c\u00a0", "d"]);
  });

  it.each([30, 42])("keeps the leading-space indent of sub-lines at %i columns", (columns) => {
    expect(wrapText("  + Bigger", columns, 4)).toEqual(["  + Bigger"]);
    expect(wrapText("  Extra herbs", columns, 2)).toEqual(["  Extra herbs"]);
    expect(wrapText("  * hot and not burnt", columns, 4)).toEqual(["  * hot and not burnt"]);
  });

  it("indents the continuation of a sub-line under its text", () => {
    expect(wrapText("  + Sauce of fresh vegetables and black spice", 30, 4)).toEqual([
      "  + Sauce of fresh vegetables",
      "    and black spice",
    ]);
  });

  it("never lets a word that follows a break overrun the indented line", () => {
    expect(wrapText("ab cdefghijk", 10, 2)).toEqual(["ab", "  cdefghij", "  k"]);
    expect(wrapText(`1  ${"x".repeat(28)}`, 30, 3)).toEqual(["1", `   ${"x".repeat(27)}`, "   x"]);
  });

  it("keeps runs of spaces inside a line and drops spaces at a break", () => {
    expect(wrapText("1  Cafe", 30)).toEqual(["1  Cafe"]);
    expect(wrapText("abc   def", 5)).toEqual(["abc", "def"]);
    expect(wrapText("abc ", 3)).toEqual(["abc"]);
  });

  it("drops only spaces at a break, keeping a tab before them", () => {
    expect(wrapText("a\t  b", 3)).toEqual(["a\t", "b"]);
  });

  it("wraps a crafted line holding a 200,000-space run within one second", () => {
    const text = `a${" ".repeat(200_000)}b`;
    const started = performance.now();
    expect(wrapText(text, text.length + 10)).toEqual([text]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("returns one empty line for empty text and terminates when the indent fills the line", () => {
    expect(wrapText("", 30)).toEqual([""]);
    expect(wrapText("aaaa bbbb", 4, 9)).toEqual(["aaaa", "   b", "   b", "   b", "   b"]);
  });

  it("never returns a line longer than the column count", () => {
    let seed = 7;
    const next = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let trial = 0; trial < 2000; trial++) {
      const columns = 5 + next(40);
      const words = Array.from({ length: 1 + next(12) }, () => "w".repeat(next(columns + 6)));
      const text = " ".repeat(next(4)) + words.join(" ".repeat(1 + next(2)));
      const indent = next(6);
      for (const l of wrapText(text, columns, indent))
        expect(l.length).toBeLessThanOrEqual(columns);
      for (const l of labelAmountLines(text, "w".repeat(next(columns + 10)), columns, indent)) {
        expect(l.length).toBeLessThanOrEqual(columns);
      }
    }
  });

  it("caps the first-line indent when it exceeds the column count", () => {
    expect(wrapText("      abc", 3)).toEqual(["  a", "bc"]);
  });
});

describe("labelAmountLines", () => {
  it("puts the amount at the right of the last line when it fits", () => {
    expect(labelAmountLines("1  Milk and honey", "1,80 EUR", 30)).toEqual([
      "1  Milk and honey     1,80 EUR",
    ]);
  });

  it("drops the amount to its own right-aligned line when the label leaves no space", () => {
    expect(labelAmountLines("x".repeat(28), "1,80 EUR", 30)).toEqual([
      "x".repeat(28),
      " ".repeat(22) + "1,80 EUR",
    ]);
  });

  it("indents an item's continuation under its product name", () => {
    expect(
      labelAmountLines("1  Toasted rye slices & smoky sausage in mustard", "12,50 €", 30, 3),
    ).toEqual(["1  Toasted rye slices & smoky", "   sausage in mustard  12,50 €"]);
  });

  it.each([30, 42])("keeps an option's leading indent at %i columns", (columns) => {
    const [line] = labelAmountLines("  Extra herbs ×2", "1,50 €", columns, 2);
    expect(line).toBe("  Extra herbs ×2" + " ".repeat(columns - 22) + "1,50 €");
  });

  it("adds no blank line when an empty amount follows a label that fills the line", () => {
    expect(labelAmountLines("x".repeat(30), "", 30)).toEqual(["x".repeat(30)]);
  });

  it("keeps an amount's trailing spaces when it drops to its own line", () => {
    expect(labelAmountLines("x".repeat(28), "1.80 A  ", 30)).toEqual([
      "x".repeat(28),
      " ".repeat(22) + "1.80 A  ",
    ]);
  });

  it("wraps an amount wider than the paper onto right-aligned lines of its own", () => {
    expect(labelAmountLines("Invoice", "ORDER-REFERENCE-2026/000123", 20)).toEqual([
      "Invoice",
      "ORDER-REFERENCE-2026",
      "             /000123",
    ]);
    expect(labelAmountLines("TOTAL", "-123.456.789.012,34 EUR", 20)).toEqual([
      "TOTAL",
      " -123.456.789.012,34",
      "                 EUR",
    ]);
  });

  it("right-aligns an amount with an empty label", () => {
    expect(labelAmountLines("", "1,00 €", 10)).toEqual(["    1,00 €"]);
  });

  it("drops the amount to its own line when label and amount fill the row exactly", () => {
    expect(labelAmountLines("12345", "12345", 10)).toEqual(["12345", "     12345"]);
  });

  it("keeps at least the asked-for gap before the amount, else drops it to its own line", () => {
    expect(labelAmountLines("1234", "1234", 10, 0, 2)).toEqual(["1234  1234"]);
    expect(labelAmountLines("12345", "1234", 10, 0, 2)).toEqual(["12345", "      1234"]);
  });
});

const mm = (squares: number, dots: number, dpi: number): number => (squares * dots * 25.4) / dpi;

describe("chooseQrDots", () => {
  it("chooses the largest dot size within 30-40 mm that fits the paper", () => {
    expect(chooseQrDots(33, 203, 504)).toBe(9); // 37.2 mm; 10 dots exceeds 40 mm
    expect(chooseQrDots(33, 203, 360)).toBe(8); // 9 dots plus the border exceeds the paper
    expect(chooseQrDots(41, 180, 504)).toBe(6); // 34.7 mm
    expect(chooseQrDots(41, 203, 504)).toBe(7); // 35.9 mm
    expect(chooseQrDots(45, 180, 504)).toBe(6); // 38.1 mm
    expect(chooseQrDots(45, 203, 504)).toBe(7); // 39.4 mm
    expect(chooseQrDots(49, 180, 504)).toBe(5); // 34.6 mm (6 dots: 41.5, over 40)
    expect(chooseQrDots(49, 203, 504)).toBe(6); // 36.8 mm
    expect(chooseQrDots(53, 203, 504)).toBe(6); // 39.8 mm
    expect(chooseQrDots(65, 180, 360)).toBe(4); // 36.7 mm (5 dots: 45.9 mm, over 40)
    expect(chooseQrDots(25, 203, 360)).toBe(10); // 31.3 mm; 330 dots, without border would pick 11
  });

  it("keeps every grid size 37-77 within 30-40 mm at both resolutions and both widths", () => {
    for (let squares = 37; squares <= 77; squares++) {
      for (const dpi of [180, 203]) {
        for (const width of [360, 504]) {
          const dots = chooseQrDots(squares, dpi, width);
          const label = `${squares} squares, ${dpi} dpi, ${width} dots`;
          expect(mm(squares, dots, dpi), label).toBeGreaterThanOrEqual(30);
          expect(mm(squares, dots, dpi), label).toBeLessThanOrEqual(40);
          expect((squares + 8) * dots, label).toBeLessThanOrEqual(width);
          for (let other = 1; (squares + 8) * other <= width; other++) {
            const size = mm(squares, other, dpi);
            if (size >= 30 && size <= 40) {
              expect(size, label).toBeLessThanOrEqual(mm(squares, dots, dpi));
            }
          }
        }
      }
    }
  });

  it("includes the exact 40 mm upper limit", () => {
    expect(chooseQrDots(50, 127, 504)).toBe(4);
  });

  it("falls back without throwing when no size is legal", () => {
    expect(chooseQrDots(177, 180, 360)).toBe(1); // 25 mm, the only size that fits
    expect(chooseQrDots(400, 180, 360)).toBe(1); // nothing fits
  });
});

describe("withQuietZone", () => {
  it("pads a matrix with light modules on every side", () => {
    expect(
      withQuietZone(
        [
          [true, false],
          [false, true],
        ],
        1,
      ),
    ).toEqual([
      [false, false, false, false],
      [false, true, false, false],
      [false, false, true, false],
      [false, false, false, false],
    ]);
  });
});

describe("text grid per paper width and resolution", () => {
  it.each([
    ["58mm", "180dpi", 360, 30, 0],
    ["58mm", "203dpi", 384, 30, 12],
    ["80mm", "180dpi", 512, 42, 4],
    ["80mm", "203dpi", 576, 42, 36],
  ] as const)(
    "%s at %s draws %i dots wide, %i columns from dot %i",
    (paperWidth, resolution, widthDots, columns, offsetDots) => {
      expect(textGrid(paperWidth, resolution)).toEqual({ widthDots, columns, offsetDots });
      expect(gridForWidth(widthDots)).toEqual({ widthDots, columns, offsetDots });
      expect(columns).toBe(columnsFor(paperWidth));
    },
  );

  it("lists every setting once, each with the width its text grid draws", () => {
    expect(SETTING_WIDTHS).toEqual([
      { paperWidth: "58mm", resolution: "180dpi", widthDots: 360 },
      { paperWidth: "58mm", resolution: "203dpi", widthDots: 384 },
      { paperWidth: "80mm", resolution: "180dpi", widthDots: 512 },
      { paperWidth: "80mm", resolution: "203dpi", widthDots: 576 },
    ]);
  });

  it("counts a column as one glyph wide, so the layout and the glyph table agree", () => {
    expect(GLYPH_WIDTH).toBe(DOTS_PER_COLUMN);
  });

  it("reads any other width as as many whole cells as fit, centred", () => {
    expect(gridForWidth(400)).toEqual({ widthDots: 400, columns: 33, offsetDots: 2 });
    expect(gridForWidth(48)).toEqual({ widthDots: 48, columns: 4, offsetDots: 0 });
    expect(gridForWidth(8)).toEqual({ widthDots: 8, columns: 0, offsetDots: 4 });
  });
});
