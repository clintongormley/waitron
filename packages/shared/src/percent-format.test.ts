import { expect, it, vi } from "vitest";
import {
  formatBytes,
  formatPercent,
  formatMoney,
  formatDuration,
  formatDecimalNumber,
} from "./index.js";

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

it("keeps Galician and Basque number patterns without native locale data", () => {
  const NumberFormat = class extends Intl.NumberFormat {
    constructor(locale: string, options: Intl.NumberFormatOptions) {
      super(locale === "gl-ES" || locale === "eu-ES" ? "en-US" : locale, options);
    }

    static override supportedLocalesOf(): string[] {
      return [];
    }
  };
  vi.stubGlobal("Intl", Object.create(Intl, { NumberFormat: { value: NumberFormat } }));
  try {
    expect(formatPercent(1234.5, "gl-ES", 2, 2)).toBe("1\u00a0234,50\u00a0%");
    expect(formatPercent(-2.5, "eu-ES")).toBe("−%\u00a02,5");
    expect(formatPercent(21, "eu-ES")).toBe("%\u00a021");
    expect(formatPercent(1234.5, "eu-ES")).toBe("%\u00a01.234,5");
    expect(formatBytes(1_234e9, "eu-ES")).toBe("1.234 GB");
    expect(formatMoney("1234.50", "eu-ES")).toBe("1.234,50\u00a0€");
    expect(formatDecimalNumber(-1.5, "eu-ES", 1)).toBe("−1,5");
    expect(formatDuration(90000000, "eu-ES")).toBe("1 egun eta 1 ordu");
    expect(formatDuration(61500, "eu-ES")).toBe("1 minutu eta 1 segundo");
  } finally {
    vi.unstubAllGlobals();
  }
});
