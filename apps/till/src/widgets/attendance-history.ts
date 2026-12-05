import { html, nothing } from "lit";
import type { AttendancePrompt, CorrectionItem } from "../api/client.js";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";

import { attendanceStatusKey } from "@waitron/workforce/hours-strings";
import {
  attendanceDateInWords as dateInWords,
  attendanceHourArticle,
  storedAttendanceTime,
} from "@waitron/workforce/hours-time";
export { attendanceDuration, storedAttendanceTime } from "@waitron/workforce/hours-time";

type AttendanceEntry = AttendancePrompt["history"][number];

function historyLabel(entry: AttendanceEntry) {
  return entry.entryKind === "confirmation" || entry.extension?.respondsToEntryId
    ? "attendance.response"
    : entry.entryKind === "correction"
      ? "attendance.proposed"
      : "attendance.original";
}

export function attendanceHistory(entry: AttendanceEntry) {
  const author = entry.extension?.authorKind ?? "worker";
  return html`<li>
    <span>${t(historyLabel(entry))}: </span
    ><time datetime=${entry.eventAt}
      >${storedAttendanceTime(entry.eventAt, entry.offsetMinutes)}</time
    >
    <span> · ${t(`attendance.author_${author}`)}</span>
    ${entry.correctionReason ? html`<p>${entry.correctionReason}</p>` : nothing}
  </li>`;
}

export function attendanceDateInWords(day: string): string {
  return dateInWords(currentLocale(), day);
}

export function withHourArticle(key: StringKey, at: string, offset: number) {
  return attendanceHourArticle(t(key), at, offset);
}

export function attendanceStatus(status: CorrectionItem["status"]): string {
  return t(attendanceStatusKey(status));
}
