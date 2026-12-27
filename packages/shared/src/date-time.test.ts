import { fallbackDateFormat } from "./i18n/galician-date-format.js";
import { describe, expect, it, vi } from "vitest";
import {
  browserTimeZone,
  calendarDateKey,
  formatAbsoluteDate,
  formatAbsoluteTime,
  formatBusinessDate,
  formatCalendarCellParts,
  formatDayNumber,
  formatMonthName,
  formatSpokenDate,
  formatWeekday,
  formatChangeoverMoment,
  formatClockTime,
  formatDayAndMonth,
  formatLogTimestamp,
  formatNumericMinute,
  formatDateRange,
  formatMonthInSentence,
  formatMonthTitle,
  formatTimeRange,
  formatUpcomingDay,
  formatUpcomingMinute,
  formatWeekdayDate,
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
  ["ca-ES-valencia", "2026-11-06T12:09:00Z", "Hui 13:09"],
  ["ca-ES-valencia", "2026-11-05T22:59:00Z", "Ahir 23:59"],
  ["ca-ES", "2026-11-03T12:09:00Z", "3 de nov. 13:09"],
  ["ca-ES-valencia", "2025-11-03T12:09:00Z", "3 de nov. 2025 13:09"],
])("formats %s at %s as %s", (locale, at, expected) => {
  expect(
    formatRecentMinute(at, locale, {
      now: new Date("2026-11-06T17:00:00Z"),
      timeZone: "Europe/Madrid",
    }),
  ).toBe(expected);
});

it("joins two clock times in order across midnight", () => {
  expect(formatTimeRange("22:00", "02:00")).toBe("22:00–02:00");
});

it("uses the display zone across midnight and keeps calendar dates on their own day", () => {
  const options = { now: new Date("2026-01-01T05:01:00Z"), timeZone: "America/New_York" };
  const priorDay = "2026-01-01T04:59:00Z";
  expect(formatRecentMinute(priorDay, "en-GB", options)).toBe("Yesterday 23:59");
  expect(formatRecentDate(priorDay, "es-ES", options)).toBe("Ayer");
  expect(formatRecentDate("2026-01-01", "en-GB", options)).toBe("Today");
  expect(formatRecentDate("2026-01-01", "CA-es-Valencia", options)).toBe("Hui");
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
  expect(formatAbsoluteDate("2027-01-01", "en-GB")).toBe("1 Jan 2027");
  expect(formatAbsoluteDate("2027-01-01", "es-ES")).toBe("1 ene 2027");
  expect(formatAbsoluteDate("2026-12-31", "en-GB")).toBe("31 Dec 2026");
});

it("refuses a timestamp passed to a date-only display", () => {
  expect(() => formatDayAndMonth("2026-10-20T10:00", "en-GB")).toThrow(RangeError);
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
  expect(formatNumericMinute(new Date("2026-01-01T22:05:00Z"), "en-GB", "Asia/Tokyo")).toBe(
    "02/01/2026 07:05",
  );
  expect(formatNumericMinute(new Date(2026, 0, 1, 0, 5), "ja")).toBe("2026/01/01 00:05");
});

it("keeps locale punctuation in standalone clocks and names a chosen zone", () => {
  const at = new Date("2026-10-18T21:05:00Z");
  expect(formatClockTime(at, "Atlantic/Canary", "fi-FI")).toBe("22.05");
  expect(formatClockTime(new Date(2026, 9, 18, 22, 5), undefined, "fi-FI")).toBe("22.05");
  expect(formatZoneName(at, "en-GB", "UTC")).toBe("UTC");
  expect(formatZoneName(at, "en", "America/New_York")).toBe("EDT");
  expect(formatZoneName(at, "en-GB", "Asia/Tokyo", "longGeneric")).toBe("Japan Standard Time");
});

it.each([
  ["ca-ES", /^\p{Ll}+ d’Europa central$/u],
  ["ca-ES-valencia", /^\p{Ll}+ d’Europa central$/u],
  ["es-ES", /^\p{Ll}+ de Europa central$/u],
  ["en-GB", /^Central European Time$/],
])("writes a long zone name so it can sit inside a sentence (%s)", (locale, name) => {
  expect(
    formatZoneName(new Date("2026-10-18T21:05:00Z"), locale, "Europe/Madrid", "longGeneric"),
  ).toMatch(name);
});

it("keeps Catalan short names and unnamed zones' capitals", () => {
  const at = new Date("2026-10-18T21:05:00Z");
  expect(formatZoneName(at, "ca-ES", "Europe/Madrid")).toBe("CEST");
  expect(formatZoneName(at, "ca-ES", "Etc/GMT+5", "longGeneric")).toBe("GMT-05:00");
});

