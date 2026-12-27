import { localTimeOccurrences, offsetMinutes } from "@waitron/venue-service/hours-occurrences";
import { nextDate } from "../record-dates.js";
import { html, nothing } from "lit";
import { originalEntry } from "../effective-entries.js";
import type { AttendanceDayView, AttendanceChange } from "../attendance-contract.js";
import { countedRows, type FixRow } from "./fix-my-hours-rows.js";
import { dayOffsetSuffix, managerDayRows, type ManagerDay } from "./hours-day-editor.js";
import { offsetChoices, timeDraft, wallTime } from "./time.js";
import { hoursText } from "./strings.js";
import "@waitron/ui/src/components/wt-combobox.js";

export interface TimeDraft extends FixRow {
  inferDate?: boolean;
}
export interface Draft {
  tips?: AttendanceDayView["tipShifts"];
  tipDepartment?: string | null;
  rows: TimeDraft[];
  reason: string;
}

function selection(key: string, value: unknown) {
  return key === "departments" && Array.isArray(value) ? [...(value as string[])].sort() : value;
}
const compared = (changes?: Shift["changes"]) => JSON.stringify(changes, selection);

export const equalDrafts = (a: Draft, b: Draft) => {
  const values = (draft: Draft) =>
    JSON.stringify(draft, (key, value: unknown) =>
      key === "inferDate"
        ? undefined
        : key === "rows"
          ? (value as TimeDraft[]).filter(({ added, time }) => !added || time !== "")
          : selection(key, value),
    );
  return values(a) === values(b);
};
export function managerRows(day: ManagerDay) {
  return managerDayRows(day).map(({ change, kind, shift, optional }, _, rows) => ({
    ...timeDraft(
      change,
      optional && wallTime(rows.find((row) => row.shift === shift)!.change).slice(0, 10),
    ),
    kind,
    shift,
    ...(optional && { optional }),
  }));
}
export function draftChanges(rows: TimeDraft[], zone: string): AttendanceChange[] | null {
  const result: AttendanceChange[] = [];
  for (const row of countedRows(rows)) {
    const choice = offsetChoices(row, zone).find((choice) => String(choice.offset) === row.offset);
    if (!choice) return null;
    result.push({
      target: structuredClone(row.target),
      at: choice.at,
      offsetMinutes: choice.offset,
    });
  }
  return result;
}
export function tipEdits(draft: Draft, baseline?: Draft) {
  return (draft.tips ?? []).flatMap(({ entryId, changes }, i) =>
    compared(changes) === compared(baseline?.tips?.[i]?.changes) ? [] : [{ entryId, changes }],
  );
}

function shiftId(view: AttendanceDayView, target: AttendanceChange["target"]) {
  const entries = new Map(view.record.entries.map(({ entry }) => [entry.entryId, entry]));
  const entry = "entryId" in target && entries.get(target.entryId);
  return entry && originalEntry(entry, entries).entryId;
}

function proposedShift(view: AttendanceDayView, draft: Draft, shift: Shift) {
  const start = draft.rows.find(
    (row) => row.kind === "in" && shiftId(view, row.target) === shift.entryId,
  );
  const end = start && draft.rows.find((row) => row.shift === start.shift && row.kind === "out");
  const times = start && end && draftChanges([start, end], view.timeZone);
  return times?.length === 2
    ? { ...shift, start: Date.parse(times[0]!.at), end: Date.parse(times[1]!.at) }
    : shift;
}

