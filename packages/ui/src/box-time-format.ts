import { formatAbsoluteTime } from "@waitron/shared";

export function formatBoxTime(
  at: Date | number,
  locale: string,
  seconds = false,
  timeZone?: string,
): string {
  return formatAbsoluteTime(at, locale, { seconds, timeZone }).replace(
    / (?=\d{2}:\d{2}(?::\d{2})?$)/,
    "\u00a0",
  );
}
