import { currentLocale } from "@waitron/dashboard-kit";
import { formatAbsoluteDate, formatClockTime } from "@waitron/shared";

export function day(iso: string, timeZone: string): string {
  return formatAbsoluteDate(iso, currentLocale(), timeZone);
}

export const time = formatClockTime;

export function calendarDay(date: string): string {
  return formatAbsoluteDate(date, currentLocale());
}
