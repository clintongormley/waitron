import { currentLocale } from "@waitron/dashboard-kit";
import { formatAbsoluteDate, formatClockTime, formatRecentMinute } from "@waitron/shared";

export function day(iso: string, timeZone: string): string {
  return formatAbsoluteDate(iso, currentLocale(), timeZone);
}

export const time = formatClockTime;
export const minute = (iso: string): string => formatRecentMinute(iso, currentLocale());

export function calendarDay(date: string): string {
  return formatAbsoluteDate(date, currentLocale());
}

/** AEAT writes an invoice's date `DD-MM-YYYY`; the screen shows dates as the box stores them. */
export function storedDate(aeatDate: string): string {
  const [day, month, year] = aeatDate.split("-");
  return `${year}-${month}-${day}`;
}
