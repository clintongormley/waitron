import { formatAbsoluteTime, formatZoneName } from "@waitron/shared/src/date-time.js";

export function mailTime(iso: string, locale: string, timeZone: string) {
  const at = new Date(iso);
  return `${formatAbsoluteTime(at, locale, { timeZone })} ${formatZoneName(at, locale, timeZone)}`;
}
