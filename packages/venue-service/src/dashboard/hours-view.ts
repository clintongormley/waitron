import { currentLocale } from "@waitron/dashboard-kit";
import {
  formatAbsoluteDate,
  formatBusinessDate,
  formatDayAndMonth,
  formatMonthName as sharedMonthName,
  formatSpokenDate,
  formatWeekday as sharedWeekday,
} from "@waitron/shared";
import type { LocalDate } from "../hours-types.js";
import type { ClosedRange } from "../service-day.js";
import type { Placed } from "../zone-own-hours.js";
import { t } from "./strings.js";

export function format(key: Parameters<typeof t>[0], values: Record<string, string> = {}): string {
  return t(key).replace(/\{(\w+)\}/g, (whole, name: string) =>
    Object.hasOwn(values, name) ? values[name]! : whole,
  );
}

export function zoneEdgeCaption(
  remaining: readonly (ClosedRange & Placed)[],
  closed: readonly Placed[],
): string | undefined {
  const first = remaining[0];
  const last = remaining.at(-1);
  if (first && closed.every(({ end }) => end <= first.start))
    return format("painter.zone_opens", { time: first.startsAt });
  if (last && closed.every(({ start }) => start >= last.end))
    return format("painter.zone_closes", { time: last.endsAt });
  return undefined;
}

export const formatLocale = (language = currentLocale()) =>
  language.startsWith("es") ? "es-ES" : "en-GB";

export function formatWeekday(date: LocalDate | Date, style: "narrow" | "short" | "long") {
  return sharedWeekday(date, currentLocale(), style);
}

/** A day of the year from its MM-DD, "1 Dec", in the dashboard's language. */
export function formatMonthDay(monthDay: string): string {
  // A leap year, so a leap year's last day of February, 02-29, reads as itself.
  return formatDayAndMonth(`2000-${monthDay}`, currentLocale());
}

/** A date's day and short month, "14 Dec", or with its year, "14 Dec 2026", in the dashboard's
 *  language. */
export function formatShortDate(date: LocalDate, year: boolean): string {
  return year
    ? formatAbsoluteDate(date, currentLocale())
    : formatDayAndMonth(date, currentLocale());
}

export function formatMonthName(month: number, style: "long" | "short" = "long"): string {
  return sharedMonthName(month, currentLocale(), style);
}

export function formatLongDate(date: LocalDate): string {
  return formatSpokenDate(date, currentLocale());
}

export function formatDayHeading(date: LocalDate): string {
  return formatBusinessDate(date, currentLocale());
}

/** The browser's own date, which stands in for the venue's until the venue's date is read. */
export function browserToday(): LocalDate {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
