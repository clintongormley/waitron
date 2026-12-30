import { html, nothing } from "lit";
import { localTimeOccurrences } from "@waitron/venue-service/hours-occurrences";
import type { AttendancePrompt, CorrectionItem, RotaShift } from "../attendance-contract.js";
import { isClockEntry } from "../effective-entries.js";
import { attendanceStatusKey, hoursText } from "./strings.js";
import {
  attendanceDateInWords,
  attendanceHourArticle,
  attendanceQuestionDate,
  rotaRangeLabel,
  storedAttendanceTime,
} from "./time.js";

type AttendanceEntry = AttendancePrompt["history"][number];
type QuestionKey = Parameters<typeof hoursText>[1];

function historyLabel(entry: AttendanceEntry) {
  return entry.entryKind === "confirmation" || entry.extension?.respondsToEntryId
    ? "attendance.response"
    : entry.entryKind === "correction"
      ? "attendance.proposed"
      : "attendance.original";
}

function repeatedLocalTime(date: string, time: string, timeZone: string): boolean {
  try {
    return localTimeOccurrences(date, time, timeZone).length > 1;
  } catch {
    return false;
  }
}

function questionTime(
  locale: string,
  at: string,
  minutes: number,
  day: string | null,
  zone: string,
  mixed = false,
) {
  const stored = storedAttendanceTime(at, minutes);
  const date = stored.slice(0, 10);
  const time = stored.slice(11, 16);
  const clock = mixed || repeatedLocalTime(date, time, zone) ? stored.slice(11) : time;
  return html`<time class="short-time" datetime=${at}>${clock}</time>${
      date === day ? nothing : `, ${attendanceDateInWords(locale, date)}`
    }`;
}

function workerDeclineLabel(entry: AttendanceEntry): QuestionKey | undefined {
  const extension = entry.extension;
  if (
    entry.correctionStatus !== "declined" ||
    extension?.direction !== "worker_request" ||
    !extension.respondsToEntryId
  )
    return undefined;
  if (entry.correctsEntryId) return "attendance.asked_to_change";
  if (extension.missingEntryKind === "in" || extension.missingEntryKind === "out")
    return `attendance.asked_to_add_${extension.missingEntryKind}`;
  return undefined;
}

export function questionAttendanceHistory(
  locale: string,
  { history, businessDay, timeZone }: AttendancePrompt,
  items: readonly CorrectionItem[],
  { clockTimes = true } = {},
) {
  const t = (key: QuestionKey) => hoursText(locale, key);
  const withHourArticle = (key: QuestionKey, at: string, offset: number) =>
    attendanceHourArticle(t(key), at, offset);
  const mixed = new Set(history.map((entry) => entry.offsetMinutes)).size > 1;
  const show = (entry: AttendanceEntry) =>
    questionTime(locale, entry.eventAt, entry.offsetMinutes, businessDay, timeZone, mixed);
  const declineLabels = new Map<string, QuestionKey>();
  const hidden = new Set<string>();
  for (const entry of history) {
    const label = workerDeclineLabel(entry);
    if (label) {
      declineLabels.set(entry.entryId, label);
      hidden.add(entry.extension!.respondsToEntryId!);
    }
    if (!clockTimes && entry.correctionStatus === "approved") {
      hidden.add(entry.entryId);
      hidden.add(entry.extension!.respondsToEntryId!);
    }
  }
  const earlierDeclines = new Set<string>();
  const reasons = new Map<string, string>();
  for (const { responseEntryIds, declineReason } of items) {
    const labelled = responseEntryIds.filter((id) => declineLabels.has(id));
    for (const id of labelled.slice(0, -1)) earlierDeclines.add(id);
    const last = labelled.at(-1) ?? responseEntryIds.at(-1);
    if (last && declineReason) reasons.set(last, declineReason);
  }
  const managerReason = (id: string) => {
    const reason = reasons.get(id);
    return reason
      ? html`&nbsp;·
          <span class="decline-reason"
            >${hoursText(locale, "hours.quoted_reason", { reason })}</span
          >`
      : nothing;
  };
  const lines = history.map((entry, index) => {
    if (hidden.has(entry.entryId) || (!clockTimes && isClockEntry(entry))) return nothing;
    const declineLabel = declineLabels.get(entry.entryId);
    if (declineLabel) {
      const reason =
        entry.correctionReason && !earlierDeclines.has(entry.entryId)
          ? `: ${entry.correctionReason}`
          : "";
      return html`<li>
        ${withHourArticle(declineLabel, entry.eventAt, entry.offsetMinutes)}
        ${show(entry)}${reason}<span class="muted"
          >&nbsp;· ${t("attendance.declined_by_manager")}${managerReason(entry.entryId)}</span
        >
      </li>`;
    }
    const author = entry.extension?.authorKind ?? "worker";
    const next = history[index + 1];
    if (entry.entryKind === "break_start" && next?.entryKind === "break_end") {
      const recorder = author === "worker" ? (next.extension?.authorKind ?? author) : author;
      return html`<li>
        ${t("attendance.break")} ${show(entry)} ${t("attendance.break_to")}
        ${show(next)}${recorder === "worker" ? "" : ` · ${t(`attendance.author_${recorder}`)}`}
      </li>`;
    }
    if (entry.entryKind === "break_end" && history[index - 1]?.entryKind === "break_start")
      return nothing;
    if (
      entry.entryKind === "correction" &&
      entry.correctsEntryId &&
      entry.extension?.direction === "worker_request" &&
      entry.correctionStatus === "requested"
    ) {
      return html`<li>
        ${withHourArticle("attendance.asked_to_change", entry.eventAt, entry.offsetMinutes)}
        ${show(entry)}: ${entry.correctionReason}
      </li>`;
    }
    const status = entry.correctionStatus;
    if (entry.entryKind === "correction" && status && status !== "requested")
      return html`<li>
        ${t(attendanceStatusKey(status))} ${show(entry)}${managerReason(entry.entryId)}
      </li>`;
    if (entry.entryKind === "confirmation" && author === "worker")
      return html`<li>
        ${withHourArticle("attendance.you_answered", entry.eventAt, entry.offsetMinutes)}
        ${show(entry)}
      </li>`;
    if (entry.entryKind === "in" || entry.entryKind === "out") {
      const note =
        author === "manager" ? "attendance.added_by_manager" : "attendance.added_automatically";
      return html`<li>
        ${withHourArticle(`attendance.clocked_${entry.entryKind}`, entry.eventAt, entry.offsetMinutes)}
        ${show(entry)}${
          author === "worker" ? nothing : html`<span class="muted"> · ${t(note)}</span>`
        }
      </li>`;
    }
    const reason = entry.correctionReason ? `: ${entry.correctionReason}` : "";
    return html`<li>
      ${t(historyLabel(entry))}: ${show(entry)} · ${t(`attendance.author_${author}`)}${reason}
    </li>`;
  });
  return lines.filter((line) => line !== nothing);
}