it("keeps the locale's own day punctuation for German civil dates", () => {
  expect(formatAbsoluteDate("2026-12-07", "de-DE")).toBe("7. Dez. 2026");
});

it("names calendar cells in their own language on the stored calendar day", () => {
  const day = "2026-12-07";
  expect(formatDayNumber(day, "en-US")).toBe("7");
  expect(formatWeekday(day, "en-US", "narrow")).toBe("M");
  expect(formatWeekday(day, "es-ES", "narrow")).toBe("L");
  expect(formatWeekday(day, "ca-ES", "long")).toBe("dilluns");
  expect(formatWeekday(day, "ca-ES-valencia", "long")).toBe("dilluns");
  expect(formatMonthName(9, "en", "short")).toBe("Sep");
  expect(formatMonthName(9, "es", "short")).toBe("sep");
  expect(formatMonthName(12, "ca-ES-valencia")).toBe("desembre");
  expect(formatSpokenDate(day, "en-US")).toBe("Monday, 7 December 2026");
  expect(formatSpokenDate(day, "es")).toBe("lunes, 7 de diciembre de 2026");
});

it("preserves the words around the grid’s day number in spoken labels", () => {
  expect(formatCalendarCellParts("2026-12-08", "en")).toEqual({
    before: "Tuesday, ",
    after: " December 2026",
  });
  expect(formatCalendarCellParts("2026-12-08", "es")).toEqual({
    before: "martes, ",
    after: " de diciembre de 2026",
  });
  expect(formatCalendarCellParts("2026-12-08", "es", false)).toEqual({
    before: "martes, ",
    after: " de diciembre",
  });
});

