import { expect, it } from "vitest";
import { lastIncludedDay } from "./cloud-billing-day.js";

it("is the day before `until`, in the screen's language", () => {
  expect(lastIncludedDay("2026-11-30", "en-GB")).toBe("29 November 2026");
  expect(lastIncludedDay("2026-03-01", "es")).toBe("28 de febrero de 2026");
});

it("keeps the calendar day when the exclusive end crosses into a new year", () => {
  expect(lastIncludedDay("2026-01-01", "en-GB")).toBe("31 December 2025");
});
