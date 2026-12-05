import { calendarDateFormatter } from "@waitron/shared";

/** `until` is a civil date (`YYYY-MM-DD`) and the first day a period excludes; this names the
 * last day it includes. The day is built and formatted in UTC, so the browser's
 * zone cannot move it. */
export function lastIncludedDay(until: string, locale: string): string {
  const [y, m, d] = until.split("-").map(Number) as [number, number, number];
  return calendarDateFormatter(locale, { dateStyle: "long" }).format(
    new Date(Date.UTC(y, m - 1, d - 1)),
  );
}