it("keeps the Valencian wording in a trading-day heading", () => {
  expect(formatBusinessDate("2026-12-01", "ca-ES-valencia")).toBe("dt. 1 de des.");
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

/** "_" marks a no-break space: a week title may break only after its dash. */
const kept = (title: string) => title.replaceAll("_", "\u00a0");

it("names a week inside one month by its days, short month and year", () => {
  expect(formatDateRange("2026-12-07", "2026-12-13", "en")).toBe(kept("7_– 13_Dec_2026"));
  expect(formatDateRange("2026-12-07", "2026-12-13", "es")).toBe(kept("7–13_dic_2026"));
});

it("names a one-day range as one date", () => {
  expect(formatDateRange("2026-10-25", "2026-10-25", "en")).toBe(kept("25_Oct_2026"));
});

it("names a week across two months with both months", () => {
  expect(formatDateRange("2026-11-30", "2026-12-06", "en")).toBe(kept("30_Nov_– 6_Dec_2026"));
  expect(formatDateRange("2026-11-30", "2026-12-06", "es")).toBe(kept("30_nov_– 6_dic_2026"));
});

it("names a week across two years with both years", () => {
  expect(formatDateRange("2026-12-28", "2027-01-03", "en")).toBe(kept("28_Dec_2026_– 3_Jan_2027"));
  expect(formatDateRange("2026-12-28", "2027-01-03", "es")).toBe(kept("28_dic_2026_– 3_ene_2027"));
});

it("cuts a month to its first three letters", () => {
  expect(formatDateRange("2026-09-07", "2026-09-13", "es")).toBe(kept("7–13_sep_2026"));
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
  expect(formatDateRange("2026-12-07", "2026-12-13", "en-US")).toBe(kept("7_– 13_Dec_2026"));
});

it.each([
  ["en-US", "7 Sep 2026", "7 Sep", "Mon 7 Sep"],
  ["es", "7 sep 2026", "7 sep", "lun 7 sep"],
])("uses the approved September abbreviation for %s", (locale, full, dayMonth, tradingDay) => {
  const day = "2026-09-07";
  const now = new Date("2026-09-12T08:00:00Z");
  expect(formatAbsoluteDate(day, locale)).toBe(full);
  expect(formatDayAndMonth(day, locale)).toBe(dayMonth);
  expect(formatBusinessDate(day, locale)).toBe(tradingDay);
  expect(formatRecentDate(day, locale, { now, timeZone: "UTC" })).toBe(dayMonth);
  expect(formatRecentMinute(`${day}T08:04:00Z`, locale, { now, timeZone: "UTC" })).toBe(
    `${dayMonth} 08:04`,
  );
});

it.each(["ca-ES", "ca-ES-valencia"])("keeps Catalan month wording for %s", (locale) => {
  expect(formatMonthTitle("2026-12", locale)).toBe("Desembre del 2026");
  expect(formatAbsoluteDate("2026-12-07", locale)).toBe("7 de des. 2026");
  expect(formatDateRange("2026-12-07", "2026-12-13", locale)).toBe(kept("7–13_de_des._2026"));
});

it.each([
  ["2026-12-14", "2026-12-20", "14–20_dec._2026"],
  ["2026-11-30", "2026-12-06", "30_nov._– 6_dec._2026"],
  ["2026-12-28", "2027-01-03", "28_dec._2026_– 3_xan._2027"],
])("uses compact Galician date ranges from %s to %s", (from, to, expected) => {
  expect(formatDateRange(from, to, "gl-ES")).toBe(kept(expected));
});

it("uses compact Galician day and time labels", () => {
  expect(formatDayAndMonth("2026-10-15", "gl-ES")).toBe("15 out.");
  expect(formatAbsoluteTime("2026-10-16T10:01:00Z", "gl-ES", { timeZone: "UTC" })).toBe(
    "16 out. 2026 10:01",
  );
  expect(formatMonthTitle("2026-10", "gl-ES")).toBe("Outubro de 2026");
});

describe("a visit to come", () => {
  const options = { now: new Date("2026-12-24T22:30:00Z"), timeZone: "Europe/Madrid" };

  it.each([
    ["en-GB", "Today 21:00", "Fri 8 Jan 21:00", "Fri 14 Jan 2028 21:00"],
    ["es-ES", "Hoy 21:00", "vie 8 ene 21:00", "vie 14 ene 2028 21:00"],
    ["ca-ES", "Avui 21:00", "dv. 8 de gen. 21:00", "dv. 14 de gen. 2028 21:00"],
    ["ca-ES-valencia", "Hui 21:00", "dv. 8 de gen. 21:00", "dv. 14 de gen. 2028 21:00"],
    ["gl-ES", "Hoxe 21:00", "ven. 8 xan. 21:00", "ven. 14 xan. 2028 21:00"],
  ])("names its weekday in %s, and its year only a year away", (locale, today, soon, far) => {
    const shown = (day: string) => formatUpcomingMinute(`${day}T20:00:00Z`, locale, options);
    expect.soft(shown("2026-12-24")).toBe(today);
    expect.soft(shown("2027-01-08")).toBe(soon);
    expect.soft(shown("2028-01-14")).toBe(far);
  });

  it("gives the year from the same day of the next year on", () => {
    const shown = (day: string) => formatUpcomingMinute(`${day}T20:00Z`, "en-GB", options);
    expect(shown("2027-12-23")).toBe("Thu 23 Dec 21:00");
    expect(shown("2027-12-24")).toBe("Fri 24 Dec 2027 21:00");
  });

  it("reads an instant in the venue's zone", () => {
    expect(formatUpcomingMinute("2026-12-24T22:45:00Z", "en-GB", options)).toBe("Today 23:45");
    expect(formatUpcomingMinute("2026-12-24T23:15:00Z", "en-GB", options)).toBe("Fri 25 Dec 00:15");
  });

  it("names a day of its own by the same rule", () => {
    const shown = (day: string) => formatUpcomingDay(day, "en-GB", options);
    expect([shown("2026-12-24"), shown("2027-01-09"), shown("2027-12-24")]).toEqual([
      "Today",
      "Sat 9 Jan",
      "Fri 24 Dec 2027",
    ]);
    expect(formatWeekdayDate("2027-01-09", "en-GB")).toBe("Sat 9 Jan 2027");
  });
});

it("can leave out the year for one or more days", () => {
  expect.soft(formatDateRange("2026-12-07", "2026-12-07", "en", false)).toBe(kept("7_Dec"));
  expect(formatDateRange("2026-12-07", "2026-12-13", "eu-ES", false)).toBe(kept("abe._7–13"));
});

it("omits the season placeholder year for yearless Basque and Galician ranges without browser locale data", () => {
  const range = (pattern: "shortDate" | "shortDateWithYear", locale: "eu" | "gl" = "eu") =>
    fallbackDateFormat(locale, pattern, { month: "short" })
      .formatRangeToParts(new Date("2000-09-01"), new Date("2000-09-30"))
      .map(({ value }) => value)
      .join("");
  expect(range("shortDateWithYear")).toBe("2000(e)ko ira. 1–30");
  expect(range("shortDate")).toBe("ira. 1–30");
  expect(range("shortDate", "gl")).toBe("1–30 de set.");
});
