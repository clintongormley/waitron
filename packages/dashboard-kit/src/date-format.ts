import {
  classifySavedTimeZone,
  formatBusinessDate as sharedBusinessDate,
  formatChangeoverMoment as sharedChangeoverMoment,
  formatDayAndMonth as sharedDayAndMonth,
  formatZoneName,
} from "@waitron/shared";
import { currentLocale } from "./i18n.js";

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

/** A `YYYY-MM-DD` date as its day and short month, "20 Nov", read in UTC like `formatBusinessDate`. */
export function formatDayAndMonth(day: string, locale: string = currentLocale()): string {
  return sharedDayAndMonth(day, locale);
}

/** The venue's time zone in words; a saved zone that cannot be read is returned as it was saved. */
export function formatVenueZone(timeZone: string, locale: string = currentLocale()): string {
  const saved = classifySavedTimeZone(timeZone);
  if (saved.kind !== "valid") return timeZone;
  // The long name of UTC would be "GMT+00:00".
  if (saved.timeZone === "UTC") return "UTC";
  return formatZoneName(Date.now(), locale, saved.timeZone, "longGeneric");
}

export { formatDayLength } from "@waitron/shared";
