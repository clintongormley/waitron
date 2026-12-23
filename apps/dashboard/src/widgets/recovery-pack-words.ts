import { recoveryPackFileName } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import { calendarDateKey, formatAbsoluteDate, formatDayAndMonth } from "@waitron/shared";
import { currentLocale } from "../i18n/t.js";

/** A pack's day in the venue's zone, as used to date its pages. */
export function packDate(iso: string, timeZone: string | undefined): string {
  return formatDayAndMonth(calendarDateKey(iso, timeZone), currentLocale());
}

export function packFullDate(iso: string, timeZone: string | undefined): string {
  return formatAbsoluteDate(iso, currentLocale(), timeZone);
}

export function packDownloadName(pack: { fileName?: string; number: number }): string {
  return pack.fileName ?? recoveryPackFileName(undefined, undefined, pack.number);
}
