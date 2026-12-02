import { execFileSync } from "node:child_process";
import { expect, it } from "vitest";
import {
  formatBusinessDate,
  formatCalendarDay,
  formatDayAndMonth,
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

it("follows a change to the local zone while preserving date-only values", () => {
  // Node only applies changes to TZ in the main thread.
  // The formatter is a standalone module, so the child can load it directly with Node.
  const moduleUrl = new URL("./date-time.ts", import.meta.url).href;
  const output = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
        import { formatRecentMinute, formatBusinessDate, formatDayAndMonth, formatCalendarDay }
          from ${JSON.stringify(moduleUrl)};
        const at = "2026-11-06T00:09:00Z";
        const options = { now: new Date("2026-11-06T06:00:00Z") };
        console.log(formatRecentMinute(at, "en-GB", options));
        process.env.TZ = "America/New_York";
        console.log(formatRecentMinute(at, "en-GB", options));
        for (const zone of ["America/New_York", "Europe/Madrid"]) {
          process.env.TZ = zone;
          console.log(formatBusinessDate("2027-01-01", "en-GB"));
          console.log(formatDayAndMonth("2027-01-01", "en-GB"));
          console.log(formatCalendarDay("2027-01-01", "en-GB"));
        }
      `,
    ],
    { env: { ...process.env, TZ: "UTC" }, encoding: "utf8", timeout: 4_000 },
  );
  expect(output.trim().split("\n")).toEqual([
    "Today 00:09",
    "Yesterday 19:09",
    "Fri 1 Jan",
    "1 Jan",
    "1 Jan 2027",
    "Fri 1 Jan",
    "1 Jan",
    "1 Jan 2027",
  ]);
});
