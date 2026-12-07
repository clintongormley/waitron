import { expect, it } from "vitest";
import { formatMonthInSentence, formatMonthTitle, formatWeekTitle } from "./index.js";

/** "_" marks a no-break space: a week title may break only after its dash. */
const kept = (title: string) => title.replaceAll("_", "\u00a0");

it("names a week inside one month by its days, short month and year", () => {
  expect(formatWeekTitle("2026-12-07", "2026-12-13", "en")).toBe(kept("7_– 13_Dec_2026"));
  expect(formatWeekTitle("2026-12-07", "2026-12-13", "es")).toBe(kept("7–13_dic_2026"));
});

it("names a week across two months with both months", () => {
  expect(formatWeekTitle("2026-11-30", "2026-12-06", "en")).toBe(kept("30_Nov_– 6_Dec_2026"));
  expect(formatWeekTitle("2026-11-30", "2026-12-06", "es")).toBe(kept("30_nov_– 6_dic_2026"));
});

it("names a week across two years with both years", () => {
  expect(formatWeekTitle("2026-12-28", "2027-01-03", "en")).toBe(kept("28_Dec_2026_– 3_Jan_2027"));
  expect(formatWeekTitle("2026-12-28", "2027-01-03", "es")).toBe(kept("28_dic_2026_– 3_ene_2027"));
});

it("cuts a month to its first three letters", () => {
  expect(formatWeekTitle("2026-09-07", "2026-09-13", "es")).toBe(kept("7–13_sep_2026"));
});

it("names a month in full with its year, its first letter a capital and 'de' in Spanish", () => {
  expect(formatMonthTitle("2026-12", "en")).toBe("December 2026");
  expect(formatMonthTitle("2026-12", "es")).toBe("Diciembre de 2026");
});

it("keeps a Spanish month lowercase inside a sentence", () => {
  expect(formatMonthInSentence("2026-12", "en")).toBe("December 2026");
  expect(formatMonthInSentence("2026-12", "es")).toBe("diciembre de 2026");
  expect(formatMonthInSentence("2026-01", "es-ES")).toBe("enero de 2026");
});

it("reads a full locale tag by its language", () => {
  expect(formatMonthTitle("2026-01", "es-ES")).toBe("Enero de 2026");
  expect(formatWeekTitle("2026-12-07", "2026-12-13", "en-US")).toBe(kept("7_– 13_Dec_2026"));
});
