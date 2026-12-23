import { afterEach, expect, it, vi } from "vitest";
import * as dates from "../date-time.js";

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["Europe/Madrid", "hora de Europa central"],
  ["Atlantic/Canary", "hora de Europa occidental"],
])("writes the long zone name for %s in a Galician sentence", (zone, expected) => {
  expect(dates.formatZoneName(new Date("2026-10-18T21:05:00Z"), "gl-ES", zone, "longGeneric")).toBe(
    expected,
  );
});

it.each(["gl", "eu"])("formats %s dates without browser data", (language) => {
  const region = language + "-ES";
  const day = "2026-03-19";
  const instant = new Date("2026-03-18T23:15:00Z");
  const readings = (locale: string) => ({
    absolute: dates.formatAbsoluteDate(instant, locale, "Europe/Madrid"),
    business: dates.formatBusinessDate(day, locale),
    spoken: dates.formatSpokenDate(day, locale),
    cell: [
      dates.formatCalendarCellParts(day, locale),
      dates.formatCalendarCellParts(day, locale, false),
    ],
    clock: [
      dates.formatClockTime(instant, undefined, locale),
      dates.formatClockTime(instant, "Europe/Madrid", locale),
    ],
    numeric: dates.formatNumericMinute(instant, locale),
    day: dates.formatDayNumber(day, locale),
    short: dates.formatDayAndMonth(day, locale),
    zones: ["Europe/Madrid", "Atlantic/Canary"].map((zone) =>
      dates.formatZoneName(instant, locale, zone, "longGeneric"),
    ),
    week: Array.from({ length: 7 }, (_, i) =>
      dates.formatWeekday(new Date(Date.UTC(2026, 0, i + 1)), locale, "long"),
    ),
    weekdays: (["narrow", "short", "long"] as const).map((style) =>
      dates.formatWeekday(instant, locale, style),
    ),
    months: Array.from({ length: 12 }, (_, i) => [
      dates.formatMonthName(i + 1, locale),
      dates.formatMonthName(i + 1, locale, "short"),
    ]),
    monthSentence: dates.formatMonthInSentence("2026-03", locale),
    sameMonth: dates.formatDateRange(day, "2026-03-22", locale),
    nextMonth: dates.formatDateRange(day, "2026-04-04", locale),
    nextYear: dates.formatDateRange(day, "2027-01-02", locale),
  });
  expect(Intl.DateTimeFormat.supportedLocalesOf(language)).toEqual([language]);
  const expected = readings(language);
  // CLDR 48 omits the Basque suffix in a yearless cell. The fallback uses CLDR 49.
  if (language === "eu") expected.cell[1] = { before: "martxoaren ", after: "(a), osteguna" };
  const NativeDateTimeFormat = Intl.DateTimeFormat;
  const DateTimeFormat = class extends NativeDateTimeFormat {
    constructor(locale?: string, options?: Intl.DateTimeFormatOptions) {
      super(locale === region ? "ar-EG" : locale, options);
    }

    static override supportedLocalesOf(locales: Intl.LocalesArgument): string[] {
      return locales === region ? [] : NativeDateTimeFormat.supportedLocalesOf(locales);
    }
  };
  vi.stubGlobal("Intl", Object.create(Intl, { DateTimeFormat: { value: DateTimeFormat } }));

  expect(readings(region)).toEqual(expected);
});
