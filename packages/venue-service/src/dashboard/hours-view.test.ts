import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import {
  format,
  formatDayHeading,
  formatLongDate,
  formatMonthName,
  formatMonthDay,
  formatShortDate,
  formatWeekday,
} from "./hours-view.js";

beforeEach(() => setLocale("en"));
afterEach(() => setLocale("en"));

it("fills each placeholder from its value", () => {
  expect(format("season.preview_range", { name: "Summer", from: "1 Jun", to: "31 Aug" })).toBe(
    "Summer runs 1 Jun – 31 Aug.",
  );
});

it("inserts a value containing $& as written", () => {
  expect(
    format("season.preview_range", { name: "Summer $&", from: "1 Jun $'", to: "31 Aug" }),
  ).toBe("Summer $& runs 1 Jun $' – 31 Aug.");
});

it("does not fill a placeholder that arrived inside another value", () => {
  expect(
    format("season.preview_range", { name: "Summer {from}", from: "1 Jun", to: "31 Aug" }),
  ).toBe("Summer {from} runs 1 Jun – 31 Aug.");
});

it("leaves a placeholder with no value as it is", () => {
  expect(format("season.preview_range", { name: "Summer" })).toBe("Summer runs {from} – {to}.");
});

it.each([
  "cellText",
  "unbrokenRanges",
  "keyOf",
  "isDefaultStation",
  "weekCellOf",
  "standardText",
  "storedCells",
  "dateValue",
])(
  "the shared date formatter no longer offers the retired station-hours renderer %s",
  async (method) => {
    const api = await import("./hours-view.js");
    expect(api).not.toHaveProperty(method);
  },
);

it("names a weekday narrow or in full, and follows a change of language", () => {
  expect(formatMonthName(9)).toBe("September");
  expect(formatMonthName(9, "short")).toBe("Sep");
  expect(formatWeekday("2024-01-01", "narrow")).toBe("M");
  expect(formatWeekday("2024-01-01", "long")).toBe("Monday");
  expect(formatLongDate("2026-10-12")).toBe("Monday, 12 October 2026");
  setLocale("es");
  expect(formatMonthName(9)).toBe("septiembre");
  expect(formatMonthName(9, "short")).toBe("sep");
  expect(formatWeekday("2024-01-01", "narrow")).toBe("L");
  expect(formatWeekday("2024-01-01", "long")).toBe("lunes");
  expect(formatLongDate("2026-10-12")).toBe("lunes, 12 de octubre de 2026");
  setLocale("en");
  expect(formatLongDate("2026-10-12")).toBe("Monday, 12 October 2026");
});

describe("formatDayHeading", () => {
  it("heads a day with its weekday, day and short month", () => {
    expect(formatDayHeading("2026-10-12")).toBe("Mon 12 Oct");
  });
});

it.each([
  ["en", "Sep"],
  ["es", "sep"],
])("uses three-letter short months across Calendar dates in %s", (language, month) => {
  setLocale(language!);
  expect(formatMonthDay("09-12")).toBe(`12 ${month}`);
  expect(formatShortDate("2026-09-12", true)).toBe(`12 ${month} 2026`);
  expect(formatShortDate("2026-09-12", false)).toBe(`12 ${month}`);
  expect(formatDayHeading("2026-09-12")).toContain(month);
});
