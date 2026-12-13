import { formatAbsoluteTime } from "@waitron/shared";

export function formatBoxTime(at: Date | number, locale: string, seconds = false): string {
  return formatAbsoluteTime(at, locale, { seconds }).replace(
    / (?=\d{2}:\d{2}(?::\d{2})?$)/,
    "\u00a0",
  );
}
