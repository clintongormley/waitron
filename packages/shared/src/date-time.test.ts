import { expect, it } from "vitest";
import {
  formatBusinessDate,
  formatCalendarDay,
  formatClockTime,
  formatDayAndMonth,
  formatLogTimestamp,
  formatRecentDate,
  formatRecentMinute,
} from "./index.js";

it.each([
  ["en-GB", "2026-11-06T12:09:00Z", "Today 13:09"],
  ["en-GB", "2026-11-05T22:59:00Z", "Yesterday 23:59"],
  ["en-GB", "2026-11-03T12:09:00Z", "3 Nov 13:09"],
  ["en-GB", "2025-11-03T12:09:00Z", "3 Nov 2025 13:09"],
  ["es-ES", "2026-11-06T12:09:00Z", "Hoy 13:09"],
  ["es-ES", "2026-11-05T22:59:00Z", "Ayer 23:59"],
  ["es-ES", "2026-11-03T12:09:00Z", "3 nov 13:09"],
  ["es-ES", "2025-11-03T12:09:00Z", "3 nov 2025 13:09"],
])("formats %s at %s as %s", (locale, at, expected) => {
  expect(
    formatRecentMinute(at, locale, {
      now: new Date("2026-11-06T17:00:00Z"),
      timeZone: "Europe/Madrid",
    }),
  ).toBe(expected);
});

it("uses the display zone across midnight and a year boundary", () => {
  expect(
    formatRecentMinute("2026-01-01T04:59:00Z", "en-GB", {
      now: new Date("2026-01-01T05:01:00Z"),
      timeZone: "America/New_York",
    }),
  ).toBe("Yesterday 23:59");
});

it("calls the 23-hour spring-change day yesterday from the next local midnight", () => {
  expect(
    formatRecentMinute("2026-03-08T05:00:00Z", "en-GB", {
      now: new Date("2026-03-09T04:00:00Z"),
      timeZone: "America/New_York",
    }),
  ).toBe("Yesterday 00:00");
});

it("uses the local clock across a month end when no display zone is supplied", () => {
  const at = new Date(2026, 0, 31, 0, 9);
  const now = new Date(2026, 1, 1, 0, 1);
  expect(formatRecentMinute(at, "en-GB", { now })).toBe("Yesterday 00:09");
});

it("keeps weekday, date and date-with-year wording in English and Spanish", () => {
  expect(formatBusinessDate("2026-10-20", "en-GB")).toBe("Tue 20 Oct");
  expect(formatBusinessDate("2026-10-20", "es-ES")).toBe("mar 20 oct");
  expect(formatDayAndMonth("2026-10-20", "en-GB")).toBe("20 Oct");
  expect(formatDayAndMonth("2026-10-20", "es-ES")).toBe("20 oct");
  expect(formatDayAndMonth("2026-12-31", "en-GB")).toBe("31 Dec");
  expect(formatDayAndMonth("2027-01-01", "en-GB")).toBe("1 Jan");
  expect(formatCalendarDay("2027-01-01", "en-GB")).toBe("1 Jan 2027");
  expect(formatCalendarDay("2027-01-01", "es-ES")).toBe("1 ene 2027");
  expect(formatCalendarDay("2026-12-31", "en-GB")).toBe("31 Dec 2026");
});

it("refuses a timestamp passed to a date-only display", () => {
  expect(() => formatCalendarDay("2026-10-20T10:00", "en-GB")).toThrow(RangeError);
});

it("uses the display zone for instants while keeping the day of a calendar date", () => {
  const options = { now: new Date("2026-01-02T05:10:00Z"), timeZone: "America/New_York" };
  expect(formatRecentDate("2026-01-02", "en-GB", options)).toBe("Today");
  expect(formatRecentDate("2026-01-02T04:30:00Z", "es-ES", options)).toBe("Ayer");
  expect(formatRecentDate("2025-11-03", "en-GB", options)).toBe("3 Nov 2025");
});

it("uses the 24-hour clock in the requested zone and in the local zone", () => {
  expect(formatClockTime("2026-12-01T22:09:00Z", "Europe/Madrid")).toBe("23:09");
  expect(formatClockTime(new Date(2026, 11, 1, 23, 9))).toBe("23:09");
});

it("keeps seconds in the log and shows a day only across the display zone's midnight", () => {
  const options = { now: new Date("2026-11-06T15:15:00Z"), timeZone: "Asia/Tokyo" };
  expect(formatLogTimestamp("2026-11-06T15:09:04Z", "en-GB", options)).toBe("00:09:04");
  expect(formatLogTimestamp("2026-11-06T14:59:18Z", "en-GB", options)).toBe("Yesterday 23:59:18");
});
