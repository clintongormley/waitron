import { expect, it } from "vitest";
import { formatMonthTitle, formatWeekTitle } from "./index.js";

it("names a week inside one month by its days, short month and year", () => {
  expect(formatWeekTitle("2026-12-07", "2026-12-13", "en")).toBe("7 – 13 Dec 2026");
  expect(formatWeekTitle("2026-12-07", "2026-12-13", "es")).toBe("7–13 dic 2026");
});

it("names a week across two months with both months", () => {
  expect(formatWeekTitle("2026-11-30", "2026-12-06", "en")).toBe("30 Nov – 6 Dec 2026");
  expect(formatWeekTitle("2026-11-30", "2026-12-06", "es")).toBe("30 nov – 6 dic 2026");
});

it("names a week across two years with both years", () => {
  expect(formatWeekTitle("2026-12-28", "2027-01-03", "en")).toBe("28 Dec 2026 – 3 Jan 2027");
  expect(formatWeekTitle("2026-12-28", "2027-01-03", "es")).toBe("28 dic 2026 – 3 ene 2027");
});

it("cuts a month to its first three letters", () => {
  expect(formatWeekTitle("2026-09-07", "2026-09-13", "es")).toBe("7–13 sep 2026");
});

it("names a month in full with its year, its first letter a capital and 'de' in Spanish", () => {
  expect(formatMonthTitle("2026-12", "en")).toBe("December 2026");
  expect(formatMonthTitle("2026-12", "es")).toBe("Diciembre de 2026");
});

it("reads a full locale tag by its language", () => {
  expect(formatMonthTitle("2026-01", "es-ES")).toBe("Enero de 2026");
  expect(formatWeekTitle("2026-12-07", "2026-12-13", "en-US")).toBe("7 – 13 Dec 2026");
});
