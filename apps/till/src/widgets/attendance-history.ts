import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";

import {
  attendanceDateInWords as dateInWords,
  attendanceHourArticle,
} from "@waitron/workforce/hours-time";
export { storedAttendanceTime } from "@waitron/workforce/hours-time";

export function attendanceDateInWords(day: string): string {
  return dateInWords(currentLocale(), day);
}

export function withHourArticle(key: StringKey, at: string, offset: number) {
  return attendanceHourArticle(t(key), at, offset);
}
