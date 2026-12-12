import { expect, test } from "vitest";
import {
  currencySymbol,
  formatAbsoluteDate,
  formatBusinessDate,
  formatCalendarCellParts,
  formatClockTime,
  formatDateRange,
  formatDecimalNumber,
  formatDayAndMonth,
  formatDayNumber,
  formatDuration,
  formatElapsedAgo,
  formatMoney,
  formatMonthInSentence,
  formatMonthName,
  formatMonthTitle,
  formatNumericMinute,
  formatPercent,
  formatRelativeDay,
  formatSpokenDate,
  formatWeekday,
  formatWholeEuros,
} from "@waitron/shared";

const day = "2026-12-11";
const month = "2026-12";
const locale = "gl-ES";

test.each([
  ["absolute date", () => formatAbsoluteDate(day, locale), "11 de dec. de 2026"],
  ["short date", () => formatDayAndMonth(day, "gl"), "11 de dec."],
  ["business date", () => formatBusinessDate(day, locale), "ven. 11 dec."],
  ["spoken date", () => formatSpokenDate(day, locale), "venres, 11 de decembro de 2026"],
  ["short month", () => formatMonthName(12, locale, "short"), "dec."],
  ["month in a sentence", () => formatMonthInSentence(month, locale), "decembro de 2026"],
  ["month heading", () => formatMonthTitle(month, locale), "Decembro de 2026"],
  ["narrow weekday", () => formatWeekday(day, locale, "narrow"), "V"],
  ["short weekday", () => formatWeekday(day, locale, "short"), "ven."],
  ["long weekday", () => formatWeekday(day, locale, "long"), "venres"],
  ["day number", () => formatDayNumber(day, locale), "11"],
  [
    "numeric minute",
    () => formatNumericMinute(new Date(2026, 11, 11, 13, 5), locale),
    "11/12/2026 13:05",
  ],
  ["Madrid clock", () => formatClockTime(day + "T12:05:00Z", "Europe/Madrid", locale), "13:05"],
  [
    "Madrid after midnight",
    () => formatAbsoluteDate(new Date("2026-12-10T23:05:00Z"), locale, "Europe/Madrid"),
    "11 de dec. de 2026",
  ],
  ["yesterday", () => formatRelativeDay(1, locale), "Onte"],
  ["hours ago", () => formatElapsedAgo(0, 3 * 3_600_000, locale), "hai 3 h"],
  ["days ago", () => formatElapsedAgo(0, 2 * 86_400_000, locale), "hai 2 días"],
  ["long duration", () => formatDuration(3_720_000, locale), "1 hora e 2 minutos"],
  ["negative money", () => formatMoney("-1234.50", locale), "−1\u00a0234,50\u00a0€"],
  ["grouped money", () => formatMoney("12345.60", locale), "12\u00a0345,60\u00a0€"],
  ["whole euros", () => formatWholeEuros("-1234.50", locale), "−1\u00a0235\u00a0€"],
  ["negative amount rounding to zero", () => formatMoney("-0.004", locale), "0,00\u00a0€"],
  ["percent", () => formatPercent(1.5, locale), "1,5\u00a0%"],
  ["bare rate", () => formatDecimalNumber(7.5, locale, 2), "7,5"],
])("formats a Galician %s in Chromium", (_, format, expected) => {
  expect(format()).toBe(expected);
});

test("keeps Galician range spacing and the spoken words around a grid day", () => {
  expect
    .soft(formatDateRange(day, "2026-12-13", locale))
    .toBe("11–13\u00a0de\u00a0dec.\u00a0de\u00a02026");
  expect
    .soft(formatDateRange(day, "2027-01-03", locale))
    .toBe("11\u00a0de\u00a0dec.\u00a0de\u00a02026\u00a0– 3\u00a0de\u00a0xan.\u00a0de\u00a02027");
  expect
    .soft(formatDateRange("2026-02-11", "2026-03-13", locale))
    .toBe("11\u00a0de\u00a0feb.\u00a0– 13\u00a0de\u00a0mar.\u00a0de\u00a02026");
  expect.soft(formatCalendarCellParts(day, locale)).toEqual({
    before: "venres, ",
    after: " de decembro de 2026",
  });
  expect(formatCalendarCellParts(day, locale, false)).toEqual({
    before: "venres, ",
    after: " de decembro",
  });
});

test("places the euro sign after a Galician amount", () => {
  expect(currencySymbol(locale, true)).toEqual({ side: "after", symbol: "\u00a0€" });
});
