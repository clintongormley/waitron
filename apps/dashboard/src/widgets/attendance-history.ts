import { formatRecentMinute } from "@waitron/shared";
import { html, nothing } from "lit";
import type {
  AttendanceDayView,
  AttendanceInbox,
  CorrectionItem,
} from "@waitron/dashboard-modules";
import { hoursText } from "@waitron/dashboard-modules/hours-ui";
import { currentLocale, t } from "../i18n/t.js";
import { hoursTime } from "../hours-format.js";
import type { StringKey } from "../i18n/strings.js";

export function storedAttendanceTime(at: string, offset: number): string {
  const wall = new Date(Date.parse(at) + offset * 60_000).toISOString();
  const absolute = Math.abs(offset);
  const zone = `${offset < 0 ? "-" : "+"}${String(Math.floor(absolute / 60)).padStart(2, "0")}:${String(absolute % 60).padStart(2, "0")}`;
  return `${wall.slice(0, 10)} ${wall.slice(11, 16)} ${zone}`;
}

export function attendanceHistory(
  entry: AttendancePrompt["history"][number],
  time = storedAttendanceTime(entry.eventAt, entry.offsetMinutes),
) {
  const author = entry.extension?.authorKind ?? "worker";
  const label =
    entry.entryKind === "confirmation" || entry.extension?.respondsToEntryId
      ? t("attendance.response")
      : entry.entryKind === "correction"
        ? t("attendance.proposed")
        : t("attendance.original");
  return html`<li>
    <span>${label}: </span><time datetime=${entry.eventAt}>${time}</time>
    <span> · ${t(`attendance.author_${author}`)}</span>
    ${entry.correctionReason ? html`<p>${entry.correctionReason}</p>` : nothing}
  </li>`;
}

export function attendanceStatus(status: CorrectionItem["status"]): string {
  const keys: Record<CorrectionItem["status"], StringKey> = {
    "waiting-manager": "attendance.waiting_manager",
    "waiting-worker": "attendance.waiting_worker",
    approved: "attendance.approved",
    declined: "attendance.declined",
    disputed: "attendance.disputed",
    kept: "attendance.approved",
    settled: "attendance.settled",
    withdrawn: "attendance.withdrawn",
    overtaken: "attendance.overtaken",
  };
  return t(keys[status]);
}

function managerDecision(item: CorrectionItem): string {
  const label = attendanceStatus(item.status);
  if ((item.status === "overtaken" || item.status === "kept") && item.keptByName) {
    const kept = hoursText(
      currentLocale(),
      item.noHours ? "attendance.counted_none" : "attendance.kept_by",
      { manager: item.keptByName },
    );
    if (item.status === "overtaken") return `${kept} ${label}`;
    return item.workerAgreed ? kept : `${hoursText(currentLocale(), "hours.disputed")} · ${kept}`;
  }
  return item.status === "kept" && !item.workerAgreed
    ? `${label} · ${hoursText(currentLocale(), "hours.disputed")}`
    : label;
}

export function managerAttendanceHistory(
  entry: AttendancePrompt["history"][number],
  person: (id: string) => string,
  timeZone: string,
  periodStart: string | undefined,
  kind: string,
  row?: AttendanceDayView["record"]["entries"][number],
  withdrawal?: CorrectionItem,
) {
  const author = entry.extension?.authorKind ?? "worker";
  const label =
    entry.extension?.respondsToEntryId || entry.entryKind === "confirmation"
      ? t("attendance.response")
      : entry.entryKind === "correction"
        ? t("attendance.proposed")
        : t("attendance.original");
  const time = hoursTime(entry.eventAt, entry.offsetMinutes, timeZone, undefined, periodStart);
  const recordedAt = formatRecentMinute(entry.recordedAt, currentLocale(), { timeZone });
  return html`<li>
    <span data-entry-kind
      >${kind === "in" || kind === "out" || kind === "break_start" || kind === "break_end" ? t(`clock.${kind}`) : nothing}</span
    >
    <span> · ${label}: </span><time datetime=${entry.eventAt}>${time}</time>
    <p>
      ${author === "automatic" ? t("attendance.author_automatic") : person(entry.recordedByPersonId ?? entry.personId)}
      · ${t("attendance.recorded")}: <time datetime=${entry.recordedAt}>${recordedAt}</time>
    </p>
    ${entry.correctionReason ? html`<p>${entry.correctionReason}</p>` : nothing}
    ${
      withdrawal
        ? html`<p>
            ${attendanceStatus(withdrawal.status)} ·
            ${withdrawal.requestedByName ?? person(withdrawal.requestedByPersonId)}
            ${withdrawal.withdrawnAt ? html` · <time datetime=${withdrawal.withdrawnAt}>${formatRecentMinute(withdrawal.withdrawnAt, currentLocale(), { timeZone })}</time>` : nothing}
          </p>`
        : nothing
    }
    ${row?.effective && row.author.kind === "automatic" ? html`<small>${t("attendance.automatic_counted")}</small>` : nothing}
    ${row?.confirmedByWorker ? html`<small>${t("attendance.confirmed_by_worker")}</small>` : nothing}
    ${row?.selfApproved || entry.extension?.selfApproved ? html`<small>${t("attendance.self_approved")}</small>` : nothing}
  </li>`;
}

type AttendancePrompt = AttendanceInbox["prompts"][number];

export function managerDayHistory(
  view: AttendanceDayView,
  person: (id: string) => string,
  periodStart?: string,
) {
  type Entry = AttendanceDayView["record"]["entries"][number]["entry"];
  const byId = new Map(view.record.entries.map(({ entry }) => [entry.entryId, entry]));
  for (const item of view.items)
    for (const entry of item.history) if (!byId.has(entry.entryId)) byId.set(entry.entryId, entry);
  function historyRow(entry: Entry) {
    let corrected = entry;
    while (!corrected.extension?.missingEntryKind && corrected.correctsEntryId) {
      const next = byId.get(corrected.correctsEntryId);
      if (!next) break;
      corrected = next;
    }
    const request = view.items.find(
      (i) =>
        i.requestEntryIds.includes(entry.entryId) || i.responseEntryIds.includes(entry.entryId),
    );
    const repeated =
      request &&
      request.requestEntryIds[0] !== entry.entryId &&
      (request.reason === entry.correctionReason ||
        request.declineReason === entry.correctionReason);
    return managerAttendanceHistory(
      repeated ? { ...entry, correctionReason: null } : entry,
      person,
      view.timeZone,
      periodStart,
      corrected.extension?.missingEntryKind ?? corrected.entryKind,
      rows.get(entry.entryId),
      request?.status === "withdrawn" && request.requestEntryIds[0] === entry.entryId
        ? request
        : undefined,
    );
  }

  const decisions = view.items.filter((item) => item.status !== "withdrawn");
  const rows = new Map(view.record.entries.map((r) => [r.entry.entryId, r]));
  return html`<ul class="day-history">
    ${[...byId.values()].sort((a, b) => a.sequenceNo - b.sequenceNo).map(historyRow)}
    ${decisions.map(
      (item) =>
        html`<li>
          ${managerDecision(item)}${item.declineReason ? ` · ${item.declineReason}` : nothing}
          ${
            byId.get(item.requestEntryIds[0]!)?.correctionReason === item.reason
              ? nothing
              : html`<p>${item.reason}</p>`
          }
        </li>`,
    )}
  </ul>`;
}