export function departmentFields(
  view: AttendanceDayView,
  attempted: boolean,
  draft: Draft,
  target: AttendanceChange["target"],
  locale: string,
  disabled: boolean,
  update: (tips: Draft["tips"]) => void,
) {
  if (!draft.tips || !view.tipDepartments || !("entryId" in target)) return nothing;
  const id = shiftId(view, target);
  const saved = draft.tips.find((s) => s.entryId === id);
  if (!saved) return nothing;
  const shift = proposedShift(view, draft, saved);
  const departments =
    view.beforeCutover && shift.start < view.beforeCutover.end
      ? view.beforeCutover.departments
      : view.tipDepartments;
  if (departments.length < 2) return nothing;
  const options = departments.map(({ id, name }) => ({ value: id, label: name }));
  const zone = view.timeZone;
  const edit = (change: (rows: Shift["changes"]) => void) => {
    const tips = structuredClone(draft.tips!);
    change(tips.find((s) => s.entryId === id)!.changes);
    update(tips);
  };
  const select = (index: number) =>
    html`<div>
      <span class="clock-label" aria-hidden="true">${hoursText(locale, "hours.department")}</span>
      <wt-combobox
        multiple
        hide-label
        .disabled=${disabled}
        .label=${hoursText(locale, "hours.department")}
        .options=${options}
        .values=${shift.changes[index]!.departments}
        .error=${attempted && !shift.changes[index]!.departments.length ? hoursText(locale, "hours.choose_department") : ""}
        @wt-change=${(e: CustomEvent<{ values: string[] }>) => edit((rows) => (rows[index]!.departments = e.detail.values))}
      ></wt-combobox>
    </div>`;
  const date = local(shift.start, zone).slice(0, 10);
  return html`${select(0)}
    ${shift.changes.map(({ at }, i) => {
      if (!i) return nothing;
      const suffix = at ? dayOffsetSuffix(local(at, zone).slice(0, 10), date) : "";
      const error = !at
        ? "attendance.time_required"
        : i === 1
          ? "hours.change_outside"
          : "hours.change_order";
      return html` <div class="time-row break-pair">
          <div>
            <span class="clock-label" aria-hidden="true"
              >${hoursText(locale, "hours.changes_at")} <strong>*</strong></span
            >
            <div class="time-field">
              <wt-input
                type="time"
                required
                variant="outlined"
                .disabled=${disabled}
                name=${"change-time-" + draft.tips!.indexOf(saved) + "-" + i}
                .label=${hoursText(locale, "hours.changes_at") + suffix}
                .value=${at ? local(at, zone).slice(11, 16) : ""}
                .error=${attempted && !ordered(shift, i) ? hoursText(locale, error) : ""}
                @wt-change=${(e: CustomEvent<{ value: string }>) =>
                  edit((rows) => {
                    const time = e.detail.value;
                    rows[i]!.at = time
                      ? ([date, nextDate(date)]
                          .flatMap((day) => localTimeOccurrences(day, time, zone))
                          .map((d) => d.getTime())
                          .find((t) => t >= shift.start) ?? 0)
                      : 0;
                  })}
              ></wt-input
              >${suffix ? html`<span class="day-offset" aria-hidden="true">${suffix.trim()}</span>` : nothing}
            </div>
          </div>
          ${select(i)}
        </div>
        <div class="shift-remove">
          <wt-button
            class="shift-action remove"
            variant="ghost"
            .disabled=${disabled}
            @click=${() => edit((rows) => rows.splice(i, 1))}
            >${hoursText(locale, "hours.remove_change")}</wt-button
          >
        </div>`;
    })}
    <wt-button
      class="shift-action"
      variant="ghost"
      .disabled=${disabled}
      @click=${() => edit((rows) => rows.push({ at: 0, departments: [] }))}
      >${hoursText(locale, "hours.add_change")}</wt-button
    >`;
}

type Shift = NonNullable<Draft["tips"]>[number];
function local(at: number, zone: string) {
  return new Date(at + offsetMinutes(at, zone) * 60000).toISOString();
}
function ordered(shift: Shift, i: number) {
  const at = shift.changes[i]!.at;
  return at > shift.start && at < shift.end && at > shift.changes[i - 1]!.at;
}
export function invalidTips(draft: Draft, baseline: Draft | undefined, view: AttendanceDayView) {
  return (
    draft.tips?.some(
      (shift, i) =>
        compared(shift.changes) !== compared(baseline?.tips?.[i]?.changes) &&
        shift.changes.some(
          (row, j) =>
            !row.departments.length || (j > 0 && !ordered(proposedShift(view, draft, shift), j)),
        ),
    ) ?? false
  );
}
