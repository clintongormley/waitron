import { expect, it, vi } from "vitest";
import { formatPercent } from "./index.js";

it("uses the locale's percent sign spacing and decimal separator", () => {
  expect(formatPercent(10, "en-GB")).toBe("10%");
  expect(formatPercent(10.25, "es-ES")).toBe("10,25\u00a0%");
  expect(formatPercent(10, "es-ES")).toBe("10\u00a0%");
});

it("keeps the precision a report or label asks for", () => {
  expect(formatPercent(12, "en-GB", 1, 1)).toBe("12.0%");
  expect(formatPercent(87.49, "en-GB", 0)).toBe("87%");
  expect(formatPercent(12.345, "en-GB", 3)).toBe("12.345%");
});

it("keeps Galician percent grouping and precision without native locale data", () => {
  const NumberFormat = class extends Intl.NumberFormat {
    constructor(locale: string, options: Intl.NumberFormatOptions) {
      super(locale === "gl-ES" ? "en-US" : locale, options);
    }

    static override supportedLocalesOf(): string[] {
      return [];
    }
  };
  vi.stubGlobal("Intl", Object.create(Intl, { NumberFormat: { value: NumberFormat } }));
  try {
    expect(formatPercent(1234.5, "gl-ES", 2, 2)).toBe("1\u00a0234,50\u00a0%");
  } finally {
    vi.unstubAllGlobals();
  }
});
