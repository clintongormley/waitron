import { expect, test } from "vitest";
import {
  conjunctionListParts,
  disjunctionList,
  formatAbsoluteDate,
  formatBusinessDate,
  formatCalendarCellParts,
  formatClockTime,
  formatDateRange,
  formatDayAndMonth,
  formatDecimalNumber,
  formatDuration,
  formatElapsedAgo,
  formatMoney,
  formatMonthTitle,
  formatNumericMinute,
  formatPercent,
  formatRelativeDay,
  formatRelativeTime,
  formatSpokenDate,
  formatWeekday,
  formatZoneName,
  numberFormat,
} from "@waitron/shared";

const day = "2026-01-15";
const eu = "eu-ES";
test.each([
  ["absolute date", () => formatAbsoluteDate(day, eu), "2026 urt. 15(a)"],
  ["spoken date", () => formatSpokenDate(day, eu), "2026(e)ko urtarrilaren 15(a), osteguna"],
  ["business date", () => formatBusinessDate(day, eu), "og. 15 urt."],
  ["short date", () => formatDayAndMonth(day, "eu"), "urt. 15(a)"],
  ["month", () => formatMonthTitle("2026-01", eu), "2026(e)ko urtarrila"],
  ["weekday", () => formatWeekday(day, eu, "narrow"), "O"],
  ["range", () => formatDateRange(day, "2026-01-17", eu), "2026(e)ko\u00a0urt.\u00a015–17"],
  ["midnight", () => formatClockTime(day + "T23:05:00Z", "Europe/Madrid", eu), "00:05"],
  [
    "zone",
    () => formatZoneName(new Date(day), eu, "Europe/Madrid", "longGeneric"),
    "Europako erdialdeko ordua",
  ],
  [
    "numeric minute",
    () => formatNumericMinute(new Date(2026, 0, 15, 12, 5), eu),
    "2026/01/15 12:05",
  ],
  ["yesterday", () => formatRelativeDay(1, eu), "Atzo"],
  ["now", () => formatRelativeTime(0, "second", eu, "auto"), "orain"],
  ["future", () => formatRelativeTime(2, "minute", eu), "2 minutu barru"],
  ["past", () => formatElapsedAgo(0, 172800000, eu), "duela 2 egun"],
  ["hours ago", () => formatElapsedAgo(0, 7200000, eu), "duela 2 h"],
  ["duration", () => formatDuration(3720000, eu), "1 ordu eta 2 minutu"],
  ["fraction", () => formatDuration(550, eu), "0,5 segundo"],
  ["count", () => numberFormat(eu, {}).format(1234), "1.234"],
  ["decimal", () => formatDecimalNumber(-2.5, eu, 2), "−2,5"],
  ["amount", () => formatMoney("43.50", eu), "43,50\u00a0€"],
  ["negative percent", () => formatPercent(-1.5, eu), "−%\u00a01,5"],
  ["percent", () => formatPercent(21, eu), "%\u00a021"],
  ["choices", () => disjunctionList(["A", "B", "C"], eu), "A, B edo C"],
])("formats a Basque %s in Chromium", (_, read, expected) => expect(read()).toBe(expected));

test("keeps the day and each list element separate from surrounding words", () => {
  expect(formatCalendarCellParts(day, eu, false)).toEqual({
    before: "urtarrilaren ",
    after: "(a), osteguna",
  });
  expect(conjunctionListParts(["A", "B"], eu)).toEqual([
    { type: "element", value: "A" },
    { type: "literal", value: " eta " },
    { type: "element", value: "B" },
  ]);
});
