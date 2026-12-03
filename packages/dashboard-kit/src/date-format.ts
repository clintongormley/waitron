import {
  formatBusinessDate as sharedBusinessDate,
  formatCalendarDay as sharedCalendarDay,
  formatChangeoverMoment as sharedChangeoverMoment,
  formatDayAndMonth as sharedDayAndMonth,
} from "@waitron/shared";
import { currentLocale } from "./i18n.js";

/** An ISO-8601 instant as `YYYY-MM-DD HH:MM` in the BROWSER's local timezone, not UTC: an operator
 * reads it against the clock on the wall. */
export function formatIsoMinute(iso: string): string {
  const at = new Date(iso);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/** One formatter per locale and options, shared: building one costs far more than using it, and
 *  render paths format on every render. */
export function dateTimeFormat(
  locale: string,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale} ${JSON.stringify(options)}`;
  let formatter = formatters.get(key);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat(locale, options);
    formatters.set(key, formatter);
  }
  return formatter;
}

export function formatChangeoverMoment(
  iso: string,
  timeZone: string,
  locale: string = currentLocale(),
): string {
  return sharedChangeoverMoment(iso, timeZone, locale);
}

/** A `YYYY-MM-DD` business date names a calendar day, so it is read in UTC, never the browser's zone. */
export function formatBusinessDate(day: string, locale: string = currentLocale()): string {
  return sharedBusinessDate(day, locale);
}

/** A `YYYY-MM-DD` date as its day, short month and year, "1 Jan 2027", read in UTC like
 * `formatBusinessDate`. */
export function formatCalendarDay(day: string, locale: string = currentLocale()): string {
  return sharedCalendarDay(day, locale);
}

/** A `YYYY-MM-DD` date as its day and short month, "20 Nov", read in UTC like `formatBusinessDate`. */
export function formatDayAndMonth(day: string, locale: string = currentLocale()): string {
  return sharedDayAndMonth(day, locale);
}

export function formatDayLength(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours > 0 ? `${hours} h` : "", rest > 0 ? `${rest} min` : ""].filter(Boolean).join(" ");
}
