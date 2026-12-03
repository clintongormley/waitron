import { expect, it } from "vitest";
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
