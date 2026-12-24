import { formatRecentMinute as recentMinute } from "@waitron/shared/src/date-time.js";

export function formatRecentMinute(
  instant: string | number | Date,
  locale: string,
  options?: { now?: Date; timeZone?: string },
): string {
  return recentMinute(instant, locale, options);
}
