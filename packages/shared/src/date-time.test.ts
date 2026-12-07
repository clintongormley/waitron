import { expect, it, vi } from "vitest";
import {
  browserTimeZone,
  calendarDateFormatter,
  calendarDateKey,
  formatAbsoluteDate,
  formatAbsoluteTime,
  formatBusinessDate,
  formatChangeoverMoment,
  formatCalendarDay,
  formatClockTime,
  formatDayAndMonth,
  formatLogTimestamp,
  formatNumericMinute,
  formatRecentDate,
  formatRecentMinute,
  formatZoneName,
  subscribeLocalDay,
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
  ["ca-ES", "2026-11-06T12:09:00Z", "Avui 13:09"],
  ["ca-ES-valencia", "2026-11-05T22:59:00Z", "Ahir 23:59"],
  ["ca-ES", "2026-11-03T12:09:00Z", "3 de nov., 13:09"],
  ["ca-ES-valencia", "2025-11-03T12:09:00Z", "3 de nov. del 2025, 13:09"],
])("formats %s at %s as %s", (locale, at, expected) => {
  expect(
    formatRecentMinute(at, locale, {
      now: new Date("2026-11-06T17:00:00Z"),
      timeZone: "Europe/Madrid",
    }),
  ).toBe(expected);
});

it("uses the display zone across midnight and keeps calendar dates on their own day", () => {
  const options = { now: new Date("2026-01-01T05:01:00Z"), timeZone: "America/New_York" };
  const priorDay = "2026-01-01T04:59:00Z";
  expect(formatRecentMinute(priorDay, "en-GB", options)).toBe("Yesterday 23:59");
  expect(formatRecentDate(priorDay, "es-ES", options)).toBe("Ayer");
  expect(formatRecentDate("2026-01-01", "en-GB", options)).toBe("Today");
  expect(formatRecentDate("2024-11-03", "en-GB", options)).toBe("3 Nov 2024");
  expect(calendarDateKey(priorDay, options.timeZone)).toBe("2025-12-31");
  expect(formatClockTime(new Date(priorDay), options.timeZone)).toBe("23:59");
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

it("keeps seconds in the log and shows a day only across the display zone's midnight", () => {
  const options = { now: new Date("2026-11-06T15:15:00Z"), timeZone: "Asia/Tokyo" };
  expect(formatLogTimestamp("2026-11-06T15:09:04Z", "en-GB", options)).toBe("00:09:04");
  expect(formatLogTimestamp("2026-11-06T14:59:18Z", "en-GB", options)).toBe("Yesterday 23:59:18");
});

it("formats a changeover moment in the venue's zone, not the browser's", () => {
  expect(formatChangeoverMoment("2026-10-21T01:00:00.000Z", "Europe/Madrid", "en-GB")).toBe(
    "Wed 21 Oct, 03:00",
  );
});

it("keeps full dates at their stated day and projects timestamps into the selected zone", () => {
  const zone = "America/New_York";
  expect(formatAbsoluteDate("2026-01-01", "en-GB", zone)).toBe("1 Jan 2026");
  expect(formatAbsoluteDate("2026-01-01T04:59:00Z", "en-GB", zone)).toBe("31 Dec 2025");
  expect(formatAbsoluteTime("2026-01-01T04:59:07Z", "en-GB", { timeZone: zone })).toBe(
    "31 Dec 2025 23:59",
  );
  expect(
    formatAbsoluteTime("2026-01-01T04:59:07Z", "es-ES", { timeZone: zone, seconds: true }),
  ).toBe("31 dic 2025 23:59:07");
  const monrovia = { timeZone: "Africa/Monrovia", seconds: true };
  expect(formatAbsoluteTime("1970-01-01T00:00:07Z", "en-GB", monrovia)).toBe(
    "31 Dec 1969 23:15:37",
  );
  expect(formatNumericMinute(new Date(2026, 0, 1, 0, 5), "ja")).toBe("2026/01/01 00:05");
});

it("keeps locale punctuation in standalone clocks and names a chosen zone", () => {
  const at = new Date("2026-10-18T21:05:00Z");
  expect(formatClockTime(at, "Atlantic/Canary", "fi-FI")).toBe("22.05");
  expect(formatClockTime(new Date(2026, 9, 18, 22, 5), undefined, "fi-FI")).toBe("22.05");
  expect(formatZoneName(at, "en-GB", "UTC")).toBe("UTC");
  expect(formatZoneName(at, "en-GB", "Asia/Tokyo", "longGeneric")).toBe("Japan Standard Time");
});

it("keeps a calendar format in UTC even with a viewer zone in the options", () => {
  const options = { day: "numeric", month: "short", timeZone: "America/New_York" } as const;
  const format = calendarDateFormatter("en-GB", options);
  expect(format.format(new Date("2026-01-01T00:05:00Z"))).toBe("1 Jan");
  expect(calendarDateFormatter("en-GB", { ...options })).toBe(format);
});

it("reports the browser's own current time zone", () => {
  const formatter = new Intl.DateTimeFormat("en", { timeZone: "America/New_York" });
  const resolve = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions");
  resolve.mockReturnValueOnce(formatter.resolvedOptions());
  try {
    expect(browserTimeZone()).toBe("America/New_York");
  } finally {
    resolve.mockRestore();
  }
});

it("updates displayed dates at midnight and on return to a tab, and stops after the last listener leaves", () => {
  const at = new Date(2026, 0, 1, 23, 59);
  vi.useFakeTimers({ now: at });
  const page = new EventTarget();
  vi.stubGlobal("document", page);
  const redraw = vi.fn(() => formatRecentMinute(at, "en-GB"));
  const stop = subscribeLocalDay(redraw);
  const stopOther = subscribeLocalDay(() => {});
  try {
    expect(formatRecentMinute(at, "en-GB")).toBe("Today 23:59");
    page.dispatchEvent(new Event("visibilitychange"));
    vi.advanceTimersByTime(60_000);
    expect(redraw.mock.results.map((result) => result.value)).toEqual(["Yesterday 23:59"]);
    vi.setSystemTime(new Date(2026, 0, 3, 7));
    page.dispatchEvent(new Event("visibilitychange"));
    expect(redraw).toHaveLastReturnedWith("1 Jan 23:59");
    stopOther();
    expect(vi.getTimerCount()).toBe(1);
    stop();
    page.dispatchEvent(new Event("visibilitychange"));
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    stop();
    stopOther();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
