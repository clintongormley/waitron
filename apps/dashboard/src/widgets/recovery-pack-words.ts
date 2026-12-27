import { recoveryPackFileName } from "@waitron/recovery-pack/src/i18n/pack-words.js";
import { formatAbsoluteDate } from "@waitron/shared";
import { currentLocale } from "../i18n/t.js";

export function packFullDate(iso: string, timeZone: string | undefined): string {
  return formatAbsoluteDate(iso, currentLocale(), timeZone);
}

export function packDownloadName(pack: { fileName?: string; number: number }): string {
  return pack.fileName ?? recoveryPackFileName(undefined, undefined, pack.number);
}
