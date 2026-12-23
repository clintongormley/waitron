import { renderSavedPrintJobDocument } from "./print-job-document.js";
import { describe, expect, it } from "vitest";
import { formatOrderNumberSlip } from "./order-number-slip.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import {
  printedLines,
  printedCommands,
  commandNames,
  opensDrawer,
} from "./testing/decode-ticket.js";

describe("A964 collection language", () => {
  it.each([
    ["80mm", "203dpi", 42, 240],
    ["58mm", "180dpi", 1234, 210],
    ["58mm", "203dpi", 1234, 240],
  ] as const)(
    "fits the largest digits on %s at %s",
    (paperWidth, resolution, orderNumber, height) => {
      const bytes = formatOrderNumberSlip(
        { orderNumber, language: "es" },
        { paperWidth, resolution },
        "partial",
      );
      const lines = printedCommands(bytes).filter((command) => command.name === "GS v 0");
      expect(lines.map((line) => line.heightDots)).toEqual([30, height]);
      expect(lines[1]!.text?.trim()).toBe(String(orderNumber));
    },
  );

  it.each(["en", "es", "en-GB", "es-ES"] as const)(
    "prints a centered two-line %s slip at each supported layout",
    (language) => {
      for (const [paperWidth, resolution, width] of [
        ["58mm", "180dpi", 360],
        ["58mm", "203dpi", 384],
        ["80mm", "180dpi", 512],
        ["80mm", "203dpi", 576],
      ] as const) {
        const bytes = formatOrderNumberSlip(
          { orderNumber: 281, language },
          { paperWidth, resolution },
        );
        expect(printedLines(bytes).map((l) => l.trim())).toEqual([
          kitchenTicketWords(language).collectionOrder,
          "281",
          "",
        ]);
        const commands = printedCommands(bytes);
        const names = commandNames(bytes);
        expect(names.indexOf("GS L")).toBeLessThan(names.indexOf("ESC a"));
        expect(names.indexOf("GS W")).toBeLessThan(names.indexOf("ESC a"));
        const area = commands.find((c) => c.name === "GS W")!.bytes;
        expect(area[2]! + 256 * area[3]!).toBe(width);
        expect(names.filter((n) => n === "GS V")).toHaveLength(1);
        expect(opensDrawer(bytes)).toBe(false);
      }
    },
  );
});

it.each(["58mm", "80mm"] as const)(
  "reprints a collection bag on %s with the wanted time in Madrid",
  (paperWidth) => {
    const input = {
      orderNumber: 213,
      language: "en",
      bag: {
        language: "en",
        name: "Sam",
        wantedAt: "2026-03-29T01:15:00Z",
        timeZone: "Europe/Madrid",
        dishes: [
          { qty: "2.000", name: "Glass of lager" },
          { qty: "1.000", name: "Roast chicken" },
        ],
      },
    };
    const printer = { paperWidth, resolution: "203dpi" } as const;
    const bytes = formatOrderNumberSlip(input, printer);
    expect(
      printedCommands(bytes)
        .filter((line) => ["Sam", "03:15"].includes(line.text?.trim() ?? ""))
        .map((line) => line.heightDots),
    ).toEqual([60, 60]);
    expect(printedLines(bytes).map((line) => line.trim())).toEqual([
      kitchenTicketWords("en").collectionOrder,
      "213",
      "Sam",
      "03:15",
      expect.stringMatching(/^-+$/),
      "2 × Glass of lager",
      "1 × Roast chicken",
      "",
    ]);
    expect(opensDrawer(bytes)).toBe(false);
    expect(
      renderSavedPrintJobDocument({ version: 1, builder: "collection_ticket", input }, printer),
    ).toEqual(bytes);
  },
);
