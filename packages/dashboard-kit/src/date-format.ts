import {
  formatBusinessDate as sharedBusinessDate,
  formatCalendarDay as sharedCalendarDay,
  formatChangeoverMoment as sharedChangeoverMoment,
  formatDayAndMonth as sharedDayAndMonth,
} from "@waitron/shared";
import { currentLocale } from "./i18n.js";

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

export { formatDayLength } from "@waitron/shared";