export function questionSentence(
  locale: string,
  key:
    | "attendance.automatic_out_question"
    | "attendance.missing_out_question"
    | "attendance.till_use_question",
  entry: Pick<AttendanceEntry, "eventAt" | "offsetMinutes">,
  { history, businessDay, timeZone }: AttendancePrompt,
) {
  const mixed = new Set(history.map((other) => other.offsetMinutes)).size > 1;
  const [before, after] = attendanceHourArticle(
    hoursText(locale, key),
    entry.eventAt,
    entry.offsetMinutes,
  ).split("{time}");
  return html`${before}${questionTime(
    locale,
    entry.eventAt,
    entry.offsetMinutes,
    businessDay,
    timeZone,
    mixed,
  )}${after}`;
}

export function questionAttendanceProposal(
  locale: string,
  item: CorrectionItem,
  timeZone: string,
  { dated = true } = {},
) {
  const t = (key: QuestionKey) => hoursText(locale, key);
  const dateSentence = (day: string) => {
    if (!dated) return nothing;
    const date = attendanceDateInWords(locale, day);
    return date.endsWith(".") ? date : `${date}.`;
  };
  const withHourArticle = (key: QuestionKey, at: string, offset: number) =>
    attendanceHourArticle(t(key), at, offset);
  const mixed = new Set(item.history.map((entry) => entry.offsetMinutes)).size > 1;
  const [first, second] = item.changes;
  if (
    item.changes.length === 2 &&
    first &&
    "missingKind" in first.target &&
    first.target.missingKind === "in" &&
    second &&
    "missingKind" in second.target &&
    second.target.missingKind === "out"
  ) {
    const day = storedAttendanceTime(first.at, first.offsetMinutes).slice(0, 10);
    const reason = item.reason ? `: ${item.reason}` : "";
    return [
      html`<li>
        ${dateSentence(day)}
        ${withHourArticle("attendance.manager_proposed_in", first.at, first.offsetMinutes)}
        ${questionTime(locale, first.at, first.offsetMinutes, day, timeZone, mixed)}
        ${withHourArticle("attendance.proposed_and_out", second.at, second.offsetMinutes)}
        ${questionTime(locale, second.at, second.offsetMinutes, day, timeZone, mixed)}${reason}
      </li>`,
    ];
  }
  return item.changes.map(({ target, at, offsetMinutes }, index) => {
    const original =
      "entryId" in target && item.history.find((entry) => entry.entryId === target.entryId);
    const day = storedAttendanceTime(at, offsetMinutes).slice(0, 10);
    const proposed = questionTime(locale, at, offsetMinutes, day, timeZone, mixed);
    const reason = index === item.changes.length - 1 && item.reason ? `: ${item.reason}` : "";
    if ("missingKind" in target && (target.missingKind === "in" || target.missingKind === "out")) {
      const label = `attendance.manager_proposed_${target.missingKind}` as const;
      return html`<li>
        ${dateSentence(day)} ${withHourArticle(label, at, offsetMinutes)} ${proposed}${reason}
      </li>`;
    }
    return html`<li>
      ${dateSentence(day)}
      ${
        original &&
        storedAttendanceTime(original.eventAt, original.offsetMinutes) !==
          storedAttendanceTime(at, offsetMinutes)
          ? html`${withHourArticle("attendance.manager_proposed", at, offsetMinutes)} ${proposed}
            ${withHourArticle("attendance.instead_of", original.eventAt, original.offsetMinutes)}
            ${questionTime(locale, original.eventAt, original.offsetMinutes, day, timeZone, mixed)}`
          : html`${t("attendance.proposed")}: ${proposed} · ${t("attendance.author_manager")}`
      }${reason}
    </li>`;
  });
}

export function questionRotaSentence(locale: string, shift: RotaShift, prompt: AttendancePrompt) {
  const day =
    attendanceQuestionDate(prompt) ??
    storedAttendanceTime(shift.startsAt, shift.startsOffsetMinutes).slice(0, 10);
  const [before, after] = hoursText(locale, "attendance.rota_unclocked_question").split("{range}");
  return html`${before}<span class="short-time">${rotaRangeLabel(shift, day)}</span>${after}`;
}
