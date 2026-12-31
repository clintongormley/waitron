import { detailRow } from "@waitron/ui/src/detail-list.js";
import type { ManagerDay } from "./hours-day-editor.js";
import { rotaRangeLabel } from "./time.js";
import { html, nothing, type TemplateResult } from "lit";
import { formatTimeRange, formatDayLength } from "@waitron/shared";
import { hoursText } from "./strings.js";
import { attendanceHourArticle, shortAttendanceLabel, storedAttendanceTime } from "./time.js";
import type { ApprovalHours } from "../attendance-contract.js";
import type { CorrectionItem } from "../attendance-contract.js";

export function firstName(name: string): string {
  return name.split(" ")[0]!;
}

export function disputeReply(item: CorrectionItem): string | null | undefined {
  return item.status === "disputed"
    ? item.history
        .filter(
          (entry) =>
            item.responseEntryIds.includes(entry.entryId) && entry.correctionStatus === "disputed",
        )
        .at(-1)?.correctionReason
    : undefined;
}

export function approvalLines(
  locale: string,
  hours: ApprovalHours | undefined,
  date: string,
  row: "asked" | "dispute" | "clocked" | "recorded",
) {
  if (!hours) return nothing;
  if (!hours.times.length) return hoursText(locale, "hours.nothing");
  const show = (text: string | TemplateResult) =>
    row === "asked" ? html`<strong>${text}</strong>` : text;
  const value = (text: string) => html`<bdi class="hours-value">${text}</bdi>`;
  type Time = ApprovalHours["times"][number];
  const label = (t: Time) =>
    shortAttendanceLabel(storedAttendanceTime(t.at, t.offsetMinutes), date);
  const lines: TemplateResult[] = [];
  let shift = 0;
  for (const [index, time] of hours.times.entries()) {
    const next = hours.times[index + 1];
    if (time.kind === "in") {
      const end = hours.times.slice(index + 1).find((t) => t.kind === "out" || t.kind === "in");
      if (end?.kind !== "out") {
        lines.push(
          html`<p>
            ${attendanceHourArticle(hoursText(locale, "attendance.missing_out_question"), time.at, time.offsetMinutes).replace("{time}", label(time))}
          </p>`,
        );
        continue;
      }
      const minutes = hours.minutes[shift++];
      const range = value(formatTimeRange(label(time), label(end)));
      lines.push(
        html`<p>
          ${show(row !== "clocked" && minutes !== undefined ? html`${range} · ${value(formatDayLength(minutes))}` : range)}
          ${(row === "clocked" || row === "recorded") && end.automatic ? html`<span>${hoursText(locale, "hours.time_added_by_waitron", { time: label(end) })}</span>` : nothing}
        </p>`,
      );
    } else if (time.kind === "break_start") {
      lines.push(
        html`<p>
          ${show(next?.kind === "break_end" ? html`${hoursText(locale, "hours.break_label")} ${value(formatTimeRange(label(time), label(next)))}` : hoursText(locale, "hours.entry_break_start") + " " + label(time))}
        </p>`,
      );
    }
  }
  return lines;
}

export function managerFacts(
  t: (key: Parameters<typeof hoursText>[1], values?: Record<string, string>) => string,
  { name, item, view }: ManagerDay,
) {
  const words = item?.direction === "worker_request" ? item.reason : item && disputeReply(item);
  const rota = view.rotaShifts ?? item?.comparison?.rota;
  return html`<dl class="details">
    ${words ? detailRow(t("hours.dispute_worker_says", { name }), t("hours.quoted_reason", { reason: words })) : nothing}
    ${detailRow(t("hours.rota"), rota?.length ? rota.map((shift) => html`<div>${rotaRangeLabel(shift, view.date)}</div>`) : t("hours.no_shift"))}
  </dl>`;
}
